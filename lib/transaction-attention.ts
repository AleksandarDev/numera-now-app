/**
 * "Needs attention": which transaction rows want a look, and why. The
 * dashboard counts them on the server and the Transactions list filters
 * them in the browser, both with these functions and the same validation
 * rules, so a count always matches the list it links to.
 *
 * Rows are the Transactions list's rows: split parents and their children
 * are separate rows, and a parent shows the lowest status of its children.
 *
 * Pure, with relative `.ts` imports only, so `node --test` can load it.
 */

import { TRANSACTION_STATUSES } from './transaction-status.ts';
import {
    type ValidatableTransaction,
    validateTransaction,
} from './transaction-validation.ts';

/**
 * Why a row needs attention:
 * - `customer`: a payee with no customer linked;
 * - `documents`: required documents missing (drafts are exempt);
 * - `draft`: still a draft;
 * - `other`: any other warning or error the row shows.
 *
 * Year-closing entries are written by the app, so only `draft` applies.
 */
export const ATTENTION_REASONS = [
    'customer',
    'documents',
    'draft',
    'other',
] as const;

export type AttentionReason = (typeof ATTENTION_REASONS)[number];

/** The Transactions list's `?attention=` values: `1` is any reason. */
export const ATTENTION_FILTERS = [
    '1',
    'customer',
    'documents',
    'other',
] as const;

export type AttentionFilter = (typeof ATTENTION_FILTERS)[number];

export const ATTENTION_FILTER_LABELS: Record<AttentionFilter, string> = {
    '1': 'Needs attention',
    customer: 'Customer not linked',
    documents: 'Missing documents',
    other: 'Other warnings',
};

export const isAttentionFilter = (value: unknown): value is AttentionFilter =>
    typeof value === 'string' &&
    (ATTENTION_FILTERS as readonly string[]).includes(value);

export type AttentionRow = ValidatableTransaction & {
    id: string;
    status?: string | null;
    splitType?: string | null;
    splitGroupId?: string | null;
    /**
     * The server's own required-documents check (`listTransactions`). When
     * present it decides the `documents` reason; it's the same rule the
     * row's warning uses, worked out from the same counts.
     */
    hasAllRequiredDocuments?: boolean | null;
};

export type AttentionCounts = {
    /** Rows whose payee has no customer linked. */
    unlinkedPayees: number;
    /** Rows missing required documents. */
    missingDocuments: number;
    /** Rows shown as Draft. */
    drafts: number;
    /** Rows with some other warning or error. */
    other: number;
    /** Rows with any reason at all; each row counts once. */
    total: number;
};

const STATUS_RANK: Record<string, number> = Object.fromEntries(
    TRANSACTION_STATUSES.map((status, index) => [status, index]),
);

/** Like the list: an empty or unknown status reads as pending. */
const normalizeStatus = (status: string | null | undefined) =>
    status && status in STATUS_RANK ? status : 'pending';

/**
 * The status each row shows: its own, except that a split parent shows the
 * lowest status among its children, the way the list's Status column does.
 */
export function getDisplayStatuses<T extends AttentionRow>(
    rows: T[],
): Map<string, string> {
    const lowestChildStatus = new Map<string, string>();
    for (const row of rows) {
        if (row.splitType !== 'child' || !row.splitGroupId) continue;
        const status = normalizeStatus(row.status);
        const current = lowestChildStatus.get(row.splitGroupId);
        if (!current || STATUS_RANK[status] < STATUS_RANK[current]) {
            lowestChildStatus.set(row.splitGroupId, status);
        }
    }

    const statuses = new Map<string, string>();
    for (const row of rows) {
        const fromChildren =
            row.splitType === 'parent' && row.splitGroupId
                ? lowestChildStatus.get(row.splitGroupId)
                : undefined;
        statuses.set(row.id, fromChildren ?? normalizeStatus(row.status));
    }
    return statuses;
}

/** Every reason a row needs attention; empty when it needs none. */
export function getAttentionReasons(
    row: Omit<AttentionRow, 'id'>,
    displayStatus: string,
): AttentionReason[] {
    const reasons = new Set<AttentionReason>();
    for (const issue of validateTransaction(row)) {
        if (issue.code === 'customer-unlinked') reasons.add('customer');
        else if (issue.type === 'documents') reasons.add('documents');
        else reasons.add('other');
    }
    if (typeof row.hasAllRequiredDocuments === 'boolean') {
        // Drafts and year-closing entries are exempt, as in the row's own
        // warning.
        if (
            row.status !== 'draft' &&
            !row.closingPeriodId &&
            !row.hasAllRequiredDocuments
        ) {
            reasons.add('documents');
        } else {
            reasons.delete('documents');
        }
    }
    if (displayStatus === 'draft') reasons.add('draft');
    return ATTENTION_REASONS.filter((reason) => reasons.has(reason));
}

/** Whether a row with these reasons passes an `?attention=` filter. */
export const matchesAttentionFilter = (
    reasons: readonly AttentionReason[],
    filter: AttentionFilter,
) => (filter === '1' ? reasons.length > 0 : reasons.includes(filter));

/** The reasons of every row, by row id. */
export function getAttentionByRow<T extends AttentionRow>(
    rows: T[],
): Map<string, AttentionReason[]> {
    const statuses = getDisplayStatuses(rows);
    return new Map(
        rows.map((row) => [
            row.id,
            getAttentionReasons(row, statuses.get(row.id) ?? 'pending'),
        ]),
    );
}

/** How many rows need attention, by reason and in all. */
export function countAttention<T extends AttentionRow>(
    rows: T[],
): AttentionCounts {
    const counts: AttentionCounts = {
        unlinkedPayees: 0,
        missingDocuments: 0,
        drafts: 0,
        other: 0,
        total: 0,
    };
    for (const reasons of getAttentionByRow(rows).values()) {
        if (reasons.length === 0) continue;
        counts.total += 1;
        if (reasons.includes('customer')) counts.unlinkedPayees += 1;
        if (reasons.includes('documents')) counts.missingDocuments += 1;
        if (reasons.includes('draft')) counts.drafts += 1;
        if (reasons.includes('other')) counts.other += 1;
    }
    return counts;
}
