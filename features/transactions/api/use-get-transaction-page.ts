import {
    keepPreviousData,
    queryOptions,
    useQuery,
    useQueryClient,
} from '@tanstack/react-query';
import type { InferRequestType, InferResponseType } from 'hono';
import { useEffect } from 'react';
import { client } from '@/lib/hono';
import type { TransactionSort } from '@/lib/transaction-list';
import { convertAmountFromMiliunits } from '@/lib/utils';

type PageEndpoint = (typeof client.api.transactions.page)['$get'];

/** The list's filters, as the server takes them. */
export type TransactionListQuery = Omit<
    InferRequestType<PageEndpoint>['query'],
    'page' | 'pageSize' | 'sort' | 'order'
>;

/** A row of the Transactions list, with its amounts in currency units. */
export type TransactionRow = InferResponseType<
    PageEndpoint,
    200
>['data']['rows'][number];

export type TransactionPageRequest = {
    filters: TransactionListQuery;
    page: number;
    pageSize: number;
    sort: TransactionSort | null;
};

const pageQuery = (request: TransactionPageRequest) =>
    queryOptions({
        queryKey: ['transactions', 'page', request],
        queryFn: async () => {
            const { filters, page, pageSize, sort } = request;
            const response = await client.api.transactions.page.$get({
                query: {
                    ...filters,
                    page: String(page),
                    pageSize: String(pageSize),
                    ...(sort && {
                        sort: sort.by,
                        order: sort.desc ? 'desc' : 'asc',
                    }),
                },
            });

            if (!response.ok) throw new Error('Failed to fetch transactions.');

            const { data } = await response.json();
            return {
                rows: data.rows.map(
                    (row): TransactionRow => ({
                        ...row,
                        amount: convertAmountFromMiliunits(row.amount),
                        ...(row.splitSummary && {
                            splitSummary: {
                                ...row.splitSummary,
                                totalAmount: convertAmountFromMiliunits(
                                    row.splitSummary.totalAmount,
                                ),
                            },
                        }),
                    }),
                ),
                loaded: {
                    page: data.page,
                    hasNextPage: data.hasNextPage,
                    key: JSON.stringify(request),
                    filterKey: JSON.stringify(filters),
                },
            };
        },
    });

/**
 * One page of the Transactions list, searched, filtered and sorted on the
 * server. Loads the next page ahead, so turning to it is instant. Waits
 * while `request` is null.
 */
export const useGetTransactionPage = (
    request: TransactionPageRequest | null,
) => {
    const queryClient = useQueryClient();
    const query = useQuery({
        ...pageQuery(
            request ?? { filters: {}, page: 1, pageSize: 1, sort: null },
        ),
        enabled: request !== null,
        placeholderData: keepPreviousData,
    });

    const { data, isPlaceholderData } = query;
    // biome-ignore lint/correctness/useExhaustiveDependencies: `data` is this request's answer; it changes when the request does
    useEffect(() => {
        if (!request || !data?.loaded.hasNextPage || isPlaceholderData) return;
        void queryClient.prefetchQuery(
            pageQuery({ ...request, page: data.loaded.page + 1 }),
        );
    }, [data, isPlaceholderData, queryClient]);

    return query;
};
