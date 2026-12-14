'use client';

import type { ColumnFiltersState, Updater } from '@tanstack/react-table';
import { Download, Trash2 } from 'lucide-react';
import { parseAsString, useQueryState } from 'nuqs';
import type { ReactNode } from 'react';
import { toast } from 'sonner';
import { DataTable } from '@/components/data-table';
import { Button } from '@/components/ui/button';
import { usePeriod } from '@/features/period/use-period';
import { useBulkDeleteTransactions } from '@/features/transactions/api/use-bulk-delete-transactions';
import { useGetTransactions } from '@/features/transactions/api/use-get-transactions';
import { downloadTransactionsExport } from '@/features/transactions/export-transactions';
import { useOpenTransaction } from '@/features/transactions/hooks/use-open-transaction';
import { useConfirm } from '@/hooks/use-confirm';
import { columns, type ResponseType } from './columns';
import { TransactionCard } from './transaction-card';
import { hasValidationIssues } from './validation';

type TransactionsDataTableProps = {
    toolbar?: ReactNode;
    chips?: ReactNode;
    columnFilters?: ColumnFiltersState;
    onColumnFiltersChange?: (updater: Updater<ColumnFiltersState>) => void;
};

export function TransactionsDataTable({
    toolbar,
    chips,
    columnFilters,
    onColumnFiltersChange,
}: TransactionsDataTableProps) {
    const transactionsQuery = useGetTransactions();
    const bulkDeleteMutation = useBulkDeleteTransactions();
    const { onOpen } = useOpenTransaction();
    const [ConfirmDeleteDialog, confirmDelete] = useConfirm(
        'Delete the selected transactions?',
        'They move to the trash. You can restore them from Settings, under Audit.',
    );
    // The hook types a split group's status as a plain string; the rows
    // carry the same data the columns expect.
    const transactions = (transactionsQuery.data ?? []) as ResponseType[];

    // The server-side filters: a change starts again from page 1.
    const [customerId] = useQueryState('customerId', parseAsString);
    const [accountId] = useQueryState('accountId', parseAsString);
    const period = usePeriod();
    const pageResetKey = [customerId, accountId, period.from, period.to].join(
        '|',
    );

    const getRowClassName = (transaction: ResponseType) => {
        const displayStatus =
            transaction.splitSummary?.status ?? transaction.status;
        // Drafts carry their Draft badge and aren't flagged until they leave
        // Draft, so a half-entered row doesn't look like an error.
        if (displayStatus === 'draft') {
            return '';
        }
        if (transaction.splitType === 'child') {
            return 'bg-muted/30 hover:bg-muted/60';
        }
        if (displayStatus === 'reconciled') {
            return '';
        }
        return hasValidationIssues(transaction)
            ? 'bg-destructive/5 hover:bg-destructive/10'
            : '';
    };

    return (
        <>
            <ConfirmDeleteDialog />
            <DataTable
                autoPageSize
                rowHeight={49}
                paginationKey="transactions"
                pageResetKey={pageResetKey}
                columns={columns}
                data={transactions}
                getRowId={(transaction) => transaction.id}
                isLoading={transactionsQuery.isLoading}
                busy={bulkDeleteMutation.isPending}
                onRowClick={(row) => onOpen(row.original.id)}
                getRowClassName={getRowClassName}
                renderCard={(row) => (
                    <TransactionCard transaction={row.original} />
                )}
                toolbar={toolbar}
                chips={chips}
                columnFilters={columnFilters}
                onColumnFiltersChange={onColumnFiltersChange}
                bulkActions={(selected, clearSelection) => (
                    <>
                        <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                                downloadTransactionsExport(selected, 'csv');
                                toast.success(
                                    `Exported ${selected.length} transactions`,
                                );
                            }}
                        >
                            <Download aria-hidden="true" className="size-4" />
                            Export
                        </Button>
                        <Button
                            variant="ghost"
                            size="sm"
                            className="text-destructive hover:text-destructive"
                            // Not returned: the button would show a spinner
                            // while the confirm dialog is open.
                            onClick={() => {
                                void confirmDelete().then((ok) => {
                                    if (!ok) return;
                                    bulkDeleteMutation.mutate(
                                        {
                                            ids: selected.map(
                                                (transaction) => transaction.id,
                                            ),
                                        },
                                        { onSuccess: clearSelection },
                                    );
                                });
                            }}
                        >
                            <Trash2 aria-hidden="true" className="size-4" />
                            Delete
                        </Button>
                    </>
                )}
            />
        </>
    );
}
