import { useQuery } from '@tanstack/react-query';
import { client } from '@/lib/hono';

interface UseGetAllDocumentsParams {
    documentTypeId?: string;
    from?: string;
    to?: string;
    unattached?: boolean;
    /** Documents attached to this customer's transactions. */
    payeeCustomerId?: string;
}

const fetchDocuments = async (params?: UseGetAllDocumentsParams) => {
    const response = await client.api.documents.$get({
        query: {
            documentTypeId: params?.documentTypeId,
            from: params?.from,
            to: params?.to,
            unattached: params?.unattached ? 'true' : undefined,
            payeeCustomerId: params?.payeeCustomerId,
        },
    });

    if (!response.ok) {
        throw new Error('Failed to fetch documents.');
    }

    const { data } = await response.json();
    return data;
};

export type DocumentListItem = Awaited<
    ReturnType<typeof fetchDocuments>
>[number];

export const useGetAllDocuments = (
    params?: UseGetAllDocumentsParams,
    options?: {
        enabled?: boolean;
        /** Polls while it returns a number of ms, e.g. while AI reads a file. */
        refetchInterval?: (
            data: DocumentListItem[] | undefined,
        ) => number | false;
    },
) => {
    const refetchInterval = options?.refetchInterval;
    const query = useQuery({
        queryKey: ['all-documents', params],
        queryFn: () => fetchDocuments(params),
        enabled: options?.enabled,
        refetchInterval: refetchInterval
            ? (query) => refetchInterval(query.state.data)
            : undefined,
    });

    return query;
};
