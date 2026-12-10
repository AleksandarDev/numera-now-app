/**
 * The transaction status lifecycle: one place for labels, order and tone.
 * Pure module (no imports) so tests can load it directly.
 */

export const TRANSACTION_STATUSES = [
    'draft',
    'pending',
    'completed',
    'reconciled',
] as const;

export type TransactionStatus = (typeof TRANSACTION_STATUSES)[number];

/** Visual tone; maps to the status colour tokens. */
export type StatusTone = 'neutral' | 'warning' | 'info' | 'positive';

export const TRANSACTION_STATUS_INFO: Record<
    TransactionStatus,
    { label: string; description: string; tone: StatusTone }
> = {
    draft: {
        label: 'Draft',
        description: 'Transaction is being prepared',
        tone: 'neutral',
    },
    pending: {
        label: 'Pending',
        description: 'Transaction is pending confirmation',
        tone: 'warning',
    },
    completed: {
        label: 'Completed',
        description: 'Transaction has been completed',
        tone: 'info',
    },
    reconciled: {
        label: 'Reconciled',
        description: 'Transaction has been reconciled',
        tone: 'positive',
    },
};

export function isTransactionStatus(
    value: unknown,
): value is TransactionStatus {
    return (
        typeof value === 'string' &&
        (TRANSACTION_STATUSES as readonly string[]).includes(value)
    );
}

/** Narrow an API value to a status; unknown and empty values use `fallback`. */
export function toTransactionStatus(
    value: string | null | undefined,
    fallback: TransactionStatus = 'pending',
): TransactionStatus {
    return isTransactionStatus(value) ? value : fallback;
}

/** Position in the lifecycle, from 0 (draft) to 3 (reconciled). */
export function transactionStatusRank(status: TransactionStatus): number {
    return TRANSACTION_STATUSES.indexOf(status);
}

/** The status after `status`, or null once reconciled. */
export function nextTransactionStatus(
    status: TransactionStatus,
): TransactionStatus | null {
    return TRANSACTION_STATUSES[transactionStatusRank(status) + 1] ?? null;
}

/** The least advanced of several statuses, e.g. across split parts. */
export function lowestTransactionStatus(
    statuses: readonly TransactionStatus[],
    fallback: TransactionStatus = 'reconciled',
): TransactionStatus {
    return statuses.reduce<TransactionStatus>(
        (lowest, status) =>
            transactionStatusRank(status) < transactionStatusRank(lowest)
                ? status
                : lowest,
        fallback,
    );
}
