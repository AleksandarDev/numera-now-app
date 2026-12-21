'use client';

import { TriangleAlert } from 'lucide-react';
import { useMemo } from 'react';
import { Button } from '@/components/ui/button';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { useGetTransactions } from '@/features/transactions/api/use-get-transactions';
import { useTransactionListFilters } from '@/features/transactions/hooks/use-transaction-list-filters';
import { type AttentionRow, countAttention } from '@/lib/transaction-attention';
import {
    TRANSACTION_STATUS_INFO,
    TRANSACTION_STATUSES,
    toTransactionStatus,
} from '@/lib/transaction-status';
import { cn } from '@/lib/utils';

const ALL = 'all';

/** Picks the status the list shows; "All statuses" clears it. */
export function TransactionStatusFilter() {
    const { status, setStatus } = useTransactionListFilters();

    return (
        <Select
            value={status ?? ALL}
            onValueChange={(value) =>
                void setStatus(
                    value && value !== ALL ? toTransactionStatus(value) : null,
                )
            }
        >
            <SelectTrigger
                aria-label="Status"
                className="w-full hover:bg-muted md:w-[160px]"
            >
                <SelectValue />
            </SelectTrigger>
            <SelectContent>
                <SelectItem value={ALL}>All statuses</SelectItem>
                {TRANSACTION_STATUSES.map((value) => (
                    <SelectItem key={value} value={value}>
                        {TRANSACTION_STATUS_INFO[value].label}
                    </SelectItem>
                ))}
            </SelectContent>
        </Select>
    );
}

/**
 * Shows only rows that need attention, with how many there are among the
 * loaded rows. A specific reason from a dashboard link shows as a chip.
 */
export function NeedsAttentionToggle() {
    const { attention, setAttention } = useTransactionListFilters();
    const transactionsQuery = useGetTransactions();
    const total = useMemo(
        () =>
            countAttention((transactionsQuery.data ?? []) as AttentionRow[])
                .total,
        [transactionsQuery.data],
    );
    const isOn = attention !== null;

    return (
        <Button
            variant="outline"
            aria-pressed={isOn}
            onClick={() => void setAttention(isOn ? null : '1')}
            className={cn(
                'w-full justify-start md:w-auto',
                isOn && 'border-warning bg-warning-soft hover:bg-warning-soft',
            )}
        >
            <TriangleAlert
                aria-hidden="true"
                className={cn(
                    'size-4',
                    total > 0 ? 'text-warning' : 'text-muted-foreground',
                )}
            />
            Needs attention
            {transactionsQuery.data && (
                <span className="tabular-nums text-muted-foreground">
                    ({total})
                </span>
            )}
        </Button>
    );
}
