import { useQuery } from '@tanstack/react-query';

import { usePeriod, withPeriodLoading } from '@/features/period/use-period';
import { client } from '@/lib/hono';

/**
 * How many transactions in the period need attention, by reason. Counted on
 * the server with the Transactions list's own rules, so each count matches
 * the filtered list it links to. Keyed under `transactions` so every
 * transaction change refreshes it.
 */
export const useGetAttentionCounts = ({
    accountId,
    payeeCustomerId,
}: {
    accountId?: string;
    payeeCustomerId?: string;
} = {}) => {
    const period = usePeriod();
    const from = period.from ?? undefined;
    const to = period.to ?? undefined;

    const query = useQuery({
        enabled: period.isReady,
        queryKey: [
            'transactions',
            'attention',
            { from, to, accountId, payeeCustomerId },
        ],
        queryFn: async () => {
            const response = await client.api.transactions.attention.$get({
                query: { from, to, accountId, payeeCustomerId },
            });

            if (!response.ok) {
                throw new Error('Failed to fetch attention counts.');
            }

            const { data } = await response.json();
            return data;
        },
    });

    return withPeriodLoading(query, period.isReady);
};
