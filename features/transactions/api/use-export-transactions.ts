import { useMutation } from '@tanstack/react-query';
import { toast } from 'sonner';
import { downloadExportFile } from '@/features/transactions/export-transactions';
import type { TransactionExportFormat } from '@/lib/export-transactions';
import { client } from '@/lib/hono';
import type { TransactionListQuery } from './use-get-transaction-page';

/** Downloads every transaction that matches the filters, on all pages. */
export const useExportTransactions = () =>
    useMutation({
        mutationFn: async ({
            filters,
            format,
        }: {
            filters: TransactionListQuery;
            format: TransactionExportFormat;
        }) => {
            const response = await client.api.transactions.export.$get({
                query: { ...filters, format },
            });
            if (!response.ok) {
                throw new Error('Couldn’t export the transactions');
            }
            const { data } = await response.json();
            return data;
        },
        onSuccess: ({ count, content }, { format }) => {
            if (count === 0) {
                toast.error(
                    'No transactions to export with the current filters',
                );
                return;
            }
            downloadExportFile(content, format);
            toast.success(`Exported ${count} transactions`);
        },
        onError: () => toast.error('Couldn’t export the transactions'),
    });
