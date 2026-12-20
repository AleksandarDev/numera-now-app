import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { InferResponseType } from 'hono';
import { toast } from 'sonner';

import { countLabel, showUndoableDelete } from '@/hooks/use-undoable-delete';
import { throwIfNotOk } from '@/lib/api-response';
import { client } from '@/lib/hono';

type ResponseType = InferResponseType<
    (typeof client.api.transactions)[':id']['$delete']
>;

/** Restores soft-deleted transactions, e.g. to undo a delete. */
export const restoreTransactions = async (ids: string[]) => {
    const response = await client.api.transactions['bulk-restore'].$post({
        json: { ids },
    });
    await throwIfNotOk(response, 'Couldn’t restore the transactions');
};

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
        onSuccess: (response) => {
            const refresh = () => {
                queryClient.invalidateQueries({
                    queryKey: ['transaction', { id }],
                });
                queryClient.invalidateQueries({ queryKey: ['transactions'] });
                queryClient.invalidateQueries({ queryKey: ['summary'] });
            };
            refresh();
            // A split part deletes its whole group, so restore every row.
            const ids =
                'data' in response && Array.isArray(response.data)
                    ? response.data.map((row) => row.id)
                    : id
                      ? [id]
                      : [];
            showUndoableDelete({
                message:
                    ids.length > 1
                        ? `${countLabel(ids.length, 'transaction')} deleted`
                        : 'Transaction deleted',
                restoredMessage:
                    ids.length > 1
                        ? `${countLabel(ids.length, 'transaction')} restored`
                        : 'Transaction restored',
                restore: () => restoreTransactions(ids).then(refresh),
            });
        },
        onError: (error) => {
            toast.error(error.message || 'Couldn’t delete the transaction');
        },
    });

    return mutation;
};
