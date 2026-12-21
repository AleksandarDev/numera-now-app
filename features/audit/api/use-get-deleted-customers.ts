import { useQuery } from '@tanstack/react-query';

import { client } from '@/lib/hono';

/** The user's deleted customers, for the audit trash. */
export const useGetDeletedCustomers = () =>
    useQuery({
        queryKey: ['customers', { deleted: 'only' }],
        queryFn: async () => {
            const response = await client.api.customers.$get({
                query: { search: undefined, deleted: 'only' },
            });

            if (!response.ok) {
                throw new Error('Failed to fetch deleted customers.');
            }

            const { data } = await response.json();
            return data;
        },
    });
