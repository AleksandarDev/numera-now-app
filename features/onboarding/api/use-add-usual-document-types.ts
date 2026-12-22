import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';

import { countLabel } from '@/hooks/use-undoable-delete';
import { throwIfNotOk } from '@/lib/api-response';
import { client } from '@/lib/hono';
import { missingDocumentTypes } from '@/lib/onboarding';

/** Adds the usual document types that aren't there yet. */
export const useAddUsualDocumentTypes = () => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: async () => {
            const response = await client.api['document-types'].$get();
            if (!response.ok) throw new Error('Couldn’t load document types');
            const { data } = await response.json();
            const names = missingDocumentTypes(data.map(({ name }) => name));

            for (const name of names) {
                const created = await client.api['document-types'].$post({
                    json: { name, isRequired: false },
                });
                await throwIfNotOk(created, `Couldn’t add ${name}`);
            }
            return names.length;
        },
        onSuccess: (count) => {
            toast.success(
                count > 0
                    ? `${countLabel(count, 'document type')} added`
                    : 'You already have these document types',
            );
        },
        onError: (error) => {
            toast.error(error.message);
        },
        // Also after a failure: the ones before it were added.
        onSettled: () => {
            queryClient.invalidateQueries({ queryKey: ['document-types'] });
            queryClient.invalidateQueries({ queryKey: ['onboarding'] });
        },
    });
};
