import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';

import { countLabel } from '@/hooks/use-undoable-delete';
import type { TemplateAccount } from '@/lib/account-templates';
import { throwIfNotOk } from '@/lib/api-response';
import { client } from '@/lib/hono';

/** How long Undo stays on screen, as for deletes. */
const UNDO_DURATION = 8000;

/**
 * Creates a template's accounts. The server leaves out codes that are taken
 * by then, and Undo removes exactly the accounts this created.
 */
export const useCreateTemplateAccounts = () => {
    const queryClient = useQueryClient();

    const invalidate = () => {
        for (const queryKey of [['accounts'], ['summary'], ['onboarding']]) {
            queryClient.invalidateQueries({ queryKey });
        }
    };

    const undo = async (ids: string[]) => {
        try {
            const response = await client.api.accounts['bulk-delete'].$post({
                json: { ids },
            });
            await throwIfNotOk(response, 'Couldn’t remove the accounts');
            toast.success('Accounts removed');
        } catch (error) {
            toast.error(
                error instanceof Error
                    ? error.message
                    : 'Couldn’t remove the accounts',
            );
        } finally {
            invalidate();
        }
    };

    return useMutation({
        mutationFn: async (accounts: TemplateAccount[]) => {
            const response = await client.api.accounts['bulk-create'].$post({
                json: accounts,
                query: { onCodeConflict: 'skip' },
            });
            await throwIfNotOk(response, 'Couldn’t create the accounts');
            const body = await response.json();
            return 'data' in body ? body.data.map(({ id }) => id) : [];
        },
        onSuccess: (ids) => {
            toast.success(`${countLabel(ids.length, 'account')} created`, {
                duration: UNDO_DURATION,
                action: { label: 'Undo', onClick: () => void undo(ids) },
            });
        },
        onError: (error) => {
            toast.error(error.message);
        },
        onSettled: invalidate,
    });
};
