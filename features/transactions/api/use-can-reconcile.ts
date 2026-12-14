import { useQuery } from '@tanstack/react-query';
import { client } from '@/lib/hono';

type Options = {
    enabled?: boolean;
    /**
     * Changes when the transaction's documents change, so the check runs
     * again after an upload or delete. Use the document count.
     */
    revision?: number;
};

export const useCanReconcile = (
    transactionId?: string,
    { enabled = true, revision }: Options = {},
) => {
    const query = useQuery({
        enabled: !!transactionId && enabled,
        queryKey: ['can-reconcile', { transactionId, revision }],
        queryFn: async () => {
            if (!transactionId) throw new Error('Transaction ID is required');
            const response = await client.api.transactions[':id'][
                'can-reconcile'
            ].$get({
                param: { id: transactionId },
            });

            if (!response.ok) {
                throw new Error('Failed to check reconciliation status.');
            }

            const { data } = await response.json();
            return data;
        },
    });

    return query;
};
