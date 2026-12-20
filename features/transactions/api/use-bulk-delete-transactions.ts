import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { InferRequestType, InferResponseType } from 'hono';
import { toast } from 'sonner';

import { countLabel, showUndoableDelete } from '@/hooks/use-undoable-delete';
import { client } from '@/lib/hono';
import { restoreTransactions } from './use-delete-transaction';

type ResponseType = InferResponseType<
    (typeof client.api.transactions)['bulk-delete']['$post']
>;
type RequestType = InferRequestType<
    (typeof client.api.transactions)['bulk-delete']['$post']
>['json'];

export const useBulkDeleteTransactions = () => {
    const queryClient = useQueryClient();

    const mutation = useMutation<ResponseType, Error, RequestType>({
        mutationFn: async (json) => {
            const response = await client.api.transactions['bulk-delete'].$post(
                {
                    json,
                },
            );
            if (!response.ok) {
                const errorData = await response.json();
                const errorMessage =
                    'error' in errorData
                        ? errorData.error
                        : 'Couldn’t delete the transactions';
                throw new Error(errorMessage);
            }
            return await response.json();
        },
        onSuccess: (response, request) => {
            const refresh = () => {
                queryClient.invalidateQueries({ queryKey: ['transactions'] });
                queryClient.invalidateQueries({ queryKey: ['summary'] });
            };
            refresh();
            const ids =
                'data' in response
                    ? response.data.map((row) => row.id)
                    : request.ids;
            showUndoableDelete({
                message: `${countLabel(ids.length, 'transaction')} deleted`,
                restoredMessage: `${countLabel(ids.length, 'transaction')} restored`,
                restore: () => restoreTransactions(ids).then(refresh),
            });
        },
        onError: (error) => {
            toast.error(error.message || 'Couldn’t delete the transactions');
        },
    });

    return mutation;
};
