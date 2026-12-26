'use client';

import { format } from 'date-fns';
import { Download, Receipt, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import {
    columns,
    type ResponseType,
} from '@/app/(dashboard)/transactions/columns';
import { hasValidationIssues } from '@/app/(dashboard)/transactions/validation';
import { Amount } from '@/components/amount';
import { DataTable } from '@/components/data-table';
import { EmptyState } from '@/components/empty-state';
import { StatusBadge } from '@/components/status-badge';
import { Button } from '@/components/ui/button';
import { usePeriod } from '@/features/period/use-period';
import { useBulkDeleteTransactions } from '@/features/transactions/api/use-bulk-delete-transactions';
import { downloadTransactionsExport } from '@/features/transactions/export-transactions';
import { useOpenTransaction } from '@/features/transactions/hooks/use-open-transaction';
import {
    useCustomerTransactionsQuery,
    useTransactionTable,
} from '@/features/transactions/hooks/use-transaction-table';
import { toDisplayDate } from '@/lib/transaction-date';
import { toTransactionStatus } from '@/lib/transaction-status';

// The same tints as the Transactions list.
const getRowClassName = (transaction: ResponseType) => {
    const displayStatus =
        transaction.splitSummary?.status ?? transaction.status;
    if (displayStatus === 'draft') return '';
    if (transaction.splitType === 'child') {
        return 'bg-muted/30 hover:bg-muted/60';
    }
    if (displayStatus === 'reconciled') return '';
    return hasValidationIssues(transaction)
        ? 'bg-destructive/5 hover:bg-destructive/10'
        : '';
};

/**
 * A transaction in the mobile list. Like the Transactions list's card, but led
 * by the date: every row is this customer.
 */
function CustomerTransactionCard({
    transaction,
}: {
    transaction: ResponseType;
}) {
    const summary = transaction.splitSummary;
    const status = toTransactionStatus(summary?.status ?? transaction.status);
    const amount = summary?.totalAmount ?? transaction.amount;
    const accounts =
        transaction.splitType === 'parent'
            ? `Split into ${transaction.splitMeta?.childCount ?? 'several'} entries`
            : [
                  transaction.creditAccount ?? transaction.account,
                  transaction.debitAccount,
              ]
                  .filter(Boolean)
                  .join(' → ');

    return (
        <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 space-y-0.5">
                <p className="font-medium">
                    {format(toDisplayDate(transaction.date), 'dd.MM.yyyy')}
                </p>
                <p className="truncate text-sm text-muted-foreground">
                    {accounts || 'No accounts'}
                    {transaction.notes && ` · ${transaction.notes}`}
                </p>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-1">
                <Amount
                    value={amount}
                    tone="negative"
                    className="font-medium"
                />
                <StatusBadge status={status} />
            </div>
        </div>
    );
}

/** The customer's transactions in the period, as in the Transactions list. */
export function CustomerTransactions({ customerId }: { customerId: string }) {
    const period = usePeriod();
    const tableProps = useTransactionTable({
        paginationKey: 'customerTransactions',
        ...useCustomerTransactionsQuery(customerId),
        emptyState: (
            <EmptyState
                icon={Receipt}
                title="No transactions in this period"
                description={
                    period.label
                        ? `Nothing with this customer in ${period.label}.`
                        : undefined
                }
            />
        ),
    });
    const bulkDeleteMutation = useBulkDeleteTransactions();
    const { onOpen } = useOpenTransaction();

    return (
        <DataTable
            {...tableProps}
            columns={columns}
            // Every row is this customer; the column can still be shown.
            initialColumnVisibility={{ payeeCustomerName: false }}
            busy={bulkDeleteMutation.isPending}
            onRowClick={(row) => onOpen(row.original.id)}
            getRowClassName={getRowClassName}
            renderCard={(row) => (
                <CustomerTransactionCard transaction={row.original} />
            )}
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
                        Delete
                    </Button>
                </>
            )}
        />
    );
}
