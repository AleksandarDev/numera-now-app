'use client';

import { TriangleAlert } from 'lucide-react';
import { parseAsString, useQueryStates } from 'nuqs';
import { Button } from '@/components/ui/button';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { useGetAttentionCounts } from '@/features/transactions/api/use-get-attention-counts';
import { useTransactionListFilters } from '@/features/transactions/hooks/use-transaction-list-filters';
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
 * Shows only rows that need attention, with how many there are in the
 * period, for the account and customer picked. A specific reason from a
 * dashboard link shows as a chip.
 */
export function NeedsAttentionToggle() {
    const { attention, setAttention } = useTransactionListFilters();
    const [{ accountId, customerId }] = useQueryStates({
        accountId: parseAsString,
        customerId: parseAsString,
    });
    const { data: counts } = useGetAttentionCounts({
        accountId: accountId ?? undefined,
        payeeCustomerId: customerId ?? undefined,
    });
    const total = counts?.total ?? 0;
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
            {counts && (
                <span className="tabular-nums text-muted-foreground">
                    ({total})
                </span>
            )}
        </Button>
    );
}
