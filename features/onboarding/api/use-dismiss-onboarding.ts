import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';

import { throwIfNotOk } from '@/lib/api-response';
import { client } from '@/lib/hono';
import { ONBOARDING_QUERY_KEY, type Onboarding } from './use-get-onboarding';

/** How long Undo stays on screen, as for deletes. */
const UNDO_DURATION = 8000;

/** Hides the setup checklist at once, and offers Undo. */
export const useDismissOnboarding = () => {
    const queryClient = useQueryClient();

    const setVisible = (isVisible: boolean) =>
        queryClient.setQueryData<Onboarding>(
            ONBOARDING_QUERY_KEY,
            (data) => data && { ...data, isVisible },
        );

    const mutation = useMutation({
        mutationFn: async (onboardingDismissed: boolean) => {
            const response = await client.api.settings.$patch({
                json: { onboardingDismissed },
            });
            await throwIfNotOk(
                response,
                onboardingDismissed
                    ? 'Couldn’t hide the checklist'
                    : 'Couldn’t bring the checklist back',
            );
        },
        onMutate: async (dismissed) => {
            await queryClient.cancelQueries({ queryKey: ONBOARDING_QUERY_KEY });
            setVisible(!dismissed);
        },
        onSuccess: (_, dismissed) => {
            if (!dismissed) return;
            toast.success('Setup checklist hidden', {
                duration: UNDO_DURATION,
                action: {
                    label: 'Undo',
                    onClick: () => mutation.mutate(false),
                },
            });
        },
        onError: (error, dismissed) => {
            setVisible(dismissed);
            toast.error(error.message);
        },
        onSettled: () => {
            queryClient.invalidateQueries({ queryKey: ONBOARDING_QUERY_KEY });
            queryClient.invalidateQueries({ queryKey: ['settings'] });
        },
    });

    return mutation;
};
