import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { InferResponseType } from 'hono';
import { toast } from 'sonner';
import { showUndoableDelete } from '@/hooks/use-undoable-delete';
import { throwIfNotOk } from '@/lib/api-response';
import { client } from '@/lib/hono';

type DocumentsResponseType = InferResponseType<
    (typeof client.api.documents.transaction)[':transactionId']['$get'],
    200
>['data'];

// Get documents for a transaction
export const useGetDocuments = (transactionId: string) => {
    const query = useQuery<DocumentsResponseType>({
        queryKey: ['documents', transactionId],
        enabled: Boolean(transactionId),
        queryFn: async () => {
            const response = await client.api.documents.transaction[
                ':transactionId'
            ].$get({
                param: { transactionId },
            });

            if (!response.ok) {
                throw new Error('Failed to fetch documents');
            }

            const { data } = await response.json();
            return data;
        },
    });

    return query;
};

// Get document types for user
export const useGetDocumentTypes = () => {
    const query = useQuery({
        queryKey: ['document-types'],
        queryFn: async () => {
            const response = await client.api['document-types'].$get();

            if (!response.ok) {
                throw new Error('Failed to fetch document types');
            }

            const { data } = await response.json();
            return data;
        },
    });

    return query;
};

// Generate upload SAS URL
export const useGenerateUploadUrl = () => {
    const mutation = useMutation({
        mutationFn: async ({
            transactionId,
            fileName,
        }: {
            transactionId: string;
            fileName: string;
        }) => {
            const response = await client.api.documents[
                'generate-upload-url'
            ].$post({
                json: { transactionId, fileName },
            });

            if (!response.ok) {
                throw new Error('Failed to generate upload URL');
            }

            const { data } = await response.json();
            return data;
        },
    });

    return mutation;
};

// Upload document to Azure Blob Storage directly
export const useUploadDocumentToBlob = () => {
    const mutation = useMutation({
        mutationFn: async ({
            sasUrl,
            file,
        }: {
            sasUrl: string;
            file: File;
        }) => {
            try {
                const response = await fetch(sasUrl, {
                    method: 'PUT',
                    headers: {
                        'x-ms-blob-type': 'BlockBlob',
                        'Content-Type': file.type || 'application/octet-stream',
                    },
                    body: file,
                });

                if (!response.ok) {
                    const errorText = await response.text();
                    console.error('Blob upload failed:', {
                        status: response.status,
                        statusText: response.statusText,
                        error: errorText,
                    });

                    if (response.status === 0 || response.status === 403) {
                        throw new Error(
                            'CORS error: Azure Storage CORS must be configured. Check Azure Portal > Storage Account > CORS settings.',
                        );
                    }

                    throw new Error(
                        `Failed to upload to Azure Storage (${response.status}): ${errorText}`,
                    );
                }

                return response;
            } catch (error) {
                // Handle network errors separately
                if (
                    error instanceof TypeError &&
                    error.message === 'Failed to fetch'
                ) {
                    throw new Error(
                        'Network error uploading to Azure Storage. This is likely a CORS issue. Ensure CORS is enabled in your Azure Storage account settings with allowed origins, methods (PUT), and headers (x-ms-blob-type, Content-Type).',
                    );
                }
                throw error;
            }
        },
    });

    return mutation;
};

// Save document metadata
export const useSaveDocument = () => {
    const mutation = useMutation({
        mutationFn: async ({
            transactionId,
            documentTypeId,
            fileName,
            fileSize,
            mimeType,
            storagePath,
        }: {
            transactionId: string;
            documentTypeId: string;
            fileName: string;
            fileSize: number;
            mimeType: string;
            storagePath: string;
        }) => {
            const response = await client.api.documents.$post({
                json: {
                    transactionId,
                    documentTypeId,
                    fileName,
                    fileSize,
                    mimeType,
                    storagePath,
                },
            });

            if (!response.ok) {
                throw new Error('Failed to save document');
            }

            const { data } = await response.json();
            return data;
        },
    });

    return mutation;
};

// Upload document (combined operation)
export const useUploadDocument = () => {
    const generateUploadUrl = useGenerateUploadUrl();
    const uploadToBlob = useUploadDocumentToBlob();
    const saveDocument = useSaveDocument();

    const mutation = useMutation({
        mutationFn: async ({
            transactionId,
            documentTypeId,
            file,
        }: {
            transactionId: string;
            documentTypeId: string;
            file: File;
        }) => {
            // Step 1: Get upload URL
            const { uploadUrl } = await generateUploadUrl.mutateAsync({
                transactionId,
                fileName: file.name,
            });

            // Extract storage path from SAS URL
            const url = new URL(uploadUrl);
            const storagePath = url.pathname.substring(
                url.pathname.indexOf('/documents/') + '/documents/'.length,
            );

            // Step 2: Upload file to blob storage
            await uploadToBlob.mutateAsync({
                sasUrl: uploadUrl,
                file,
            });

            // Step 3: Save document metadata
            const data = await saveDocument.mutateAsync({
                transactionId,
                documentTypeId,
                fileName: file.name,
                fileSize: file.size,
                mimeType: file.type,
                storagePath,
            });

            return data;
        },
    });

    return mutation;
};

// Get download URL
export const useGetDownloadUrl = (documentId: string) => {
    const mutation = useMutation({
        mutationFn: async () => {
            const response = await client.api.documents[':id'][
                'download-url'
            ].$get({
                param: { id: documentId },
            });

            if (!response.ok) {
                throw new Error('Failed to get download URL');
            }

            const { data } = await response.json();
            return data;
        },
    });

    return mutation;
};

// Delete document
export const useDeleteDocument = () => {
    const queryClient = useQueryClient();
    const mutation = useMutation({
        mutationFn: async (documentId: string) => {
            const response = await client.api.documents[':id'].$delete({
                param: { id: documentId },
            });

            await throwIfNotOk(response, 'Couldn’t delete the document');

            return await response.json();
        },
        onSuccess: (_data, documentId) => {
            // Refresh every view that lists documents or shows attachment
            // counts/validation, not just the one that triggered the delete.
            const refresh = () => {
                queryClient.invalidateQueries({ queryKey: ['all-documents'] });
                queryClient.invalidateQueries({ queryKey: ['documents'] });
                queryClient.invalidateQueries({
                    queryKey: ['unattached-documents'],
                });
                queryClient.invalidateQueries({ queryKey: ['transactions'] });
                queryClient.invalidateQueries({ queryKey: ['transaction'] });
                queryClient.invalidateQueries({ queryKey: ['can-reconcile'] });
            };
            refresh();
            showUndoableDelete({
                message: 'Document deleted',
                restoredMessage: 'Document restored',
                restore: async () => {
                    const response = await client.api.documents[
                        ':id'
                    ].restore.$post({ param: { id: documentId } });
                    await throwIfNotOk(
                        response,
                        'Couldn’t restore the document',
                    );
                    refresh();
                },
            });
        },
        onError: (error) => {
            toast.error(error.message || 'Couldn’t delete the document');
        },
    });

    return mutation;
};

// Create document type
export const useCreateDocumentType = () => {
    const mutation = useMutation({
        mutationFn: async ({
            name,
            description,
            isRequired,
        }: {
            name: string;
            description?: string;
            isRequired?: boolean;
        }) => {
            const response = await client.api['document-types'].$post({
                json: {
                    name,
                    description,
                    isRequired: isRequired || false,
                },
            });

            const message = 'Couldn’t create the document type';
            await throwIfNotOk(response, message);
            const body = await response.json();
            if (!('data' in body)) throw new Error(message);
            return body.data;
        },
    });

    return mutation;
};

// Update document type
export const useUpdateDocumentType = () => {
    const mutation = useMutation({
        mutationFn: async ({
            id,
            name,
            description,
            isRequired,
        }: {
            id: string;
            name?: string;
            description?: string;
            isRequired?: boolean;
        }) => {
            const response = await client.api['document-types'][':id'].$patch({
                param: { id },
                json: {
                    name,
                    description,
                    isRequired,
                },
            });

            const message = 'Couldn’t update the document type';
            await throwIfNotOk(response, message);
            const body = await response.json();
            if (!('data' in body)) throw new Error(message);
            return body.data;
        },
    });

    return mutation;
};

// Delete document type
export const useDeleteDocumentType = () => {
    const mutation = useMutation({
        mutationFn: async (id: string) => {
            const response = await client.api['document-types'][':id'].$delete({
                param: { id },
            });

            await throwIfNotOk(response, 'Couldn’t delete the document type');

            return await response.json();
        },
    });

    return mutation;
};

// Update document metadata (e.g., change document type)
export const useUpdateDocument = () => {
    const mutation = useMutation({
        mutationFn: async ({
            id,
            documentTypeId,
        }: {
            id: string;
            documentTypeId?: string;
        }) => {
            const response = await client.api.documents[':id'].$patch({
                param: { id },
                json: {
                    documentTypeId,
                },
            });

            if (!response.ok) {
                throw new Error('Failed to update document');
            }

            const { data } = await response.json();
            return data;
        },
    });

    return mutation;
};

// Upload document without specifying type (type can be assigned later)
export const useUploadDocumentWithoutType = () => {
    const generateUploadUrl = useGenerateUploadUrl();
    const uploadToBlob = useUploadDocumentToBlob();
    const saveDocument = useSaveDocument();

    const mutation = useMutation({
        mutationFn: async ({
            transactionId,
            documentTypeId,
            file,
        }: {
            transactionId: string;
            documentTypeId?: string;
            file: File;
        }) => {
            // Step 1: Get upload URL
            const { uploadUrl } = await generateUploadUrl.mutateAsync({
                transactionId,
                fileName: file.name,
            });

            // Extract storage path from SAS URL
            const url = new URL(uploadUrl);
            const storagePath = url.pathname.substring(
                url.pathname.indexOf('/documents/') + '/documents/'.length,
            );

            // Step 2: Upload file to blob storage
            await uploadToBlob.mutateAsync({
                sasUrl: uploadUrl,
                file,
            });

            // Step 3: Save document metadata
            const data = await saveDocument.mutateAsync({
                transactionId,
                documentTypeId: documentTypeId || '', // Will need to be assigned later if not provided
                fileName: file.name,
                fileSize: file.size,
                mimeType: file.type,
                storagePath,
            });

            return data;
        },
    });

    return mutation;
};
