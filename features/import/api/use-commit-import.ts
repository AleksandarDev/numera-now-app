import { useMutation, useQueryClient } from '@tanstack/react-query';

import { client } from '@/lib/hono';
import {
    type CommitContext,
    toCreatePayload,
    toUpdatePayload,
} from '@/lib/import/commit';
import type { ExistingTransaction } from '@/lib/import/match';
import type { ImportDecision, ImportRow } from '@/lib/import/types';
import type { ZipInvoiceEntry } from '@/lib/invoice-xml-parser';
import { uploadInvoiceAttachments } from './upload-invoice-attachments';

/** Rows per bulk-create call. Each call is all or nothing. */
const CREATE_CHUNK_SIZE = 200;

export type CommitItem = {
    row: ImportRow & { date: string; amount: number };
    decision: Exclude<ImportDecision, 'skip'>;
    customerId: string | null;
    /** For "update": the transaction to fill in. */
    target?: ExistingTransaction;
};

export type ImportOutcome = 'created' | 'updated' | 'failed';

export type CommitResult = {
    key: string;
    outcome: ImportOutcome;
    transactionId?: string;
    error?: string;
    documentsUploaded: number;
};

type CommitInput = {
    items: CommitItem[];
    context: CommitContext;
    invoiceEntries?: ZipInvoiceEntry[];
    onProgress?: (done: number, total: number) => void;
};

const errorFrom = async (response: Response, fallback: string) => {
    const body = (await response.json().catch(() => null)) as {
        error?: string;
    } | null;
    return body?.error || fallback;
};

/**
 * Writes the reviewed rows: new ones through bulk-create in chunks, updates
 * one PATCH each, then the e-invoices' files. A failure only fails its own
 * rows; everything else still goes through.
 */
export const useCommitImport = () => {
    const queryClient = useQueryClient();

    return useMutation<CommitResult[], Error, CommitInput>({
        mutationFn: async ({ items, context, invoiceEntries, onProgress }) => {
            const results: CommitResult[] = [];
            const total = items.length;
            const report = () => onProgress?.(results.length, total);

            const creates = items.filter((item) => item.decision === 'create');
            for (
                let start = 0;
                start < creates.length;
                start += CREATE_CHUNK_SIZE
            ) {
                const chunk = creates.slice(start, start + CREATE_CHUNK_SIZE);
                const response = await client.api.transactions[
                    'bulk-create'
                ].$post({
                    json: chunk.map((item) => ({
                        ...toCreatePayload(item.row, item.customerId, context),
                        date: new Date(`${item.row.date}T00:00:00.000Z`),
                    })),
                });
                if (response.ok) {
                    const { data } = await response.json();
                    chunk.forEach((item, index) => {
                        results.push({
                            key: item.row.key,
                            outcome: 'created',
                            transactionId: data[index]?.id,
                            documentsUploaded: 0,
                        });
                    });
                } else {
                    const error = await errorFrom(
                        response,
                        'These rows couldn’t be created.',
                    );
                    for (const item of chunk) {
                        results.push({
                            key: item.row.key,
                            outcome: 'failed',
                            error,
                            documentsUploaded: 0,
                        });
                    }
                }
                report();
            }

            const updates = items.filter(
                (item) => item.decision === 'update' && item.target,
            );
            for (const item of updates) {
                const target = item.target as ExistingTransaction;
                const patch = toUpdatePayload(
                    target,
                    item.row,
                    item.customerId,
                    context,
                );
                if (!patch) {
                    results.push({
                        key: item.row.key,
                        outcome: 'updated',
                        transactionId: target.id,
                        documentsUploaded: 0,
                    });
                } else {
                    const response = await client.api.transactions[
                        ':id'
                    ].$patch({ param: { id: target.id }, json: patch });
                    results.push(
                        response.ok
                            ? {
                                  key: item.row.key,
                                  outcome: 'updated',
                                  transactionId: target.id,
                                  documentsUploaded: 0,
                              }
                            : {
                                  key: item.row.key,
                                  outcome: 'failed',
                                  error: await errorFrom(
                                      response,
                                      'The transaction couldn’t be updated.',
                                  ),
                                  documentsUploaded: 0,
                              },
                    );
                }
                report();
            }

            // E-invoice files go onto whichever transaction the row became.
            if (invoiceEntries) {
                const byKey = new Map(
                    items.map((item) => [item.row.key, item]),
                );
                for (const result of results) {
                    const invoice = byKey.get(result.key)?.row.invoice;
                    const entry = invoice && invoiceEntries[invoice.entryIndex];
                    if (!entry || !result.transactionId) continue;
                    if (entry.attachments.length === 0) continue;
                    result.documentsUploaded = await uploadInvoiceAttachments(
                        entry,
                        result.transactionId,
                    );
                }
            }

            return results;
        },
        onSettled: () => {
            for (const key of [
                'transactions',
                'transaction',
                'summary',
                'documents',
                'import-check',
            ]) {
                queryClient.invalidateQueries({ queryKey: [key] });
            }
        },
    });
};
