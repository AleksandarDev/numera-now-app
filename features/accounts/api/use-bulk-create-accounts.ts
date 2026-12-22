import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { InferRequestType, InferResponseType } from 'hono';
import { toast } from 'sonner';

import { client } from '@/lib/hono';

type ResponseType = InferResponseType<
    (typeof client.api.accounts)['bulk-create']['$post']
>;
type RequestType = InferRequestType<
    (typeof client.api.accounts)['bulk-create']['$post']
>['json'];

export const useBulkCreateAccounts = () => {
    const queryClient = useQueryClient();

    const mutation = useMutation<ResponseType, Error, RequestType>({
        mutationFn: async (json) => {
            const response = await client.api.accounts['bulk-create'].$post({
                json,
                query: {},
            });
            if (!response.ok) {
                throw new Error('Failed to create accounts.');
            }
            return await response.json();
        },
        onSuccess: () => {
            toast.success('Accounts created');
            queryClient.invalidateQueries({ queryKey: ['accounts'] });
            queryClient.invalidateQueries({ queryKey: ['summary'] });
            queryClient.invalidateQueries({ queryKey: ['onboarding'] });
        },
        onError: () => {
            toast.error('Failed to create accounts');
        },
    });

    return mutation;
};
