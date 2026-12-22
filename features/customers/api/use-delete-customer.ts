import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { InferResponseType } from 'hono';
import { toast } from 'sonner';

import { showUndoableDelete } from '@/hooks/use-undoable-delete';
import { throwIfNotOk } from '@/lib/api-response';
import { client } from '@/lib/hono';

type ResponseType = InferResponseType<
    (typeof client.api.customers)[':id']['$delete']
>;

/** Restores soft-deleted customers, e.g. to undo a delete. */
export const restoreCustomers = async (ids: string[]) => {
    for (const id of ids) {
        const response = await client.api.customers[':id'].restore.$post({
            param: { id },
        });
        await throwIfNotOk(response, 'Couldn’t restore the customer');
    }
};

export const useDeleteCustomer = (id?: string) => {
    const queryClient = useQueryClient();

    const mutation = useMutation<ResponseType, Error>({
        mutationFn: async () => {
            const response = await client.api.customers[':id'].$delete({
                param: { id },
            });
            if (!response.ok) {
                const errorData = (await response.json()) as ResponseType;
                const errorMessage =
                    'error' in errorData
                        ? errorData.error
                        : 'Couldn’t delete the customer';
                throw new Error(errorMessage);
            }
            return await response.json();
        },
        onSuccess: () => {
            const refresh = () => {
                queryClient.invalidateQueries({
                    queryKey: ['customer', { id }],
                });
                queryClient.invalidateQueries({ queryKey: ['customers'] });
                queryClient.invalidateQueries({
                    queryKey: ['payee-candidates'],
                });
            };
            refresh();
            if (!id) return;
            showUndoableDelete({
                message: 'Customer deleted',
                restoredMessage: 'Customer restored',
                restore: () => restoreCustomers([id]).then(refresh),
            });
        },
        onError: (error) => {
            toast.error(error.message || 'Couldn’t delete the customer');
        },
    });

    return mutation;
};
