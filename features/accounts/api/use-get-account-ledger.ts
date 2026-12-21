import { keepPreviousData, useQuery } from '@tanstack/react-query';

import { usePeriod, withPeriodLoading } from '@/features/period/use-period';
import { client } from '@/lib/hono';
import { convertAmountFromMiliunits } from '@/lib/utils';

const toUnits = convertAmountFromMiliunits;

/**
 * The account's ledger for the global period: the balance carried in, each
 * entry with its running balance (oldest first), and a summary per month.
 * Amounts are in currency units.
 */
export const useGetAccountLedger = (id?: string) => {
    const period = usePeriod();
    const from = period.from ?? undefined;
    const to = period.to ?? undefined;

    const query = useQuery({
        enabled: !!id && period.isReady,
        // Under `transactions`, so every transaction change refreshes it.
        queryKey: ['transactions', 'account-ledger', { id, from, to }],
        placeholderData: keepPreviousData,
        queryFn: async () => {
            if (!id) throw new Error('Account ID is required');

            const response = await client.api.accounts[':id'].ledger.$get({
                param: { id },
                query: { from, to },
            });

            if (!response.ok) {
                throw new Error('Failed to fetch account ledger.');
            }

            const { data } = await response.json();

            return {
                ...data,
                account: {
                    ...data.account,
                    openingBalance: toUnits(data.account.openingBalance),
                },
                openingBalance: toUnits(data.openingBalance),
                closingBalance: toUnits(data.closingBalance),
                debit: toUnits(data.debit),
                credit: toUnits(data.credit),
                months: data.months.map((month) => ({
                    ...month,
                    opening: toUnits(month.opening),
                    closing: toUnits(month.closing),
                    debit: toUnits(month.debit),
                    credit: toUnits(month.credit),
                })),
                entries: data.entries.map((entry) => ({
                    ...entry,
                    amount: toUnits(entry.amount),
                    debit: toUnits(entry.debit),
                    credit: toUnits(entry.credit),
                    balance: toUnits(entry.balance),
                })),
            };
        },
    });

    return withPeriodLoading(query, period.isReady);
};

export type AccountLedger = NonNullable<
    ReturnType<typeof useGetAccountLedger>['data']
>;
export type AccountLedgerEntry = AccountLedger['entries'][number];
export type AccountLedgerMonth = AccountLedger['months'][number];
