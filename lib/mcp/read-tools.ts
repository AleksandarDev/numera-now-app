import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';

import {
    missingRequiredFields,
    optionalProfileFields,
} from '../customer-profile.ts';
import { createJsonToolResult, type NumeraMcpContext } from './context.ts';
import { mcpRouteId } from './finance-tool-types.ts';

const deletedModeSchema = z.enum(['include', 'only']).optional();
const limitSchema = z.number().int().min(1).max(100).optional();
const offsetSchema = z.number().int().min(0).optional();

const defaultLimit = 50;
const pageSchema = {
    limit: limitSchema.describe(
        'Page size, default 50. Follow nextOffset until null.',
    ),
    offset: offsetSchema,
};

type ServiceResult = unknown[] | Record<string, unknown> | null;
type ServiceFn<
    Input extends Record<string, unknown> = Record<string, unknown>,
> = (input: Input) => Promise<ServiceResult>;

export type McpReadServices = {
    getAccountLabel?: (userId: string) => Promise<string | undefined>;
    listTransactions: ServiceFn;
    getTransaction: ServiceFn;
    listCustomers: ServiceFn;
    getCustomer: ServiceFn;
    listCustomerIbans: ServiceFn;
    listAccounts: ServiceFn;
    getAccount: ServiceFn;
    listTags: ServiceFn;
    getTag: ServiceFn;
    listDocuments: ServiceFn;
    getDocument: ServiceFn;
    listAuditEvents: ServiceFn;
};

const date = z.union([z.iso.date(), z.iso.datetime({ offset: true })]);
const ids = z.array(mcpRouteId).min(1).max(100);
const details = { includeLifecycle: z.boolean().optional() };
const customerOptions = {
    ...details,
    includeAvatar: z
        .boolean()
        .optional()
        .describe('Include inline image data. Defaults to false.'),
    optionalFields: z
        .array(z.enum(optionalProfileFields))
        .max(optionalProfileFields.length)
        .optional()
        .describe(
            'Report missing optional fields separately from required profile fields.',
        ),
};
const transactionOutput = z.looseObject({
    id: z.string(),
    amount: z
        .number()
        .int()
        .describe('Integer milliunits. 1000 equals one currency unit.'),
});
const customerOutput = z.looseObject({
    id: z.string(),
    isComplete: z.boolean(),
    missingRequiredFields: z.array(z.string()),
    missingOptionalFields: z.array(z.string()),
});
const documentOutput = z.looseObject({
    id: z.string(),
    transactionId: z.string().nullable(),
    transactionIds: z
        .array(z.string())
        .describe('All direct links, including the primary ID.'),
    inheritedTransactionIds: z
        .array(z.string())
        .describe('Other members of the attached split groups.'),
    sha256: z
        .string()
        .nullable()
        .describe('Digest verified at registration. Null for older files.'),
    blobEtag: z.string().nullable(),
});
const record = z.looseObject({});
const listOutput = (row: z.ZodType) =>
    z.object({
        entity: z.string(),
        data: z.array(row),
        hasMore: z.boolean(),
        nextOffset: z
            .number()
            .int()
            .nullable()
            .describe('Null marks the end of the list.'),
    });
const itemOutput = (row: z.ZodType) =>
    z.object({ entity: z.string(), found: z.boolean(), data: row.nullable() });
type ReadOptions = {
    limit?: number;
    offset?: number;
    includeAvatar?: boolean;
    includeLifecycle?: boolean;
    optionalFields?: (typeof optionalProfileFields)[number][];
};

function present(entity: string, value: unknown, options: ReadOptions) {
    if (!value || typeof value !== 'object') return value;
    const result: Record<string, unknown> = { ...value };
    if (entity === 'document' || entity === 'documents') {
        delete result.storagePath;
        delete result.downloadUrl;
    }
    if (entity === 'customer' || entity === 'customers') {
        if (!options.includeAvatar) delete result.avatarImage;
        const gaps = missingRequiredFields(result);
        result.missingRequiredFields = gaps;
        result.isComplete = gaps.length === 0;
        result.missingOptionalFields = (options.optionalFields ?? []).filter(
            (key) => !result[key],
        );
    }
    if (!options.includeLifecycle) {
        for (const field of [
            'deletedBy',
            'deleteReason',
            'restoredAt',
            'restoredBy',
            'restoreReason',
        ])
            delete result[field];
    }
    return result;
}

const createListResult = (
    entity: string,
    options: ReadOptions,
    data: ServiceResult,
) => {
    const rows = Array.isArray(data) ? data : [];
    const limit = options.limit ?? defaultLimit;
    const hasMore = rows.length > limit;
    return createJsonToolResult({
        entity,
        data: rows.slice(0, limit).map((row) => present(entity, row, options)),
        hasMore,
        nextOffset: hasMore ? (options.offset ?? 0) + limit : null,
    });
};
const createItemResult = (
    entity: string,
    options: ReadOptions,
    data: ServiceResult,
) =>
    createJsonToolResult({
        entity,
        data: present(entity, data, options),
        found: Boolean(data),
    });

function validRange({ from, to }: { from?: string; to?: string }) {
    return (
        !from ||
        !to ||
        Date.parse(from) <=
            Date.parse(to.length === 10 ? `${to}T23:59:59.999Z` : to)
    );
}

export const registerReadMcpTools = (
    server: McpServer,
    context: NumeraMcpContext,
    services: McpReadServices,
) => {
    server.registerTool(
        'numera_list_transactions',
        {
            title: 'List Transactions',
            description:
                'Transaction dates use inclusive UTC days, defaulting to January 1 of the current year through now. Amounts are integer milliunits (1000 = one currency unit).',
            inputSchema: z
                .strictObject({
                    from: z.iso.date().optional(),
                    to: z.iso.date().optional(),
                    accountId: mcpRouteId.optional(),
                    payeeCustomerId: mcpRouteId.optional(),
                    deleted: deletedModeSchema,
                    ...pageSchema,
                    ...details,
                })
                .refine(validRange, 'Start must not exceed end.'),
            outputSchema: listOutput(transactionOutput),
            annotations: {
                readOnlyHint: true,
                destructiveHint: false,
            },
        },
        async (input) =>
            createListResult(
                'transactions',
                input,
                await services.listTransactions({
                    userId: context.userId,
                    ...input,
                    limit: input.limit ?? defaultLimit,
                    lookahead: true,
                }),
            ),
    );

    server.registerTool(
        'numera_get_transaction',
        {
            title: 'Get Transaction',
            description:
                'Look up a transaction by ID across all dates. Deleted records require opt-in. Amounts are integer milliunits.',
            inputSchema: z.strictObject({
                id: z.string().min(1),
                ...details,
                deleted: deletedModeSchema,
            }),
            outputSchema: itemOutput(transactionOutput),
            annotations: {
                readOnlyHint: true,
                destructiveHint: false,
            },
        },
        async (input) =>
            createItemResult(
                'transaction',
                input,
                await services.getTransaction({
                    userId: context.userId,
                    ...input,
                }),
            ),
    );

    server.registerTool(
        'numera_list_customers',
        {
            title: 'List Customers',
            description:
                'List customer profiles and report missing required fields. Use incompleteOnly to return just incomplete profiles. Website and friendlyName are optional.',
            inputSchema: z.strictObject({
                search: z.string().optional(),
                ...customerOptions,
                incompleteOnly: z.boolean().optional(),
                deleted: deletedModeSchema,
                ...pageSchema,
            }),
            outputSchema: listOutput(customerOutput),
            annotations: {
                readOnlyHint: true,
                destructiveHint: false,
            },
        },
        async (input) =>
            createListResult(
                'customers',
                input,
                await services.listCustomers({
                    userId: context.userId,
                    ...input,
                    limit: input.limit ?? defaultLimit,
                    lookahead: true,
                    includeAvatar: input.includeAvatar ?? false,
                }),
            ),
    );

    server.registerTool(
        'numera_get_customer',
        {
            title: 'Get Customer',
            description:
                'Get one customer by id when it belongs to the authenticated Numera user.',
            inputSchema: z.strictObject({
                id: z.string().min(1),
                ...customerOptions,
                deleted: deletedModeSchema,
            }),
            outputSchema: itemOutput(customerOutput),
            annotations: {
                readOnlyHint: true,
                destructiveHint: false,
            },
        },
        async (input) =>
            createItemResult(
                'customer',
                input,
                await services.getCustomer({
                    userId: context.userId,
                    ...input,
                }),
            ),
    );

    server.registerTool(
        'numera_list_customer_ibans',
        {
            title: 'List Customer IBANs',
            description:
                'List IBANs for a customer scoped to the authenticated Numera user.',
            inputSchema: z.strictObject({
                customerId: z.string().min(1),
                deleted: deletedModeSchema,
                customerDeleted: deletedModeSchema,
                ...pageSchema,
                ...details,
            }),
            outputSchema: listOutput(record),
            annotations: {
                readOnlyHint: true,
                destructiveHint: false,
            },
        },
        async (input) =>
            createListResult(
                'customer_ibans',
                input,
                await services.listCustomerIbans({
                    userId: context.userId,
                    ...input,
                    limit: input.limit ?? defaultLimit,
                    lookahead: true,
                }),
            ),
    );

    server.registerTool(
        'numera_list_accounts',
        {
            title: 'List Accounts',
            description:
                'List accounts scoped to the authenticated Numera user.',
            inputSchema: z.strictObject({
                search: z.string().optional(),
                accountId: mcpRouteId.optional(),
                showClosed: z.boolean().optional(),
                ...pageSchema,
                ...details,
            }),
            outputSchema: listOutput(record),
            annotations: {
                readOnlyHint: true,
                destructiveHint: false,
            },
        },
        async (input) =>
            createListResult(
                'accounts',
                input,
                await services.listAccounts({
                    userId: context.userId,
                    ...input,
                    limit: input.limit ?? defaultLimit,
                    lookahead: true,
                }),
            ),
    );

    server.registerTool(
        'numera_get_account',
        {
            title: 'Get Account',
            description:
                'Get one account by id when it belongs to the authenticated Numera user.',
            inputSchema: z.strictObject({
                id: z.string().min(1),
                ...details,
            }),
            outputSchema: itemOutput(record),
            annotations: {
                readOnlyHint: true,
                destructiveHint: false,
            },
        },
        async (input) =>
            createItemResult(
                'account',
                input,
                await services.getAccount({
                    userId: context.userId,
                    ...input,
                }),
            ),
    );

    server.registerTool(
        'numera_list_tags',
        {
            title: 'List Tags',
            description: 'List tags scoped to the authenticated Numera user.',
            inputSchema: z.strictObject(pageSchema),
            outputSchema: listOutput(record),
            annotations: {
                readOnlyHint: true,
                destructiveHint: false,
            },
        },
        async (input) =>
            createListResult(
                'tags',
                input,
                await services.listTags({
                    userId: context.userId,
                    ...input,
                    limit: input.limit ?? defaultLimit,
                    lookahead: true,
                }),
            ),
    );

    server.registerTool(
        'numera_get_tag',
        {
            title: 'Get Tag',
            description:
                'Get one tag by id when it belongs to the authenticated Numera user.',
            inputSchema: z.strictObject({
                id: z.string().min(1),
                ...details,
            }),
            outputSchema: itemOutput(record),
            annotations: {
                readOnlyHint: true,
                destructiveHint: false,
            },
        },
        async (input) =>
            createItemResult(
                'tag',
                input,
                await services.getTag({
                    userId: context.userId,
                    ...input,
                }),
            ),
    );

    server.registerTool(
        'numera_list_documents',
        {
            title: 'List Documents',
            description:
                'List document metadata by upload date (inclusive UTC days or exact instants), attachment, payee, file name, ID or digest. No date filter by default. Direct links only for matching unless includeSplitGroup is true.',
            inputSchema: z
                .strictObject({
                    documentTypeId: mcpRouteId.optional(),
                    transactionId: mcpRouteId.optional(),
                    transactionIds: ids.optional(),
                    documentIds: ids.optional(),
                    documentId: mcpRouteId.optional(),
                    payeeCustomerId: mcpRouteId.optional(),
                    includeSplitGroup: z.boolean().optional(),
                    fileName: z
                        .string()
                        .trim()
                        .min(1)
                        .max(255)
                        .optional()
                        .describe('Case-insensitive literal substring.'),
                    sha256: z
                        .string()
                        .regex(/^[0-9a-f]{64}$/i)
                        .optional(),
                    from: date.optional(),
                    to: date.optional(),
                    unattached: z.boolean().optional(),
                    deleted: deletedModeSchema,
                    ...pageSchema,
                    ...details,
                })
                .refine(validRange, 'Start must not exceed end.')
                .refine(
                    (x) =>
                        !(x.transactionId && x.transactionIds) &&
                        !(x.documentId && x.documentIds) &&
                        !(
                            x.unattached &&
                            (x.transactionIds ||
                                x.transactionId ||
                                x.payeeCustomerId)
                        ),
                    'Incompatible attachment filters.',
                ),
            outputSchema: listOutput(documentOutput),
            annotations: {
                readOnlyHint: true,
                destructiveHint: false,
            },
        },
        async (input) =>
            createListResult(
                'documents',
                input,
                await services.listDocuments({
                    userId: context.userId,
                    includeDownloadUrl: false,
                    ...input,
                    documentIds: input.documentId
                        ? [input.documentId]
                        : input.documentIds,
                    transactionIds: input.transactionId
                        ? [input.transactionId]
                        : input.transactionIds,
                    sha256: input.sha256?.toLowerCase(),
                    limit: input.limit ?? defaultLimit,
                    lookahead: true,
                }),
            ),
    );

    server.registerTool(
        'numera_get_document',
        {
            title: 'Get Document',
            description:
                'Get one document by id when it belongs to the authenticated Numera user.',
            inputSchema: z.strictObject({
                id: z.string().min(1),
                ...details,
                deleted: deletedModeSchema,
            }),
            outputSchema: itemOutput(documentOutput),
            annotations: {
                readOnlyHint: true,
                destructiveHint: false,
            },
        },
        async (input) =>
            createItemResult(
                'document',
                input,
                await services.getDocument({
                    userId: context.userId,
                    ...input,
                }),
            ),
    );

    server.registerTool(
        'numera_list_audit_events',
        {
            title: 'List Audit Events',
            description:
                'List your audit events by creation time. Date-only bounds include the entire UTC day. Timestamps specify exact instants.',
            inputSchema: z
                .strictObject({
                    resourceType: z.string().optional(),
                    resourceId: z.string().optional(),
                    actorUserId: z.string().optional(),
                    actorType: z
                        .enum(['user', 'system', 'integration'])
                        .optional(),
                    action: z.string().optional(),
                    from: date.optional(),
                    to: date.optional(),
                    source: z.string().optional(),
                    ...pageSchema,
                })
                .refine(validRange, 'Start must not exceed end.'),
            outputSchema: listOutput(record),
            annotations: {
                readOnlyHint: true,
                destructiveHint: false,
            },
        },
        async (input) =>
            createListResult(
                'audit_events',
                input,
                await services.listAuditEvents({
                    userId: context.userId,
                    ...input,
                    limit: input.limit ?? defaultLimit,
                    lookahead: true,
                }),
            ),
    );
};
