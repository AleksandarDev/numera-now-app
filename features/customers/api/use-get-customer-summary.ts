import { useQuery } from '@tanstack/react-query';

import { usePeriod, withPeriodLoading } from '@/features/period/use-period';
import { client } from '@/lib/hono';
import { convertAmountFromMiliunits } from '@/lib/utils';

const toUnits = <T extends { income: number; expenses: number; net: number }>(
    totals: T,
): T => ({
    ...totals,
    income: convertAmountFromMiliunits(totals.income),
    expenses: convertAmountFromMiliunits(totals.expenses),
    net: convertAmountFromMiliunits(totals.net),
});

/**
 * One customer's income, expenses and transaction count for the global
 * period and all time, in currency units.
 */
export const useGetCustomerSummary = (id?: string) => {
    const period = usePeriod();
    const from = period.from ?? undefined;
    const to = period.to ?? undefined;

    const query = useQuery({
        enabled: Boolean(id) && period.isReady,
        // Under 'transactions', so every transaction change refreshes it.
        queryKey: ['transactions', 'customer-summary', { id, from, to }],
        // Keep the numbers while the period changes, not when the customer does.
        placeholderData: (previous, previousQuery) =>
            (previousQuery?.queryKey[2] as { id?: string } | undefined)?.id ===
            id
                ? previous
                : undefined,
        queryFn: async () => {
            const response = await client.api.customers[':id'].summary.$get({
                param: { id: id ?? '' },
                query: { from, to },
            });

            if (!response.ok) {
                throw new Error('Failed to fetch the customer summary.');
            }

            const { data } = await response.json();
            return {
                ...data,
                period: toUnits(data.period),
                allTime: toUnits(data.allTime),
            };
        },
    });

    return withPeriodLoading(query, period.isReady);
};
