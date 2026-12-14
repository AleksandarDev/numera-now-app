import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { mapBatch } from '../services/bookkeeping-contracts.ts';
import { mcpDocumentUploadSchema } from '../services/mcp-document-upload.ts';
import { createJsonToolResult } from './context.ts';
import { type McpFinanceCall, mcpRouteId } from './finance-tool-types.ts';

const typeOutput = z.looseObject({ id: z.string(), name: z.string() });
const documentIdInput = { documentId: mcpRouteId };
const documentLinkInput = z.strictObject({
    ...documentIdInput,
    transactionId: mcpRouteId,
});

export function registerDocumentMcpMetadataTools(
    server: McpServer,
    call: McpFinanceCall,
) {
    server.registerTool(
        'numera_list_document_types',
        {
            title: 'List Document Types',
            description: 'List the document categories available for uploads.',
            inputSchema: z.strictObject({}),
            outputSchema: z.object({
                status: z.number(),
                data: z.array(typeOutput),
            }),
            annotations: { readOnlyHint: true, destructiveHint: false },
        },
        () => call({ method: 'GET', path: '/documents/types' }),
    );
}

export function registerDocumentMcpReadTools(
    server: McpServer,
    call: McpFinanceCall,
) {
    server.registerTool(
        'numera_get_document_download_url',
        {
            title: 'Get Document Download URL',
            description:
                'Get a private, five-minute link to download one document that you uploaded. Treat the URL as a temporary credential and use it only to fetch the requested file.',
            inputSchema: z.strictObject(documentIdInput),
            outputSchema: z.object({
                status: z.number(),
                data: z.object({
                    downloadUrl: z.string(),
                    fileName: z.string(),
                    mimeType: z.string(),
                    expiresInSeconds: z.number().int(),
                }),
            }),
            annotations: {
                readOnlyHint: true,
                destructiveHint: false,
                openWorldHint: true,
            },
        },
        ({ documentId }) =>
            call({
                method: 'GET',
                path: `/documents/${documentId}/download-url`,
            }),
    );
}

const uploadId = z.string().min(1).max(4096);
const prepareItem = mcpDocumentUploadSchema.extend({
    idempotencyKey: mcpDocumentUploadSchema.shape.idempotencyKey.unwrap(),
});
const digestFields = {
    sha256: z
        .string()
        .nullable()
        .describe(
            'Server-verified SHA-256 at registration, or null for a legacy file.',
        ),
    blobEtag: z
        .string()
        .nullable()
        .describe('Azure version checked when reading the bytes.'),
};
const preparedUpload = z.union([
    z.object({
        uploadId: z.string(),
        uploadUrl: z.string(),
        expiresAt: z.string(),
        method: z.literal('PUT'),
        requiredHeaders: z.record(z.string(), z.string()),
    }),
    z.object({
        completed: z.literal(true),
        documentId: z.string(),
        ...digestFields,
    }),
]);
const completedUpload = z.looseObject({
    id: z.string(),
    documentTypeId: z.string(),
    transactionId: z.string().nullable(),
    ...digestFields,
});
const uploadResults = (result: z.ZodType) =>
    z.object({
        data: z.array(
            z.object({
                index: z.number().int(),
                status: z.number().int(),
                data: result.optional(),
                error: z.string().optional(),
            }),
        ),
    });
async function uploadBatch(
    call: McpFinanceCall,
    path: string,
    items: unknown[],
) {
    const data = await mapBatch(items, async (body, index) => {
        try {
            const result = await call({ method: 'POST', path, body });
            const receipt = result.structuredContent;
            if (receipt && typeof receipt.status === 'number') {
                return {
                    index,
                    status: receipt.status,
                    data: receipt.data,
                    error: receipt.error,
                };
            }
        } catch {
            // A network failure can leave an uncertain outcome. Preserve successful siblings.
        }
        return {
            index,
            status: 500,
            error: 'Retry this item with the same key or upload ID.',
        };
    });
    return createJsonToolResult({ data });
}

export function registerDocumentMcpWriteTools(
    server: McpServer,
    call: McpFinanceCall,
) {
    server.registerTool(
        'numera_create_document_type',
        {
            title: 'Create Document Type',
            description:
                'Create a document category such as Credit Note, or return an existing category of the same name. Does not change required-document settings.',
            inputSchema: z.strictObject({
                name: z.string().trim().min(1).max(128),
                description: z.string().trim().max(1000).optional(),
            }),
            outputSchema: z.object({
                status: z.number(),
                created: z.boolean(),
                data: typeOutput,
            }),
            annotations: { readOnlyHint: false, destructiveHint: false },
        },
        async (body) => call({ method: 'POST', path: '/document-types', body }),
    );
    server.registerTool(
        'numera_prepare_document_uploads',
        {
            title: 'Prepare Document Uploads',
            description:
                'Prepare 1–20 files with distinct retry keys. For each successful index PUT the original bytes with requiredHeaders unless completed is true. Keep URLs and tickets private. Complete each uploaded file with numera_complete_document_uploads.',
            inputSchema: z.strictObject({
                items: z
                    .array(prepareItem)
                    .min(1)
                    .max(20)
                    .refine(
                        (rows) =>
                            new Set(rows.map((r) => r.idempotencyKey)).size ===
                            rows.length,
                        'Retry keys must be distinct.',
                    ),
            }),
            outputSchema: uploadResults(preparedUpload),
            annotations: {
                readOnlyHint: false,
                destructiveHint: false,
                openWorldHint: true,
            },
        },
        async ({ items }) => uploadBatch(call, '/documents/mcp-uploads', items),
    );
    server.registerTool(
        'numera_complete_document_uploads',
        {
            title: 'Complete Document Uploads',
            description:
                'Verify 1–20 uploads. Each result includes its zero-based input index and status. Retry failed items with the original uploadId. Check sha256 and blobEtag on success.',
            inputSchema: z.strictObject({
                items: z
                    .array(z.strictObject({ uploadId }))
                    .min(1)
                    .max(20)
                    .refine(
                        (rows) =>
                            new Set(rows.map((r) => r.uploadId)).size ===
                            rows.length,
                        'Upload IDs must be distinct.',
                    ),
            }),
            outputSchema: uploadResults(completedUpload),
            annotations: {
                readOnlyHint: false,
                destructiveHint: false,
                idempotentHint: true,
            },
        },
        async ({ items }) =>
            uploadBatch(call, '/documents/mcp-uploads/complete', items),
    );
    server.registerTool(
        'numera_prepare_document_upload',
        {
            title: 'Prepare Document Upload',
            description:
                'Create a ten-minute Azure upload URL for a PDF, JPEG, PNG, GIF, WebP, Word, Excel, CSV or XML file up to 10 MiB. Optionally select a document type and an existing transaction. If completed is true, reuse documentId and skip transfer. Otherwise PUT the original file bytes directly to uploadUrl with the returned requiredHeaders, then call numera_complete_document_upload with uploadId. Treat both values as temporary credentials. A local file path stays on the client.',
            inputSchema: mcpDocumentUploadSchema,
            outputSchema: z.object({
                status: z.number(),
                data: preparedUpload,
            }),
            annotations: {
                readOnlyHint: false,
                destructiveHint: false,
                openWorldHint: true,
            },
        },
        (input) =>
            call({
                method: 'POST',
                path: '/documents/mcp-uploads',
                body: input,
            }),
    );

    server.registerTool(
        'numera_complete_document_upload',
        {
            title: 'Complete Document Upload',
            description:
                'Verify the uploaded file and save it as a Numera document. Pass the uploadId returned by numera_prepare_document_upload after the direct file transfer succeeds.',
            inputSchema: z.strictObject({ uploadId }),
            outputSchema: z.object({
                status: z.number(),
                data: completedUpload,
            }),
            annotations: {
                readOnlyHint: false,
                destructiveHint: false,
                idempotentHint: true,
            },
        },
        (input) =>
            call({
                method: 'POST',
                path: '/documents/mcp-uploads/complete',
                body: input,
            }),
    );

    server.registerTool(
        'numera_link_document',
        {
            title: 'Attach Document to Transaction',
            description:
                'Link an uploaded document to a transaction in your Numera account.',
            inputSchema: documentLinkInput,
            annotations: { readOnlyHint: false, destructiveHint: false },
        },
        ({ documentId, transactionId }) =>
            call({
                method: 'POST',
                path: `/documents/${documentId}/link`,
                body: { transactionId },
            }),
    );

    server.registerTool(
        'numera_unlink_document',
        {
            title: 'Detach Document from Transaction',
            description:
                'Remove the link between an uploaded document and one transaction while retaining the document and its other links.',
            inputSchema: documentLinkInput,
            annotations: { readOnlyHint: false, destructiveHint: true },
        },
        ({ documentId, transactionId }) =>
            call({
                method: 'POST',
                path: `/documents/${documentId}/unlink`,
                body: { transactionId },
            }),
    );

    server.registerTool(
        'numera_update_document_type',
        {
            title: 'Update Document Type',
            description: 'Change the category of one document you uploaded.',
            inputSchema: z.strictObject({
                ...documentIdInput,
                documentTypeId: mcpRouteId,
            }),
            annotations: { readOnlyHint: false, destructiveHint: true },
        },
        ({ documentId, documentTypeId }) =>
            call({
                method: 'PATCH',
                path: `/documents/${documentId}`,
                body: { documentTypeId },
            }),
    );
}
