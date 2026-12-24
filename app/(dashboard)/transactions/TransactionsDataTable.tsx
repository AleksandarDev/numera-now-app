'use client';

import type { ColumnFiltersState, Updater } from '@tanstack/react-table';
import { Download, Trash2 } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { toast } from 'sonner';
import { DataTable } from '@/components/data-table';
import { Button } from '@/components/ui/button';
import { useBulkDeleteTransactions } from '@/features/transactions/api/use-bulk-delete-transactions';
import type { TransactionListQuery } from '@/features/transactions/api/use-get-transaction-page';
import { BulkEditActions } from '@/features/transactions/components/bulk-edit-actions';
import {
    type BulkEdit,
    BulkEditDialog,
} from '@/features/transactions/components/bulk-edit-dialog';
import { downloadTransactionsExport } from '@/features/transactions/export-transactions';
import { useOpenTransaction } from '@/features/transactions/hooks/use-open-transaction';
import { useTransactionTable } from '@/features/transactions/hooks/use-transaction-table';
import { columns, type ResponseType } from './columns';
import { TransactionCard } from './transaction-card';
import { hasValidationIssues } from './validation';

type TransactionsDataTableProps = {
    filters: TransactionListQuery;
    /** False until the period is known. */
    isReady: boolean;
    toolbar?: ReactNode;
    chips?: ReactNode;
    columnFilters?: ColumnFiltersState;
    onColumnFiltersChange?: (updater: Updater<ColumnFiltersState>) => void;
};

export function TransactionsDataTable({
    filters,
    isReady,
    toolbar,
    chips,
    columnFilters,
    onColumnFiltersChange,
}: TransactionsDataTableProps) {
    const tableProps = useTransactionTable({
        paginationKey: 'transactions',
        filters,
        isReady,
        autoPageSize: true,
    });
    const bulkDeleteMutation = useBulkDeleteTransactions();
    const { onOpen } = useOpenTransaction();
    const [bulkEdit, setBulkEdit] = useState<
        (BulkEdit & { clearSelection: () => void }) | null
    >(null);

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
            <DataTable
                {...tableProps}
                rowHeight={49}
                columns={columns}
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
                        <BulkEditActions
                            onSelect={(kind) =>
                                setBulkEdit({
                                    kind,
                                    transactions: selected,
                                    clearSelection,
                                })
                            }
                        />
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
                            {/* Icons only on phones, where the bar is full. */}
                            <span className="sr-only md:not-sr-only">
                                Export
                            </span>
                        </Button>
                        <Button
                            variant="ghost"
                            size="sm"
                            className="text-destructive hover:text-destructive"
                            // Deletes at once; the toast offers Undo.
                            onClick={() => {
                                bulkDeleteMutation.mutate(
                                    {
                                        ids: selected.map(
                                            (transaction) => transaction.id,
                                        ),
                                    },
                                    { onSuccess: clearSelection },
                                );
                            }}
                        >
                            <Trash2 aria-hidden="true" className="size-4" />
                            <span className="sr-only md:not-sr-only">
                                Delete
                            </span>
                        </Button>
                    </>
                )}
            />
            <BulkEditDialog
                edit={bulkEdit}
                onClose={() => setBulkEdit(null)}
                onDone={() => bulkEdit?.clearSelection()}
            />
        </>
    );
}
