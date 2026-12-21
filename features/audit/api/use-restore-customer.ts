import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';

import { restoreCustomers } from '@/features/customers/api/use-delete-customer';

export const useRestoreCustomer = () => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: (id: string) => restoreCustomers([id]),
        onSuccess: (_, id) => {
            toast.success('Customer restored');
            queryClient.invalidateQueries({ queryKey: ['customers'] });
            queryClient.invalidateQueries({ queryKey: ['customer', { id }] });
            queryClient.invalidateQueries({ queryKey: ['audit-events'] });
        },
        onError: (error) => {
            toast.error(error.message || 'Couldn’t restore the customer');
        },
    });
};
