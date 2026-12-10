import type { ReactNode } from 'react';
import { Badge, type BadgeProps } from '@/components/ui/badge';
import {
    TRANSACTION_STATUS_INFO,
    type TransactionStatus,
} from '@/lib/transaction-status';

type StatusBadgeProps = Omit<BadgeProps, 'variant' | 'children'> & {
    status: TransactionStatus;
    /** Shown before the label, e.g. a warning icon. */
    leading?: ReactNode;
};

/** A transaction status pill in the status's tone. */
export function StatusBadge({ status, leading, ...props }: StatusBadgeProps) {
    const info = TRANSACTION_STATUS_INFO[status];
    return (
        <Badge variant={info.tone} {...props}>
            {leading}
            {info.label}
        </Badge>
    );
}
