import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { InferRequestType, InferResponseType } from 'hono';
import { toast } from 'sonner';

import { countLabel, showUndoableDelete } from '@/hooks/use-undoable-delete';
import { client } from '@/lib/hono';
import { restoreCustomers } from './use-delete-customer';

type ResponseType = InferResponseType<
    (typeof client.api.customers)['bulk-delete']['$post']
>;
type RequestType = InferRequestType<
    (typeof client.api.customers)['bulk-delete']['$post']
>['json'];

export const useBulkDeleteCustomers = () => {
    const queryClient = useQueryClient();

    const mutation = useMutation<ResponseType, Error, RequestType>({
        mutationFn: async (json) => {
            const response = await client.api.customers['bulk-delete'].$post({
                json,
            });

            if (!response.ok) {
                const errorData = (await response.json()) as ResponseType;
                const errorMessage =
                    'error' in errorData
                        ? errorData.error
                        : 'Couldn’t delete the customers';
                throw new Error(errorMessage);
            }

            return await response.json();
        },
        onSuccess: (data, request) => {
            const refresh = () => {
                queryClient.invalidateQueries({ queryKey: ['customers'] });
                queryClient.invalidateQueries({
                    queryKey: ['payee-candidates'],
                });
                queryClient.invalidateQueries({ queryKey: ['summary'] });
            };
            refresh();
            const ids =
                'data' in data ? data.data.map((row) => row.id) : request.ids;
            showUndoableDelete({
                message: `${countLabel(ids.length, 'customer')} deleted`,
                restoredMessage: `${countLabel(ids.length, 'customer')} restored`,
                restore: () => restoreCustomers(ids).then(refresh),
            });
        },
        onError: (error) => {
            toast.error(error.message || 'Couldn’t delete the customers');
        },
    });

    return mutation;
};
