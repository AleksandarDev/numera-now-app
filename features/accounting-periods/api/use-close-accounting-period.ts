import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { InferResponseType } from 'hono';
import { toast } from 'sonner';
import { client } from '@/lib/hono';

type ResponseType = InferResponseType<
    (typeof client.api)['accounting-periods'][':id']['close']['$patch']
>;

type SuccessResponse = Extract<ResponseType, { data: unknown }>;

export const useCloseAccountingPeriod = () => {
    const queryClient = useQueryClient();

    const mutation = useMutation<
        SuccessResponse,
        Error,
        { id: string; notes?: string }
    >({
        mutationFn: async ({ id, notes }) => {
            const response = await client.api['accounting-periods'][
                ':id'
            ].close.$patch({
                param: { id },
                json: { notes },
            });

            const result: ResponseType = await response.json();

            if (!response.ok || !('data' in result)) {
                throw new Error(
                    'error' in result
                        ? result.error
                        : 'Failed to close accounting period',
                );
            }

            return result;
        },
        onSuccess: () => {
            toast.success('Accounting period closed');
            queryClient.invalidateQueries({ queryKey: ['accounting-periods'] });
            queryClient.invalidateQueries({ queryKey: ['transactions'] });
        },
        onError: (error) => {
            toast.error(error.message || 'Failed to close accounting period');
        },
    });

    return mutation;
};
