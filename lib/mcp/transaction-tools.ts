import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { readString } from 'react-papaparse';
import { z } from 'zod';

import { createJsonErrorToolResult } from './context.ts';
import { type McpFinanceCall, mcpRouteId } from './finance-tool-types.ts';

const date = z.union([z.iso.date(), z.iso.datetime({ offset: true })]);
const amount = z
    .int32()
    .describe('Amount in milliunits. 1000 equals one unit.');
const initialStatus = z.enum(['draft', 'pending']);
const status = z.enum(['draft', 'pending', 'completed', 'reconciled']);
const optionalId = mcpRouteId.nullable().optional();
const accountFields = {
    accountId: optionalId,
    creditAccountId: optionalId,
    debitAccountId: optionalId,
};
const note = z.string().max(4000);
const transactionFields = {
    date,
    amount,
    ...accountFields,
    payee: z.string().trim().min(1).max(500).nullable().optional(),
    payeeCustomerId: optionalId,
    notes: note.nullable().optional(),
};
const transactionSchema = z.object({
    ...transactionFields,
    status: initialStatus.optional(),
    tagIds: z.array(mcpRouteId).max(100).optional(),
});
const transactionPatchSchema = transactionSchema.partial().extend({
    status: status.optional(),
});
const importRowSchema = transactionSchema.omit({ tagIds: true });
const maxImportRows = 250;
const splitRows = z
    .array(z.object({ amount, ...accountFields, notes: note.optional() }))
    .min(2)
    .max(100);
const readOnly = { readOnlyHint: true, destructiveHint: false };
const write = { readOnlyHint: false, destructiveHint: false };
const edit = { readOnlyHint: false, destructiveHint: true };

const csvColumns = new Set([
    'date',
    'amount',
    'accountId',
    'creditAccountId',
    'debitAccountId',
    'payee',
    'payeeCustomerId',
    'notes',
    'status',
]);

function parseCsvAmount(value: string) {
    if (!/^[+-]?\d+(?:\.\d{1,3})?$/.test(value)) return null;
    const milliunits = Math.round(Number(value) * 1000);
    return amount.safeParse(milliunits).success ? milliunits : null;
}

async function readCsvRows(csv: string) {
    const { data, errors, meta } = await new Promise<{
        data: Record<string, string>[];
        errors: unknown[];
        meta: { fields?: string[] };
    }>((resolve) => {
        readString<Record<string, string>>(csv, {
            delimiter: ',',
            header: true,
            skipEmptyLines: 'greedy',
            transformHeader: (header) => header.trim(),
            complete: resolve,
        });
    });
    if (errors.length > 0) {
        return {
            error: 'CSV contains a malformed row or inconsistent columns.',
        };
    }
    const headers = meta.fields ?? [];
    if (
        !headers.includes('date') ||
        !headers.includes('amount') ||
        headers.some((column) => !csvColumns.has(column))
    ) {
        return {
            error: 'CSV requires date and amount headers and accepts accountId, creditAccountId, debitAccountId, payee, payeeCustomerId, notes, and status.',
        };
    }
    if (data.length === 0 || data.length > maxImportRows) {
        return { error: `CSV must contain 1 to ${maxImportRows} rows.` };
    }

    const rows: z.infer<typeof importRowSchema>[] = [];
    for (const [index, raw] of data.entries()) {
        const value = parseCsvAmount(raw.amount.trim());
        const row = importRowSchema.safeParse({
            date: raw.date.trim(),
            amount: value,
            accountId: raw.accountId?.trim() || undefined,
            creditAccountId: raw.creditAccountId?.trim() || undefined,
            debitAccountId: raw.debitAccountId?.trim() || undefined,
            payee: raw.payee?.trim() || undefined,
            payeeCustomerId: raw.payeeCustomerId?.trim() || undefined,
            notes: raw.notes?.trim() || undefined,
            status: raw.status?.trim() || undefined,
        });
        if (!row.success) {
            return {
                error: `Invalid data row ${index + 1}: ${row.error.issues.map((issue) => issue.path.join('.')).join(', ')}.`,
            };
        }
        rows.push(row.data);
    }
    return { rows };
}

export function registerTransactionMcpReadTools(
    server: McpServer,
    call: McpFinanceCall,
) {
    server.registerTool(
        'numera_get_split_group',
        {
            title: 'Get Transaction Split Group',
            description:
                'Read the parent and parts of a transaction split group.',
            inputSchema: z.strictObject({ splitGroupId: mcpRouteId }),
            outputSchema: z.object({
                status: z.number(),
                data: z.array(
                    z.looseObject({
                        id: z.string(),
                        amount,
                        splitGroupId: z.string(),
                    }),
                ),
            }),
            annotations: readOnly,
        },
        ({ splitGroupId }) =>
            call({
                method: 'GET',
                path: `/transactions/split-group/${encodeURIComponent(splitGroupId)}`,
            }),
    );
    server.registerTool(
        'numera_get_transaction_status_history',
        {
            title: 'Get Transaction Status History',
            description: 'Read the status changes for a transaction.',
            inputSchema: z.strictObject({ id: mcpRouteId }),
            outputSchema: z.object({
                status: z.number(),
                data: z.array(
                    z.looseObject({
                        transactionId: z.string(),
                        fromStatus: z.string().nullable(),
                        toStatus: z.string(),
                        changedAt: z.string(),
                    }),
                ),
            }),
            annotations: readOnly,
        },
        ({ id }) =>
            call({
                method: 'GET',
                path: `/transactions/${encodeURIComponent(id)}/status-history`,
            }),
    );
    server.registerTool(
        'numera_check_transaction_reconciliation',
        {
            title: 'Check Transaction Reconciliation',
            description:
                'Check the reconciliation conditions for a transaction.',
            inputSchema: z.strictObject({ id: mcpRouteId }),
            outputSchema: z.object({
                status: z.number(),
                data: z.looseObject({
                    isReconciled: z.boolean(),
                    conditions: z.array(
                        z.object({ name: z.string(), met: z.boolean() }),
                    ),
                }),
            }),
            annotations: readOnly,
        },
        ({ id }) =>
            call({
                method: 'GET',
                path: `/transactions/${encodeURIComponent(id)}/can-reconcile`,
            }),
    );
}

export function registerTransactionMcpWriteTools(
    server: McpServer,
    call: McpFinanceCall,
) {
    server.registerTool(
        'numera_create_transaction',
        {
            title: 'Create Transaction',
            description:
                'Create a draft or pending transaction. Amount is in milliunits.',
            inputSchema: transactionSchema,
            annotations: write,
        },
        (body) =>
            call({
                method: 'POST',
                path: '/transactions',
                body: { ...body, status: body.status ?? 'draft' },
            }),
    );
    server.registerTool(
        'numera_update_transaction',
        {
            title: 'Update Transaction',
            description:
                'Change supplied transaction fields. Omitted fields are preserved. Pass tagIds to replace existing tags or an empty array to clear them.',
            inputSchema: transactionPatchSchema.extend({ id: mcpRouteId }),
            annotations: edit,
        },
        ({ id, ...body }) =>
            call({
                method: 'PATCH',
                path: `/transactions/${encodeURIComponent(id)}`,
                body,
            }),
    );
    server.registerTool(
        'numera_import_transactions',
        {
            title: 'Import Transactions',
            description:
                'Import from CSV text or normalized rows. CSV uses comma separators, date and amount headers, and decimal currency amounts. Normalized rows use integer milliunits.',
            inputSchema: z.object({
                csv: z.string().max(500000).optional(),
                rows: z
                    .array(importRowSchema)
                    .min(1)
                    .max(maxImportRows)
                    .optional(),
                defaultAccountId: mcpRouteId.optional(),
                defaultCreditAccountId: mcpRouteId.optional(),
                defaultDebitAccountId: mcpRouteId.optional(),
            }),
            annotations: write,
        },
        async ({
            csv,
            rows,
            defaultAccountId,
            defaultCreditAccountId,
            defaultDebitAccountId,
        }) => {
            if ((csv === undefined) === (rows === undefined)) {
                return createJsonErrorToolResult({
                    error: 'Supply either csv or rows.',
                });
            }
            const input = csv === undefined ? { rows } : await readCsvRows(csv);
            if (!input.rows) {
                return createJsonErrorToolResult({
                    error: 'error' in input ? input.error : 'No import rows.',
                });
            }

            return call({
                method: 'POST',
                path: '/transactions/bulk-create',
                body: input.rows.map((row) => ({
                    ...row,
                    accountId: row.accountId ?? defaultAccountId,
                    creditAccountId:
                        row.creditAccountId ?? defaultCreditAccountId,
                    debitAccountId: row.debitAccountId ?? defaultDebitAccountId,
                    status: row.status ?? 'draft',
                })),
            });
        },
    );
    server.registerTool(
        'numera_create_split_transaction',
        {
            title: 'Create Split Transaction',
            description:
                'Create a transaction with two or more parts. Part amounts must add up to the parent amount.',
            inputSchema: z.object({
                parentTransaction: transactionSchema,
                splits: splitRows,
            }),
            annotations: write,
        },
        ({ parentTransaction, splits }) =>
            call({
                method: 'POST',
                path: '/transactions/create-split',
                body: {
                    parentTransaction: {
                        ...parentTransaction,
                        status: parentTransaction.status ?? 'draft',
                    },
                    splits,
                },
            }),
    );
    server.registerTool(
        'numera_split_transaction',
        {
            title: 'Split Transaction',
            description:
                'Split a draft or pending transaction into two or more parts.',
            inputSchema: z.object({ id: mcpRouteId, splits: splitRows }),
            annotations: edit,
        },
        ({ id, splits }) =>
            call({
                method: 'POST',
                path: `/transactions/${encodeURIComponent(id)}/split`,
                body: { splits },
            }),
    );
    server.registerTool(
        'numera_reconcile_transaction',
        {
            title: 'Reconcile Transaction',
            description:
                'Mark a completed transaction as reconciled after its reconciliation requirements are met.',
            inputSchema: z.object({ id: mcpRouteId }),
            annotations: edit,
        },
        ({ id }) =>
            call({
                method: 'PATCH',
                path: `/transactions/${encodeURIComponent(id)}`,
                body: { status: 'reconciled' },
            }),
    );
    for (const [action, title, description] of [
        [
            'unreconcile',
            'Unreconcile Transaction',
            'Move a reconciled transaction back to completed.',
        ],
        [
            'uncomplete',
            'Reopen Completed Transaction',
            'Move a completed transaction back to pending.',
        ],
    ] as const) {
        server.registerTool(
            `numera_${action}_transaction`,
            {
                title,
                description,
                inputSchema: z.object({
                    id: mcpRouteId,
                    reason: z.string().trim().min(1).max(500),
                }),
                annotations: edit,
            },
            ({ id, reason }) =>
                call({
                    method: 'POST',
                    path: `/transactions/${encodeURIComponent(id)}/${action}`,
                    body: { reason },
                }),
        );
    }
}
