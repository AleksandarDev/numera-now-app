import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { InferResponseType } from 'hono';
import { toast } from 'sonner';

import { throwIfNotOk } from '@/lib/api-response';
import { client } from '@/lib/hono';

type ResponseType = InferResponseType<
    (typeof client.api.transactions)[':id']['$delete']
>;

export const useDeleteTransaction = (id?: string) => {
    const queryClient = useQueryClient();

    const mutation = useMutation<ResponseType, Error>({
        mutationFn: async () => {
            const response = await client.api.transactions[':id'].$delete({
                param: { id },
            });

            await throwIfNotOk(response, 'Failed to delete transaction.');

            return await response.json();
        },
        onSuccess: () => {
            toast.success('Transaction deleted.');
            queryClient.invalidateQueries({
                queryKey: ['transaction', { id }],
            });
            queryClient.invalidateQueries({ queryKey: ['transactions'] });
            queryClient.invalidateQueries({ queryKey: ['summary'] });
        },
        onError: (error) => {
            toast.error(error.message || 'Failed to delete transaction.');
        },
    });

    return mutation;
};
