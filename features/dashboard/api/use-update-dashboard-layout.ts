import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { InferRequestType, InferResponseType } from 'hono';
import { toast } from 'sonner';

import { client } from '@/lib/hono';

type ResponseType = InferResponseType<typeof client.api.dashboard.$patch>;
type RequestType = InferRequestType<typeof client.api.dashboard.$patch>['json'];

export const DASHBOARD_LAYOUT_MUTATION_KEY = ['update-dashboard-layout'];

export const useUpdateDashboardLayout = () => {
    const queryClient = useQueryClient();

    const mutation = useMutation<ResponseType, Error, RequestType>({
        mutationKey: DASHBOARD_LAYOUT_MUTATION_KEY,
        mutationFn: async (json) => {
            const response = await client.api.dashboard.$patch({ json });
            if (!response.ok) {
                throw new Error('Failed to update dashboard layout.');
            }
            return await response.json();
        },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ['dashboard-layout'] });
        },
        onError: () => {
            toast.error('Couldn’t save the dashboard layout');
        },
    });

    return mutation;
};
