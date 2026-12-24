import { useMutation } from '@tanstack/react-query';
import type { InferRequestType, InferResponseType } from 'hono';
import { toast } from 'sonner';
import { client } from '@/lib/hono';

type ResponseType = InferResponseType<
    (typeof client.api)['accounting-periods']['preview-closing']['$post']
>;
type RequestType = InferRequestType<
    (typeof client.api)['accounting-periods']['preview-closing']['$post']
>['json'];

type SuccessResponse = Extract<ResponseType, { data: unknown }>;

export const usePreviewClosing = () => {
    const mutation = useMutation<SuccessResponse, Error, RequestType>({
        mutationFn: async (json) => {
            const response = await client.api['accounting-periods'][
                'preview-closing'
            ].$post({
                json,
            });

            const result: ResponseType = await response.json();

            if (!response.ok || !('data' in result)) {
                throw new Error(
                    'error' in result
                        ? result.error
                        : 'Failed to generate closing preview',
                );
            }

            return result;
        },
        onError: (error) => {
            toast.error(error.message || 'Failed to generate closing preview');
        },
    });

    return mutation;
};
