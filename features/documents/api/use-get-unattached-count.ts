import { useQuery } from '@tanstack/react-query';
import { client } from '@/lib/hono';

/**
 * How many documents aren't attached to a transaction: the Documents nav
 * badge and the inbox's size. Shares the `unattached-documents` key, so
 * anything that attaches or deletes a document refreshes it.
 */
export const useGetUnattachedCount = () =>
    useQuery({
        queryKey: ['unattached-documents', 'count'],
        queryFn: async () => {
            const response =
                await client.api.documents['unattached-count'].$get();

            if (!response.ok) {
                throw new Error('Failed to count unattached documents.');
            }

            const { data } = await response.json();
            return data;
        },
    });
