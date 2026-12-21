import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { client } from '@/lib/hono';

/**
 * Reads a document's fields with the Claude API. Each call is billed to
 * the workspace's Anthropic account.
 */
export const useExtractDocument = () => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: async (id: string) => {
            const response = await client.api.documents[':id'].extract.$post({
                param: { id },
            });

            if (!response.ok) {
                const body = (await response.json().catch(() => null)) as {
                    error?: string;
                } | null;
                throw new Error(
                    body?.error ?? 'The document couldn’t be read.',
                );
            }

            const { data } = await response.json();
            return data;
        },
        onSuccess: () => {
            toast.success('Document read');
        },
        onError: (error) => {
            toast.error(error.message);
        },
        onSettled: (_data, _error, id) => {
            queryClient.invalidateQueries({ queryKey: ['all-documents'] });
            queryClient.invalidateQueries({
                queryKey: ['document-suggestions', id],
            });
        },
    });
};
