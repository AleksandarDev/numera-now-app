import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
    type BookkeepingServices,
    customerBatch,
    digestBatch,
    documentBatch,
} from '../services/bookkeeping-contracts.ts';
import { createJsonToolResult, type NumeraMcpContext } from './context.ts';
import { canUseMcpScope } from './finance-tool-dispatcher.ts';
import { MCP_FILE_READ_SCOPE, MCP_MANAGE_SCOPE } from './oauth.ts';

const edit = { readOnlyHint: false, destructiveHint: true };
const outputSchema = z.object({
    preview: z.boolean().optional(),
    data: z.array(
        z.looseObject({
            id: z.string(),
            fields: z.array(z.string()).optional(),
            changes: z.record(z.string(), z.string()).optional(),
            missingRequiredFields: z.array(z.string()).optional(),
            conflicts: z.array(z.string()).optional(),
            reason: z.string().optional(),
            error: z.string().optional(),
            previousDocumentTypeId: z.string().optional(),
            documentTypeId: z.string().optional(),
            transactionIds: z.array(z.string()).optional(),
            sha256: z.string().optional(),
            blobEtag: z.string().optional(),
            status: z
                .string()
                .describe(
                    'preview, changed, unchanged, conflict, review, verified, invalid, not_found or error.',
                ),
        }),
    ),
});
export function registerBookkeepingTools(
    server: McpServer,
    ctx: NumeraMcpContext,
    services: BookkeepingServices,
) {
    if (canUseMcpScope(ctx, MCP_MANAGE_SCOPE)) {
        server.registerTool(
            'numera_bulk_update_customers',
            {
                title: 'Fill Missing Customer Fields',
                description:
                    'Preview or fill blank profile fields only, up to 50 customers. Existing conflicting values and multiple legal entities skip the entire row. Returns changed fields and remaining required gaps.',
                inputSchema: customerBatch,
                outputSchema,
                annotations: edit,
            },
            async (input) =>
                createJsonToolResult({
                    preview: input.preview,
                    data: await services.fillCustomers(ctx.userId, input),
                }),
        );
        server.registerTool(
            'numera_bulk_update_document_type',
            {
                title: 'Reclassify Documents',
                description:
                    'Preview or change the category of up to 50 documents. Checks previous category and direct links for each file. Does not change transactions.',
                inputSchema: documentBatch,
                outputSchema,
                annotations: edit,
            },
            async (input) =>
                createJsonToolResult({
                    preview: input.preview,
                    data: await services.reclassifyDocuments(ctx.userId, input),
                }),
        );
    }
    if (canUseMcpScope(ctx, MCP_FILE_READ_SCOPE)) {
        server.registerTool(
            'numera_verify_document_hashes',
            {
                title: 'Verify Document Hashes',
                description:
                    'Verify SHA-256 for up to 20 files, including legacy uploads. Returns the current blob ETag and digest, reusing verified hashes for unchanged versions.',
                inputSchema: digestBatch,
                outputSchema,
                annotations: { readOnlyHint: true, destructiveHint: false },
            },
            async (input) =>
                createJsonToolResult({
                    data: await services.verifyDocuments(ctx.userId, input),
                }),
        );
    }
}
