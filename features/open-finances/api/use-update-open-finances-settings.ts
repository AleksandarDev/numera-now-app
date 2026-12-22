import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { InferRequestType, InferResponseType } from 'hono';
import { toast } from 'sonner';

import { client } from '@/lib/hono';

type ResponseType = InferResponseType<
    (typeof client.api)['open-finances']['$patch']
>;
type RequestType = InferRequestType<
    (typeof client.api)['open-finances']['$patch']
>['json'];

export const useUpdateOpenFinancesSettings = () => {
    const queryClient = useQueryClient();

    const mutation = useMutation<ResponseType, Error, RequestType>({
        mutationFn: async (json) => {
            const response = await client.api['open-finances'].$patch({ json });
            if (!response.ok) {
                throw new Error('Failed to update open finances settings.');
            }
            return await response.json();
        },
        // Returning the refetch keeps the mutation pending until the new
        // settings arrive, so switches that show `variables` don't flicker.
        onSuccess: () =>
            queryClient.invalidateQueries({
                queryKey: ['open-finances-settings'],
            }),
        onError: (_, changes) => {
            // Text fields show their own error and retry next to the draft.
            if ('pageTitle' in changes || 'pageDescription' in changes) return;
            toast.error('Failed to update open finances settings');
        },
    });

    return mutation;
};
