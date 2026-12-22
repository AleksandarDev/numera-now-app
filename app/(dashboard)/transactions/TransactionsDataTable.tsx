'use client';

import type { ColumnFiltersState, Updater } from '@tanstack/react-table';
import { Download, Trash2 } from 'lucide-react';
import { parseAsString, useQueryState } from 'nuqs';
import { type ReactNode, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { DataTable } from '@/components/data-table';
import { Button } from '@/components/ui/button';
import { usePeriod } from '@/features/period/use-period';
import { useBulkDeleteTransactions } from '@/features/transactions/api/use-bulk-delete-transactions';
import { useGetTransactions } from '@/features/transactions/api/use-get-transactions';
import { BulkEditActions } from '@/features/transactions/components/bulk-edit-actions';
import {
    type BulkEdit,
    BulkEditDialog,
} from '@/features/transactions/components/bulk-edit-dialog';
import { downloadTransactionsExport } from '@/features/transactions/export-transactions';
import { useOpenTransaction } from '@/features/transactions/hooks/use-open-transaction';
import { useTransactionListFilters } from '@/features/transactions/hooks/use-transaction-list-filters';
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
    const [bulkEdit, setBulkEdit] = useState<
        (BulkEdit & { clearSelection: () => void }) | null
    >(null);
    // Status and "needs attention" filter the loaded rows in place.
    const { status, attention, filterRows } = useTransactionListFilters();
    // The hook types a split group's status as a plain string; the rows
    // carry the same data the columns expect.
    const transactions = useMemo(
        () => filterRows((transactionsQuery.data ?? []) as ResponseType[]),
        [transactionsQuery.data, filterRows],
    );

    // A filter change starts again from page 1.
    const [customerId] = useQueryState('customerId', parseAsString);
    const [accountId] = useQueryState('accountId', parseAsString);
    const period = usePeriod();
    const pageResetKey = [
        customerId,
        accountId,
        period.from,
        period.to,
        status,
        attention,
    ].join('|');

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
