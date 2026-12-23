'use client';

import { TriangleAlert } from 'lucide-react';
import { parseAsString, useQueryStates } from 'nuqs';
import { useEffect, useMemo, useState } from 'react';
import type { DataTable } from '@/components/data-table';
import { EmptyState } from '@/components/empty-state';
import { Button } from '@/components/ui/button';
import { usePeriod } from '@/features/period/use-period';
import {
    type TransactionListQuery,
    type TransactionRow,
    useGetTransactionPage,
} from '@/features/transactions/api/use-get-transaction-page';
import { useServerTable } from '@/hooks/use-server-table';
import { TRANSACTION_SORTS } from '@/lib/transaction-list';
import { useTransactionListFilters } from './use-transaction-list-filters';

const SEARCH_DELAY_MS = 250;

/** The value, once it has stopped changing for a moment. */
function useSettled<T>(value: T, delay: number) {
    const [settled, setSettled] = useState(value);
    useEffect(() => {
        const timer = window.setTimeout(() => setSettled(value), delay);
        return () => window.clearTimeout(timer);
    }, [value, delay]);
    return settled;
}

/** The Transactions list's filters from the URL, with the period and search. */
export function useTransactionListQuery(search = ''): {
    filters: TransactionListQuery;
    isReady: boolean;
} {
    const { from, to, isReady } = usePeriod();
    const [{ accountId, customerId }] = useQueryStates({
        accountId: parseAsString,
        customerId: parseAsString,
    });
    const { status, attention } = useTransactionListFilters();

    const filters = useMemo(
        () => ({
            from: from ?? undefined,
            to: to ?? undefined,
            accountId: accountId ?? undefined,
            // The URL's `customerId` is the API's `payeeCustomerId`.
            payeeCustomerId: customerId ?? undefined,
            search: search.trim() || undefined,
            status: status ?? undefined,
            attention: attention ?? undefined,
        }),
        [from, to, accountId, customerId, search, status, attention],
    );
    return { filters, isReady };
}

/** The filters of one customer's transactions in the period. */
export function useCustomerTransactionsQuery(customerId: string): {
    filters: TransactionListQuery;
    isReady: boolean;
} {
    const { from, to, isReady } = usePeriod();
    const filters = useMemo(
        () => ({
            from: from ?? undefined,
            to: to ?? undefined,
            payeeCustomerId: customerId,
        }),
        [from, to, customerId],
    );
    return { filters, isReady };
}

/**
 * What a `DataTable` needs to show transactions a page at a time: spread
 * the result into it.
 */
export function useTransactionTable({
    paginationKey,
    filters: currentFilters,
    isReady,
    autoPageSize = false,
    emptyState,
}: {
    paginationKey: string;
    filters: TransactionListQuery;
    isReady: boolean;
    autoPageSize?: boolean;
    emptyState?: React.ReactNode;
}) {
    // Only typing waits; picking a filter takes effect at once.
    const search = useSettled(currentFilters.search, SEARCH_DELAY_MS);
    const filters = useMemo(
        () => ({ ...currentFilters, search }),
        [currentFilters, search],
    );
    const table = useServerTable({
        paginationKey,
        filterKey: JSON.stringify(filters),
        isReady,
        autoPageSize,
    });
    const { page, pageSize, setPage } = table;

    const [sorting] = table.sorting;
    const sortBy = TRANSACTION_SORTS.find((column) => column === sorting?.id);
    const query = useGetTransactionPage(
        isReady && pageSize !== null
            ? {
                  filters,
                  page,
                  pageSize,
                  sort: sortBy ? { by: sortBy, desc: sorting.desc } : null,
              }
            : null,
    );
    const { data, isPlaceholderData } = query;

    // The page asked for is gone, e.g. after deleting its last rows.
    const loadedPage = isPlaceholderData ? undefined : data?.loaded.page;
    useEffect(() => {
        if (loadedPage !== undefined && loadedPage < page) setPage(loadedPage);
    }, [loadedPage, page, setPage]);

    return {
        paginationKey,
        autoPageSize,
        data: data?.rows ?? NO_ROWS,
        getRowId: (row: TransactionRow) => row.id,
        isLoading: query.isPending,
        server: {
            ...table,
            loaded: data?.loaded,
            isUpdating: isPlaceholderData,
        },
        emptyState: query.isError ? (
            <EmptyState
                icon={TriangleAlert}
                title="Couldn’t load the transactions"
                action={
                    <Button
                        variant="outline"
                        size="sm"
                        onClick={() => void query.refetch()}
                    >
                        Try again
                    </Button>
                }
            />
        ) : (
            emptyState
        ),
    } satisfies Partial<
        React.ComponentProps<typeof DataTable<TransactionRow, unknown>>
    >;
}

const NO_ROWS: TransactionRow[] = [];
