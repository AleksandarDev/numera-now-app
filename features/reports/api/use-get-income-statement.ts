import { keepPreviousData, useQuery } from '@tanstack/react-query';

import { usePeriod, withPeriodLoading } from '@/features/period/use-period';
import { client } from '@/lib/hono';
import { convertAmountFromMiliunits } from '@/lib/utils';

export const useGetIncomeStatement = () => {
    const period = usePeriod();
    const queryFrom = period.from ?? '';
    const queryTo = period.to ?? '';

    const query = useQuery({
        enabled: period.isReady,
        queryKey: ['income-statement', { from: queryFrom, to: queryTo }],
        placeholderData: keepPreviousData,
        queryFn: async () => {
            const response = await client.api.reports['income-statement'].$get({
                query: {
                    from: queryFrom,
                    to: queryTo,
                },
            });

            if (!response.ok)
                throw new Error('Failed to fetch income statement.');

            const { data } = await response.json();

            return {
                ...data,
                incomeAccounts: data.incomeAccounts.map((account) => ({
                    ...account,
                    balance: convertAmountFromMiliunits(account.balance),
                })),
                expenseAccounts: data.expenseAccounts.map((account) => ({
                    ...account,
                    balance: convertAmountFromMiliunits(account.balance),
                })),
                totalIncome: convertAmountFromMiliunits(data.totalIncome),
                totalExpenses: convertAmountFromMiliunits(data.totalExpenses),
                netIncome: convertAmountFromMiliunits(data.netIncome),
            };
        },
    });

    return withPeriodLoading(query, period.isReady);
};
