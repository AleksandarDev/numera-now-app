/**
 * Changing many transactions at once: which of the selected ones change, and
 * why the others don't. The preview and the change itself both use
 * `planBulkEdit`, and its rules are the ones for editing a single
 * transaction (`PATCH /transactions/:id`).
 *
 * Pure, with relative `.ts` imports only, so `node --test` can load it.
 */

import { getStatusChangeError } from './status-transition.ts';
import {
    TRANSACTION_STATUS_INFO,
    TRANSACTION_STATUSES,
    type TransactionStatus,
    toTransactionStatus,
    transactionStatusRank,
} from './transaction-status.ts';

/** The most transactions one request may name. */
export const BULK_EDIT_LIMIT = 500;

/** The statuses a transaction can be moved to; nothing moves to Draft. */
export const BULK_STATUS_TARGETS = [
    'pending',
    'completed',
    'reconciled',
] as const;

export type BulkStatusTarget = (typeof BULK_STATUS_TARGETS)[number];

export type BulkTransactionChange =
    | { type: 'status'; status: BulkStatusTarget }
    /** Adds and removes tags; a transaction's other tags stay. */
    | { type: 'tags'; add: string[]; remove: string[] }
    /** An account left out stays as it is. */
    | {
          type: 'accounts';
          creditAccountId?: string;
          debitAccountId?: string;
      };

/** Why a selected transaction stays as it is, in the order they're listed. */
export const BULK_SKIP_REASONS = [
    'unchanged',
    'closed-period',
    'not-next',
    'locked',
    'split',
    'no-customer',
    'no-accounts',
    'single-account',
    'same-account',
    'documents',
    'missing',
    'changed',
] as const;

export type BulkSkipReason = (typeof BULK_SKIP_REASONS)[number];

export type BulkEditRow = {
    id: string;
    status: string;
    payee: string | null;
    payeeCustomerId: string | null;
    accountId: string | null;
    creditAccountId: string | null;
    debitAccountId: string | null;
    splitType: string | null;
    tagIds: string[];
    isInClosedPeriod: boolean;
};

export type BulkEditContext = {
    doubleEntryMode: boolean;
    /** The user's "move drafts to pending automatically" setting. */
    autoDraftToPending: boolean;
    /** Transactions with everything Reconciled needs from their documents. */
    reconcilableIds?: ReadonlySet<string>;
};

/** The values that change on one transaction. */
export type BulkEditValues = {
    status?: TransactionStatus;
    creditAccountId?: string;
    debitAccountId?: string;
    /** All of its tags after the change. */
    tagIds?: string[];
};

export type BulkEditUpdate<Row extends BulkEditRow = BulkEditRow> = {
    row: Row;
    values: BulkEditValues;
};

export type BulkEditPlan<Row extends BulkEditRow = BulkEditRow> = {
    updates: BulkEditUpdate<Row>[];
    skipped: { id: string; reason: BulkSkipReason }[];
};

/** What the preview and the change both answer with. */
export type BulkEditResult = {
    /** How many transactions change, or did. */
    updated: number;
    /** Drafts among them that move to Pending, by the user's setting. */
    promoted: number;
    skipped: { reason: BulkSkipReason; count: number }[];
};

type Outcome = { values: BulkEditValues } | { skip: BulkSkipReason };

const planStatus = (
    row: BulkEditRow,
    target: BulkStatusTarget,
    context: BulkEditContext,
): Outcome => {
    if (row.status === target) return { skip: 'unchanged' };
    if (row.isInClosedPeriod) return { skip: 'closed-period' };
    if (getStatusChangeError(row.status, target)) return { skip: 'not-next' };
    if (!row.payee && !row.payeeCustomerId) return { skip: 'no-customer' };
    if (context.doubleEntryMode) {
        if (!row.creditAccountId || !row.debitAccountId) {
            return { skip: 'no-accounts' };
        }
        if (row.accountId) return { skip: 'single-account' };
    }
    if (target === 'reconciled' && !context.reconcilableIds?.has(row.id)) {
        return { skip: 'documents' };
    }
    return { values: { status: target } };
};

const planTags = (
    row: BulkEditRow,
    change: Extract<BulkTransactionChange, { type: 'tags' }>,
): Outcome => {
    const current = new Set(row.tagIds);
    const next = new Set([...row.tagIds, ...change.add]);
    for (const id of change.remove) next.delete(id);

    const isSame =
        next.size === current.size && [...next].every((id) => current.has(id));
    if (isSame) return { skip: 'unchanged' };
    if (row.isInClosedPeriod) return { skip: 'closed-period' };
    return { values: { tagIds: [...next] } };
};

const planAccounts = (
    row: BulkEditRow,
    change: Extract<BulkTransactionChange, { type: 'accounts' }>,
    context: BulkEditContext,
): Outcome => {
    // Its parts carry the accounts; the split itself only shows them.
    if (row.splitType === 'parent') return { skip: 'split' };

    const creditAccountId = change.creditAccountId ?? row.creditAccountId;
    const debitAccountId = change.debitAccountId ?? row.debitAccountId;
    if (
        creditAccountId === row.creditAccountId &&
        debitAccountId === row.debitAccountId
    ) {
        return { skip: 'unchanged' };
    }
    if (row.isInClosedPeriod) return { skip: 'closed-period' };
    if (row.status === 'completed' || row.status === 'reconciled') {
        return { skip: 'locked' };
    }
    // One account holds the whole amount, with its sign. Adding a debit or
    // credit account next to it would count the amount twice.
    if (row.accountId) return { skip: 'single-account' };
    if (creditAccountId && creditAccountId === debitAccountId) {
        return { skip: 'same-account' };
    }

    const hasBoth = Boolean(creditAccountId && debitAccountId);
    if (context.doubleEntryMode && row.status !== 'draft' && !hasBoth) {
        return { skip: 'no-accounts' };
    }

    const promotes =
        context.autoDraftToPending &&
        row.status === 'draft' &&
        Boolean(row.payee || row.payeeCustomerId) &&
        (!context.doubleEntryMode || hasBoth);
    return {
        values: {
            ...(creditAccountId && creditAccountId !== row.creditAccountId
                ? { creditAccountId }
                : {}),
            ...(debitAccountId && debitAccountId !== row.debitAccountId
                ? { debitAccountId }
                : {}),
            ...(promotes ? { status: 'pending' as const } : {}),
        },
    };
};

/** Decides, for each row, what changes or why nothing does. */
export function planBulkEdit<Row extends BulkEditRow>(
    rows: readonly Row[],
    change: BulkTransactionChange,
    context: BulkEditContext,
): BulkEditPlan<Row> {
    const plan: BulkEditPlan<Row> = { updates: [], skipped: [] };
    for (const row of rows) {
        const outcome =
            change.type === 'status'
                ? planStatus(row, change.status, context)
                : change.type === 'tags'
                  ? planTags(row, change)
                  : planAccounts(row, change, context);
        if ('skip' in outcome) {
            plan.skipped.push({ id: row.id, reason: outcome.skip });
        } else {
            plan.updates.push({ row, values: outcome.values });
        }
    }
    return plan;
}

/** The plan in numbers, with the reasons in `BULK_SKIP_REASONS` order. */
export function summarizeBulkEdit(
    plan: Pick<BulkEditPlan, 'updates' | 'skipped'>,
    change: BulkTransactionChange,
): BulkEditResult {
    const counts = new Map<BulkSkipReason, number>();
    for (const { reason } of plan.skipped) {
        counts.set(reason, (counts.get(reason) ?? 0) + 1);
    }
    return {
        updated: plan.updates.length,
        promoted:
            change.type === 'status'
                ? 0
                : plan.updates.filter(({ values }) => values.status).length,
        skipped: BULK_SKIP_REASONS.flatMap((reason) => {
            const count = counts.get(reason);
            return count ? [{ reason, count }] : [];
        }),
    };
}

const SKIP_LABELS: Record<
    Exclude<BulkSkipReason, 'unchanged' | 'not-next'>,
    string
> = {
    'closed-period': 'In a closed period',
    locked: 'Completed or reconciled, so the accounts are locked',
    split: 'Split: select its parts to change their accounts',
    'no-customer': 'No customer or payee',
    'no-accounts': 'Missing a debit or credit account',
    'single-account': 'Recorded on one account, not debit and credit',
    'same-account': 'Debit and credit would be the same account',
    documents: 'Missing the documents Reconciled needs',
    missing: 'Deleted or no longer available',
    changed: 'Changed in the meantime',
};

/** Why these were skipped, e.g. "Already Completed". */
export function describeBulkSkip(
    reason: BulkSkipReason,
    change: BulkTransactionChange,
): string {
    if (reason === 'unchanged') {
        return change.type === 'status'
            ? `Already ${TRANSACTION_STATUS_INFO[change.status].label}`
            : 'Nothing to change';
    }
    if (reason === 'not-next') {
        if (change.type !== 'status') return 'Not possible from this status';
        const previous =
            TRANSACTION_STATUSES[transactionStatusRank(change.status) - 1];
        return `Not ${TRANSACTION_STATUS_INFO[previous].label}, so can’t move to ${TRANSACTION_STATUS_INFO[change.status].label}`;
    }
    return SKIP_LABELS[reason];
}

/**
 * The status to offer first: the next one for most of the selection. Ties go
 * to the earlier status, and `pending` when nothing can move.
 */
export function suggestBulkStatus(
    statuses: readonly (string | null | undefined)[],
): BulkStatusTarget {
    const counts = new Map<BulkStatusTarget, number>();
    for (const status of statuses) {
        const rank = transactionStatusRank(toTransactionStatus(status));
        const next = BULK_STATUS_TARGETS[rank];
        if (next) counts.set(next, (counts.get(next) ?? 0) + 1);
    }
    return BULK_STATUS_TARGETS.reduce<BulkStatusTarget>(
        (best, target) =>
            (counts.get(target) ?? 0) > (counts.get(best) ?? 0) ? target : best,
        'pending',
    );
}
