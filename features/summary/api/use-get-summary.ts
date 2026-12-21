import { useQuery } from '@tanstack/react-query';
import { parseAsString, useQueryState } from 'nuqs';

import { usePeriod, withPeriodLoading } from '@/features/period/use-period';
import { client } from '@/lib/hono';
import { convertAmountFromMiliunits } from '@/lib/utils';

export const useGetSummary = (overrideAccountId?: string) => {
    const period = usePeriod();
    const [accountId] = useQueryState('accountId', parseAsString);
    const queryFrom = period.from ?? '';
    const queryTo = period.to ?? '';
    // Use overrideAccountId if provided, otherwise use accountId from query state
    const queryAccountId = overrideAccountId ?? accountId ?? '';

    const query = useQuery({
        enabled: period.isReady,
        queryKey: [
            'summary',
            { from: queryFrom, to: queryTo, accountId: queryAccountId },
        ],
        queryFn: async () => {
            const response = await client.api.summary.$get({
                query: {
                    from: queryFrom,
                    to: queryTo,
                    accountId: queryAccountId,
                },
            });

            if (!response.ok) throw new Error('Failed to fetch summary.');

            const { data } = await response.json();

            return {
                ...data,
                incomeAmount: convertAmountFromMiliunits(data.incomeAmount),
                expensesAmount: convertAmountFromMiliunits(data.expensesAmount),
                netAmount: convertAmountFromMiliunits(data.netAmount),
                lastNetAmount: convertAmountFromMiliunits(data.lastNetAmount),
                cashAmount: convertAmountFromMiliunits(data.cashAmount),
                cashOpening: convertAmountFromMiliunits(data.cashOpening),
                months: data.months.map((month) => ({
                    ...month,
                    income: convertAmountFromMiliunits(month.income),
                    expenses: convertAmountFromMiliunits(month.expenses),
                    net: convertAmountFromMiliunits(month.net),
                    cash: convertAmountFromMiliunits(month.cash),
                })),
                tags: data.tags.map((tag) => ({
                    ...tag,
                    value: convertAmountFromMiliunits(tag.value),
                })),
                days: data.days.map((day) => ({
                    ...day,
                    income: convertAmountFromMiliunits(day.income),
                    expenses: convertAmountFromMiliunits(day.expenses),
                })),
            };
        },
    });

    return withPeriodLoading(query, period.isReady);
};
