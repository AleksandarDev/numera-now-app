import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { InferResponseType } from 'hono';
import { toast } from 'sonner';
import { throwIfNotOk } from '@/lib/api-response';
import { client } from '@/lib/hono';

type ResponseType = InferResponseType<
    (typeof client.api)['accounting-periods'][':id']['$delete']
>;

export const useDeleteAccountingPeriod = () => {
    const queryClient = useQueryClient();

    const mutation = useMutation<ResponseType, Error, string>({
        mutationFn: async (id: string) => {
            const response = await client.api['accounting-periods'][
                ':id'
            ].$delete({
                param: { id },
            });
            await throwIfNotOk(response, 'Failed to delete accounting period');
            return await response.json();
        },
        onSuccess: () => {
            toast.success('Accounting period deleted');
            queryClient.invalidateQueries({ queryKey: ['accounting-periods'] });
        },
        onError: (error) => {
            toast.error(error.message || 'Failed to delete accounting period');
        },
    });

    return mutation;
};
