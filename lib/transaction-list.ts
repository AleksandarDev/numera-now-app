/**
 * How the Transactions list is put together: what a split shows, which rows
 * match the filters, in which order, and what fits on a page.
 *
 * The server runs these on a light row per transaction, then loads the full
 * rows of one page. A split's parent and parts are one block: they're sorted
 * as one and never end up on different pages.
 *
 * Pure, with relative `.ts` imports only, so `node --test` can load it.
 */

import {
    type AttentionFilter,
    type AttentionRow,
    getAttentionByRow,
    getDisplayStatuses,
    matchesAttentionFilter,
} from './transaction-attention.ts';
import {
    TRANSACTION_STATUSES,
    type TransactionStatus,
    toTransactionStatus,
} from './transaction-status.ts';

/** The columns the list can be sorted by, named like the table's columns. */
export const TRANSACTION_SORTS = [
    'status',
    'date',
    'payeeCustomerName',
    'amount',
    'tags',
] as const;

export type TransactionSort = {
    by: (typeof TRANSACTION_SORTS)[number];
    desc: boolean;
};

export const MAX_TRANSACTION_PAGE_SIZE = 200;

type ListTag = { id: string; name: string; color?: string | null };
type ListAccount = { id: string; name: string; code?: string | null };

/** What the rules read; the light rows have only some of it. */
export type TransactionListRow = {
    id: string;
    date: Date | string;
    amount: number;
    status?: string | null;
    payee?: string | null;
    payeeCustomerName?: string | null;
    splitType?: string | null;
    splitGroupId?: string | null;
    tags?: ListTag[];
    documentCount?: number;
    hasAllRequiredDocuments?: boolean;
    requiredDocumentTypes?: number;
    attachedRequiredTypes?: number;
    minRequiredDocuments?: number;
    accountId?: string | null;
    account?: string | null;
    accountCode?: string | null;
    creditAccountId?: string | null;
    creditAccount?: string | null;
    creditAccountCode?: string | null;
    debitAccountId?: string | null;
    debitAccount?: string | null;
    debitAccountCode?: string | null;
};

export type SplitMeta = {
    role: 'parent' | 'child';
    childIndex?: number;
    childCount?: number;
    isLastChild?: boolean;
};

/** What a split's parent row shows, gathered from its parts. */
export type SplitSummary = {
    /** The lowest status among the parts. */
    status: TransactionStatus;
    tags: ListTag[];
    documentCount: number;
    hasAllRequiredDocuments: boolean;
    requiredDocumentTypes: number;
    attachedRequiredTypes: number;
    minRequiredDocuments: number;
    totalAmount: number;
    creditAccounts: ListAccount[];
    debitAccounts: ListAccount[];
    singleAccounts: ListAccount[];
    customers: string[];
};

export type WithSplitDetails<T> = T & {
    splitMeta?: SplitMeta;
    splitSummary?: SplitSummary;
};

const statusRank = (status: string | null | undefined) =>
    TRANSACTION_STATUSES.indexOf(toTransactionStatus(status));

const compareIds = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Newest first; the id settles ties, so pages don't shuffle. */
const byDate = (a: TransactionListRow, b: TransactionListRow) =>
    new Date(b.date).getTime() - new Date(a.date).getTime() ||
    compareIds(a.id, b.id);

const uniqueAccounts = (
    accounts: [
        id: string | null | undefined,
        name: string | null | undefined,
        code: string | null | undefined,
    ][],
): ListAccount[] => {
    const byId = new Map<string, ListAccount>();
    for (const [id, name, code] of accounts) {
        if (id && name && !byId.has(id)) byId.set(id, { id, name, code });
    }
    return [...byId.values()];
};

function summarizeSplit(parts: TransactionListRow[]): SplitSummary {
    const most = (values: (number | undefined)[]) =>
        Math.max(...values.map((value) => value ?? 0));
    return {
        status: TRANSACTION_STATUSES[
            Math.min(...parts.map((part) => statusRank(part.status)))
        ],
        tags: [
            ...new Map(
                parts
                    .flatMap((part) => part.tags ?? [])
                    .map((tag) => [tag.id, tag]),
            ).values(),
        ],
        documentCount: most(parts.map((part) => part.documentCount)),
        hasAllRequiredDocuments: parts.every(
            (part) => part.hasAllRequiredDocuments ?? true,
        ),
        requiredDocumentTypes: most(
            parts.map((part) => part.requiredDocumentTypes),
        ),
        attachedRequiredTypes: Math.min(
            ...parts.map((part) => part.attachedRequiredTypes ?? 0),
        ),
        minRequiredDocuments: most(
            parts.map((part) => part.minRequiredDocuments),
        ),
        totalAmount: parts.reduce((sum, part) => sum + part.amount, 0),
        creditAccounts: uniqueAccounts(
            parts.map((part) => [
                part.creditAccountId,
                part.creditAccount,
                part.creditAccountCode,
            ]),
        ),
        debitAccounts: uniqueAccounts(
            parts.map((part) => [
                part.debitAccountId,
                part.debitAccount,
                part.debitAccountCode,
            ]),
        ),
        singleAccounts: uniqueAccounts(
            parts.map((part) => [
                part.accountId,
                part.account,
                part.accountCode,
            ]),
        ),
        customers: [
            ...new Set(
                parts
                    .map((part) => part.payeeCustomerName ?? part.payee)
                    .filter((name): name is string => Boolean(name)),
            ),
        ],
    };
}

/**
 * The rows, newest first, with each split's parts right after its parent.
 * Parts whose parent isn't among the rows stay together at their own date.
 */
function toBlocks<T extends TransactionListRow>(rows: T[]): T[][] {
    const splits = new Map<string, T[]>();
    const blocks: T[][] = [];
    for (const row of [...rows].sort(byDate)) {
        const isSplit =
            row.splitGroupId &&
            (row.splitType === 'parent' || row.splitType === 'child');
        if (!isSplit || !row.splitGroupId) {
            blocks.push([row]);
            continue;
        }
        const block = splits.get(row.splitGroupId);
        if (!block) {
            const created = [row];
            splits.set(row.splitGroupId, created);
            blocks.push(created);
        } else if (row.splitType === 'parent') {
            block.unshift(row);
        } else {
            block.push(row);
        }
    }
    // A block sits where its first row belongs, even if a part is newer.
    return blocks.sort(([a], [b]) => byDate(a, b));
}

const withDetails = <T extends TransactionListRow>(
    blocks: T[][],
): WithSplitDetails<T>[][] =>
    blocks.map((block) => {
        const parts = block.filter((row) => row.splitType === 'child');
        return block.map((row): WithSplitDetails<T> => {
            if (!row.splitGroupId) return row;
            if (row.splitType === 'parent') {
                return {
                    ...row,
                    splitMeta: { role: 'parent', childCount: parts.length },
                    ...(parts.length > 0 && {
                        splitSummary: summarizeSplit(parts),
                    }),
                };
            }
            if (row.splitType !== 'child') return row;
            const index = parts.indexOf(row);
            return {
                ...row,
                splitMeta: {
                    role: 'child',
                    childIndex: index,
                    childCount: parts.length,
                    isLastChild: index === parts.length - 1,
                },
            };
        });
    });

/** The rows in the list's own order, with what the splits among them show. */
export const withSplitDetails = <T extends TransactionListRow>(
    rows: T[],
): WithSplitDetails<T>[] => withDetails(toBlocks(rows)).flat();

/** The names a row shows: the customer, else the payee; a split's are its parts'. */
const shownNames = (row: WithSplitDetails<TransactionListRow>): string[] =>
    row.splitSummary
        ? row.splitSummary.customers
        : [row.payeeCustomerName || row.payee || ''];

const collator = new Intl.Collator('en', { numeric: true });

const COMPARE: Record<
    TransactionSort['by'],
    (
        a: WithSplitDetails<TransactionListRow>,
        b: WithSplitDetails<TransactionListRow>,
    ) => number
> = {
    status: (a, b) =>
        statusRank(a.splitSummary?.status ?? a.status) -
        statusRank(b.splitSummary?.status ?? b.status),
    date: (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime(),
    payeeCustomerName: (a, b) =>
        collator.compare(shownNames(a)[0] ?? '', shownNames(b)[0] ?? ''),
    amount: (a, b) =>
        (a.splitSummary?.totalAmount ?? a.amount) -
        (b.splitSummary?.totalAmount ?? b.amount),
    tags: (a, b) => collator.compare(tagNames(a), tagNames(b)),
};

const tagNames = (row: WithSplitDetails<TransactionListRow>) =>
    (row.splitSummary?.tags ?? row.tags ?? [])
        .map((tag) => tag.name)
        .sort(collator.compare)
        .join(', ');

export type TransactionRowFilters = {
    /** Part of the customer or payee name the row shows. */
    search?: string | null;
    status?: TransactionStatus | null;
    /** Reads the fields of `AttentionRow`, so it needs full rows. */
    attention?: AttentionFilter | null;
};

/**
 * The rows that match, as blocks in list order. A split shows only its
 * matching rows, but what they say comes from the whole split.
 */
export function arrangeTransactions<T extends TransactionListRow>(
    rows: T[],
    { search, status, attention }: TransactionRowFilters = {},
    sort?: TransactionSort | null,
): WithSplitDetails<T>[][] {
    const wanted = search?.trim().toLowerCase();
    const statuses = status ? getDisplayStatuses(rows) : null;
    const reasons = attention
        ? getAttentionByRow(rows as AttentionRow[])
        : null;

    const blocks = withDetails(toBlocks(rows))
        .map((block) =>
            block.filter(
                (row) =>
                    (!wanted ||
                        shownNames(row).some((name) =>
                            name.toLowerCase().includes(wanted),
                        )) &&
                    (!statuses || statuses.get(row.id) === status) &&
                    (!reasons ||
                        !attention ||
                        matchesAttentionFilter(
                            reasons.get(row.id) ?? [],
                            attention,
                        )),
            ),
        )
        .filter((block) => block.length > 0);

    if (!sort) return blocks;
    const compare = COMPARE[sort.by];
    const direction = sort.desc ? -1 : 1;
    // Sorting is stable, so equal blocks stay newest first either way.
    return blocks.sort(([a], [b]) => direction * compare(a, b));
}

/**
 * One page of blocks. A page holds up to `pageSize` rows and ends early
 * rather than cut a split; only a split longer than a page goes over. Asking
 * for a page past the end gives the last one.
 */
export function takePage<T>(blocks: T[][], page: number, pageSize: number) {
    const starts = [0];
    let size = 0;
    for (const [index, block] of blocks.entries()) {
        if (size > 0 && size + block.length > pageSize) {
            starts.push(index);
            size = 0;
        }
        size += block.length;
    }
    const current = Math.min(Math.max(1, page), starts.length);
    return {
        rows: blocks.slice(starts[current - 1], starts[current]).flat(),
        page: current,
        hasNextPage: current < starts.length,
    };
}
