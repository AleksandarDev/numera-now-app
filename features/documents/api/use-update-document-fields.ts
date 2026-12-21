import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { InferRequestType } from 'hono';
import { toast } from 'sonner';
import { client } from '@/lib/hono';

type Json = InferRequestType<
    (typeof client.api.documents)[':id']['$patch']
>['json'];

/** Saves a document's type or the fields typed into the inbox. */
export const useUpdateDocumentFields = () => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: async ({ id, json }: { id: string; json: Json }) => {
            const response = await client.api.documents[':id'].$patch({
                param: { id },
                json,
            });

            if (!response.ok) {
                throw new Error('The document couldn’t be saved.');
            }

            const { data } = await response.json();
            return data;
        },
        onSuccess: (_data, { id }) => {
            queryClient.invalidateQueries({ queryKey: ['all-documents'] });
            queryClient.invalidateQueries({
                queryKey: ['document-suggestions', id],
            });
        },
        onError: (error) => {
            toast.error(error.message);
        },
    });
};
