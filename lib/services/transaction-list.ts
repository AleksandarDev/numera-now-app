import { db } from '@/db/drizzle';
import {
    formatTransactionsExport,
    type TransactionExportFormat,
} from '@/lib/export-transactions';
import {
    listTransactionIndex,
    listTransactions,
} from '@/lib/services/finance-entities';
import {
    arrangeTransactions,
    type TransactionRowFilters,
    type TransactionSort,
    takePage,
    withSplitDetails,
} from '@/lib/transaction-list';
import { convertAmountFromMiliunits } from '@/lib/utils';

export type TransactionListFilters = TransactionRowFilters & {
    userId: string;
    from?: string;
    to?: string;
    accountId?: string;
    payeeCustomerId?: string;
};

/**
 * One page of the Transactions list. The order is worked out from a light
 * row per transaction in the period; only the page's own rows are loaded in
 * full. "Needs attention" and sorting by tag read more than the light rows
 * have, so those load the whole period.
 */
export async function getTransactionPage(
    {
        search,
        status,
        attention,
        sort,
        page,
        pageSize,
        ...scope
    }: TransactionListFilters & {
        sort?: TransactionSort | null;
        page: number;
        pageSize: number;
    },
    database: typeof db = db,
) {
    const needsFullRows = Boolean(attention) || sort?.by === 'tags';
    const full = needsFullRows ? await listTransactions(scope, database) : null;
    const index = full ?? (await listTransactionIndex(scope, database));

    const {
        rows: pageRows,
        page: current,
        hasNextPage,
    } = takePage(
        arrangeTransactions<(typeof index)[number]>(
            index,
            { search, status, attention },
            sort,
        ),
        page,
        pageSize,
    );

    // A split's rows describe the whole split, so load all of it.
    const ids = new Set(pageRows.map((row) => row.id));
    const splits = new Set(pageRows.map((row) => row.splitGroupId));
    const needed = (row: { id: string; splitGroupId: string | null }) =>
        ids.has(row.id) ||
        (row.splitGroupId !== null && splits.has(row.splitGroupId));
    const rows =
        full?.filter(needed) ??
        (ids.size > 0
            ? await listTransactions(
                  {
                      userId: scope.userId,
                      ids: index.filter(needed).map((row) => row.id),
                  },
                  database,
              )
            : []);

    const byId = new Map(withSplitDetails(rows).map((row) => [row.id, row]));
    return {
        // A transaction deleted between the two reads is left out.
        rows: [...ids].flatMap((id) => byId.get(id) ?? []),
        page: current,
        hasNextPage,
    };
}

/** Every transaction that matches, newest first, as a CSV or Markdown file. */
export async function exportTransactionList(
    {
        search,
        status,
        attention,
        format,
        ...scope
    }: TransactionListFilters & { format: TransactionExportFormat },
    database: typeof db = db,
) {
    const rows = arrangeTransactions(await listTransactions(scope, database), {
        search,
        status,
        attention,
    }).flat();
    return {
        count: rows.length,
        content: formatTransactionsExport(
            rows.map((row) => ({
                ...row,
                amount: convertAmountFromMiliunits(row.amount),
            })),
            format,
        ),
    };
}
