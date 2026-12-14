import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { InferResponseType } from 'hono';
import { toast } from 'sonner';

import { client } from '@/lib/hono';
import {
    nextTransactionStatus,
    TRANSACTION_STATUS_INFO,
    type TransactionStatus,
} from '@/lib/transaction-status';
import { convertAmountToMiliunits } from '@/lib/utils';

type ResponseType = InferResponseType<
    (typeof client.api.transactions)[':id']['$patch']
>;

/** Transaction data the PATCH request needs, with the amount in units. */
export type AdvanceStatusTransaction = {
    date?: Date | string | null;
    amount?: number | null;
    payee?: string | null;
    payeeCustomerId?: string | null;
    notes?: string | null;
    accountId?: string | null;
    creditAccountId?: string | null;
    debitAccountId?: string | null;
    splitGroupId?: string | null;
    splitType?: string | null;
};

/**
 * Hook to advance a transaction's status to the next state.
 * Handles fetching current transaction data and updating status.
 */
export const useAdvanceStatus = () => {
    const queryClient = useQueryClient();

    const mutation = useMutation<
        ResponseType,
        Error,
        {
            transactionId: string;
            currentStatus: TransactionStatus;
            transactionData: AdvanceStatusTransaction;
        }
    >({
        mutationFn: async ({
            transactionId,
            currentStatus,
            transactionData,
        }) => {
            const nextStatus = nextTransactionStatus(currentStatus);

            if (!nextStatus) {
                throw new Error('Transaction is already at final status');
            }

            // Validate split type
            const dataSplitType: 'parent' | 'child' | null =
                transactionData.splitType
                    ? transactionData.splitType === 'parent'
                        ? 'parent'
                        : 'child'
                    : null;

            const response = await client.api.transactions[':id'].$patch({
                json: {
                    // Missing values stay as they are on the server.
                    date: transactionData.date
                        ? new Date(transactionData.date)
                        : undefined,
                    amount:
                        typeof transactionData.amount === 'number'
                            ? convertAmountToMiliunits(transactionData.amount)
                            : undefined,
                    payee: transactionData.payee ?? undefined,
                    payeeCustomerId:
                        transactionData.payeeCustomerId ?? undefined,
                    notes: transactionData.notes ?? undefined,
                    accountId: transactionData.accountId ?? undefined,
                    creditAccountId:
                        transactionData.creditAccountId ?? undefined,
                    debitAccountId: transactionData.debitAccountId ?? undefined,
                    status: nextStatus,
                    splitGroupId: transactionData.splitGroupId ?? undefined,
                    splitType: dataSplitType ?? undefined,
                },
                param: { id: transactionId },
            });

            if (!response.ok) {
                const errorData = await response.json().catch(() => null);
                const errorMessage =
                    (errorData as { error?: string })?.error ||
                    'Failed to advance status.';
                throw new Error(errorMessage);
            }

            return await response.json();
        },
        onSuccess: (_, variables) => {
            const nextStatus = nextTransactionStatus(variables.currentStatus);
            if (nextStatus) {
                toast.success(
                    `Status advanced to ${TRANSACTION_STATUS_INFO[nextStatus].label}`,
                );
            }
            queryClient.invalidateQueries({
                queryKey: ['transaction', { id: variables.transactionId }],
            });
            queryClient.invalidateQueries({
                queryKey: [
                    'transaction-status-history',
                    { id: variables.transactionId },
                ],
            });
            queryClient.invalidateQueries({ queryKey: ['can-reconcile'] });
            queryClient.invalidateQueries({ queryKey: ['transactions'] });
            queryClient.invalidateQueries({ queryKey: ['summary'] });
        },
        onError: (error) => {
            toast.error(error.message || 'Failed to advance status.');
        },
    });

    return mutation;
};
