import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { InferRequestType, InferResponseType } from 'hono';
import { toast } from 'sonner';
import { client } from '@/lib/hono';

type ResponseType = InferResponseType<
    (typeof client.api)['accounting-periods']['create-closing-entries']['$post']
>;
type RequestType = InferRequestType<
    (typeof client.api)['accounting-periods']['create-closing-entries']['$post']
>['json'];

type SuccessResponse = Extract<ResponseType, { data: unknown }>;

export const useCreateClosingEntries = () => {
    const queryClient = useQueryClient();

    const mutation = useMutation<SuccessResponse, Error, RequestType>({
        mutationFn: async (json) => {
            const response = await client.api['accounting-periods'][
                'create-closing-entries'
            ].$post({
                json,
            });

            const result: ResponseType = await response.json();

            if (!response.ok || !('data' in result)) {
                throw new Error(
                    'error' in result
                        ? result.error
                        : 'Failed to create closing entries',
                );
            }

            return result;
        },
        onSuccess: () => {
            toast.success('Closing entries created');
            queryClient.invalidateQueries({ queryKey: ['transactions'] });
            queryClient.invalidateQueries({ queryKey: ['accounts'] });
        },
        onError: (error) => {
            toast.error(error.message || 'Failed to create closing entries');
        },
    });

    return mutation;
};
