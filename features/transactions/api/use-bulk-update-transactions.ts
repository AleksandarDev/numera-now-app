import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';

import { countLabel } from '@/hooks/use-undoable-delete';
import type {
    BulkEditResult,
    BulkTransactionChange,
} from '@/lib/bulk-transaction-edit';
import { client } from '@/lib/hono';

type BulkUpdate = { ids: string[]; change: BulkTransactionChange };

const readError = async (response: { json: () => Promise<unknown> }) => {
    const body = await response.json().catch(() => null);
    return body &&
        typeof body === 'object' &&
        'error' in body &&
        typeof body.error === 'string'
        ? body.error
        : null;
};

/**
 * What a change to these transactions would do: how many change, and why the
 * others don't. Always asked again, since the answer depends on their
 * current state.
 */
export const useBulkUpdatePreview = (
    ids: string[],
    change: BulkTransactionChange | null,
) =>
    useQuery({
        enabled: change !== null && ids.length > 0,
        queryKey: ['bulk-update-preview', { ids, change }],
        staleTime: 0,
        gcTime: 0,
        queryFn: async (): Promise<BulkEditResult> => {
            if (!change) throw new Error('Choose a change first.');
            const response = await client.api.transactions[
                'bulk-update'
            ].preview.$post({ json: { ids, change } });
            if (!response.ok) {
                throw new Error(
                    (await readError(response)) ??
                        'Couldn’t check these transactions.',
                );
            }
            const { data } = await response.json();
            return data;
        },
    });

/** Changes the status, tags or accounts of many transactions. */
export const useBulkUpdateTransactions = () => {
    const queryClient = useQueryClient();

    return useMutation<BulkEditResult, Error, BulkUpdate>({
        mutationFn: async (json) => {
            const response = await client.api.transactions['bulk-update'].$post(
                { json },
            );
            if (!response.ok) {
                throw new Error(
                    (await readError(response)) ??
                        'Couldn’t change the transactions',
                );
            }
            const { data } = await response.json();
            return data;
        },
        onSuccess: ({ updated, skipped }) => {
            const skippedCount = skipped.reduce(
                (total, { count }) => total + count,
                0,
            );
            toast.success(`${countLabel(updated, 'transaction')} changed`, {
                description:
                    skippedCount > 0 ? `${skippedCount} skipped` : undefined,
            });
        },
        onError: (error) => {
            toast.error(error.message);
        },
        // After an error too: the list is likely out of date then.
        onSettled: () => {
            for (const key of [
                'transactions',
                'transaction',
                'transaction-status-history',
                'can-reconcile',
                'split-group',
                'summary',
                'bulk-update-preview',
            ]) {
                queryClient.invalidateQueries({ queryKey: [key] });
            }
        },
    });
};
