import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { mcpDocumentUploadSchema } from '../services/mcp-document-upload.ts';
import { type McpFinanceCall, mcpRouteId } from './finance-tool-types.ts';

const documentIdInput = { documentId: mcpRouteId };
const documentLinkInput = z.object({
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
            inputSchema: z.object({}),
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
            inputSchema: z.object(documentIdInput),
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

export function registerDocumentMcpWriteTools(
    server: McpServer,
    call: McpFinanceCall,
) {
    server.registerTool(
        'numera_prepare_document_upload',
        {
            title: 'Prepare Document Upload',
            description:
                'Create a ten-minute Azure upload URL for a PDF, JPEG, PNG, GIF, WebP, Word, Excel, CSV or XML file up to 10 MiB. Optionally select a document type and an existing transaction. PUT the original file bytes directly to uploadUrl with the returned requiredHeaders, then call numera_complete_document_upload with uploadId. Treat both values as temporary credentials. A local file path stays on the client.',
            inputSchema: mcpDocumentUploadSchema,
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
            inputSchema: z.object({ uploadId: z.string().min(1).max(4096) }),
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
            inputSchema: z.object({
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
