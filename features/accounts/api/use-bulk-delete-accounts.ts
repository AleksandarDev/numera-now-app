import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { InferRequestType, InferResponseType } from 'hono';
import { toast } from 'sonner';

import { throwIfNotOk } from '@/lib/api-response';
import { client } from '@/lib/hono';

type ResponseType = InferResponseType<
    (typeof client.api.accounts)['bulk-delete']['$post']
>;
type RequestType = InferRequestType<
    (typeof client.api.accounts)['bulk-delete']['$post']
>['json'];

export const useBulkDeleteAccounts = () => {
    const queryClient = useQueryClient();

    const mutation = useMutation<ResponseType, Error, RequestType>({
        mutationFn: async (json) => {
            const response = await client.api.accounts['bulk-delete'].$post({
                json,
            });
            await throwIfNotOk(response, 'Failed to delete account(s).');
            return await response.json();
        },
        onSuccess: () => {
            toast.success('Account(s) deleted.');
            queryClient.invalidateQueries({ queryKey: ['accounts'] });
            queryClient.invalidateQueries({ queryKey: ['summary'] });
        },
        onError: (error) => {
            toast.error(error.message || 'Failed to delete account(s).');
        },
    });

    return mutation;
};
