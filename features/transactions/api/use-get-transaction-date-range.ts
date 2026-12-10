import { useQuery } from '@tanstack/react-query';
import { client } from '@/lib/hono';

/**
 * Earliest and latest transaction dates (`yyyy-MM-dd`), or nulls when the
 * user has none. Keyed under `transactions` so every mutation that
 * invalidates transactions refreshes it too.
 */
export const useGetTransactionDateRange = () => {
    const query = useQuery({
        queryKey: ['transactions', 'date-range'],
        staleTime: 5 * 60 * 1000,
        queryFn: async () => {
            const response = await client.api.transactions['date-range'].$get();

            if (!response.ok) {
                throw new Error('Failed to fetch transaction date range.');
            }

            const { data } = await response.json();
            return data;
        },
    });

    return query;
};
