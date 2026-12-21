import { useQuery } from '@tanstack/react-query';
import type { InferResponseType } from 'hono';
import { client } from '@/lib/hono';

export type DocumentSuggestion = InferResponseType<
    (typeof client.api.documents)[':id']['suggestions']['$get'],
    200
>['data'][number];

/** The transactions a document most likely belongs to, best first. */
export const useGetDocumentSuggestions = (
    documentId: string,
    { enabled = true }: { enabled?: boolean } = {},
) =>
    useQuery({
        queryKey: ['document-suggestions', documentId],
        enabled,
        queryFn: async () => {
            const response = await client.api.documents[':id'].suggestions.$get(
                { param: { id: documentId } },
            );

            if (!response.ok) {
                throw new Error('Failed to load suggestions.');
            }

            const { data } = await response.json();
            return data;
        },
    });
