import { format } from 'date-fns';
import { Amount } from '@/components/amount';
import { StatusBadge } from '@/components/status-badge';
import { toDisplayDate } from '@/lib/transaction-date';
import { toTransactionStatus } from '@/lib/transaction-status';
import type { ResponseType } from './columns';

/** A transaction in the mobile list: who, when, which accounts, how much. */
export function TransactionCard({
    transaction,
}: {
    transaction: ResponseType;
}) {
    const isParent = transaction.splitType === 'parent';
    const summary = transaction.splitSummary;
    const status = toTransactionStatus(summary?.status ?? transaction.status);
    const amount = summary?.totalAmount ?? transaction.amount;
    const name = isParent
        ? summary?.customers[0]
        : transaction.payeeCustomerName || transaction.payee;
    const accounts = isParent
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
                <p className="truncate font-medium">
                    {name || (
                        <span className="text-muted-foreground">
                            No customer
                        </span>
                    )}
                </p>
                <p className="truncate text-sm text-muted-foreground">
                    {format(toDisplayDate(transaction.date), 'dd.MM.yyyy')}
                    {accounts && ` · ${accounts}`}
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
