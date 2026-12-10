import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
    createAccountPayload,
    createCustomerPayload,
    createTagPayload,
    updateAccountPayload,
    updateCustomerPayload,
    updateTagPayload,
} from '../finance-record-schemas.ts';
import { type McpFinanceCall, mcpRouteId } from './finance-tool-types.ts';

const name = z.string().trim().min(1);
const openingBalance = z
    .int32()
    .describe('Opening balance in thousandths of the account currency.');
const createAnnotations = { readOnlyHint: false, destructiveHint: false };
const updateAnnotations = { readOnlyHint: false, destructiveHint: true };

const requireChanges = (changes: object) => Object.keys(changes).length > 0;
const emptyChangesMessage = 'Supply at least one field to update.';

export function registerRecordMcpWriteTools(
    server: McpServer,
    call: McpFinanceCall,
) {
    server.registerTool(
        'numera_create_account',
        {
            title: 'Create Account',
            description:
                'Create an account in the authenticated Numera user’s chart of accounts.',
            inputSchema: createAccountPayload
                .extend({ name, openingBalance: openingBalance.optional() })
                .strict(),
            annotations: createAnnotations,
        },
        async (body) => call({ method: 'POST', path: '/accounts', body }),
    );

    server.registerTool(
        'numera_update_account',
        {
            title: 'Update Account',
            description:
                'Change selected fields of an existing account. Omitted fields keep their current values.',
            inputSchema: z.strictObject({
                id: mcpRouteId,
                changes: updateAccountPayload
                    .extend({
                        name: name.optional(),
                        openingBalance: openingBalance.optional(),
                    })
                    .strict()
                    .refine(requireChanges, emptyChangesMessage),
            }),
            annotations: updateAnnotations,
        },
        async ({ id, changes }) =>
            call({
                method: 'PATCH',
                path: `/accounts/${encodeURIComponent(id)}`,
                body: changes,
            }),
    );

    server.registerTool(
        'numera_create_customer',
        {
            title: 'Create Customer',
            description:
                'Create a customer with optional contact details, tax information, and website.',
            inputSchema: createCustomerPayload.extend({ name }).strict(),
            annotations: updateAnnotations,
        },
        async (body) => call({ method: 'POST', path: '/customers', body }),
    );

    server.registerTool(
        'numera_update_customer',
        {
            title: 'Update Customer',
            description:
                'Change selected customer profile fields. Omitted fields keep their current values. Use null to clear a nullable field.',
            inputSchema: z.strictObject({
                id: mcpRouteId,
                changes: updateCustomerPayload
                    .extend({ name: name.optional() })
                    .strict()
                    .refine(requireChanges, emptyChangesMessage),
            }),
            annotations: updateAnnotations,
        },
        async ({ id, changes }) =>
            call({
                method: 'PATCH',
                path: `/customers/${encodeURIComponent(id)}`,
                body: changes,
            }),
    );

    server.registerTool(
        'numera_create_tag',
        {
            title: 'Create Tag',
            description:
                'Create a general or source tag for the authenticated Numera user.',
            inputSchema: createTagPayload.extend({ name }).strict(),
            annotations: createAnnotations,
        },
        async (body) => call({ method: 'POST', path: '/tags', body }),
    );

    server.registerTool(
        'numera_update_tag',
        {
            title: 'Update Tag',
            description:
                'Change a tag’s name, color, or type. Omitted fields keep their current values.',
            inputSchema: z.strictObject({
                id: mcpRouteId,
                changes: updateTagPayload
                    .extend({ name: name.optional() })
                    .strict()
                    .refine(requireChanges, emptyChangesMessage),
            }),
            annotations: updateAnnotations,
        },
        async ({ id, changes }) =>
            call({
                method: 'PATCH',
                path: `/tags/${encodeURIComponent(id)}`,
                body: changes,
            }),
    );
}
