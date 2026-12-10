'use client';

import { AlertCircle, ArrowRight } from 'lucide-react';
import { toast } from 'sonner';
import { StatusBadge } from '@/components/status-badge';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
    Tooltip,
    TooltipContent,
    TooltipProvider,
    TooltipTrigger,
} from '@/components/ui/tooltip';
import { useGetSettings } from '@/features/settings/api/use-get-settings';
import {
    canAdvanceStatus,
    getNextStatus,
    useAdvanceStatus,
} from '@/features/transactions/api/use-advance-status';
import {
    TRANSACTION_STATUS_INFO,
    toTransactionStatus,
} from '@/lib/transaction-status';
import { cn } from '@/lib/utils';

type StatusColumnProps = {
    transactionId: string;
    status: string;
    readOnly?: boolean;
    transaction: {
        date?: Date | string | null;
        amount?: number | null;
        payeeCustomerId?: string | null;
        payee?: string | null;
        notes?: string | null;
        accountId?: string | null;
        creditAccountId?: string | null;
        debitAccountId?: string | null;
        splitGroupId?: string | null;
        splitType?: string | null;
    };
    // Document-related props for status progression validation
    hasAllRequiredDocuments?: boolean;
    requiredDocumentTypes?: number;
    attachedRequiredTypes?: number;
    minRequiredDocuments?: number;
};

export const StatusColumn = ({
    transactionId,
    status,
    readOnly = false,
    transaction,
    hasAllRequiredDocuments = true,
    requiredDocumentTypes = 0,
    attachedRequiredTypes = 0,
    minRequiredDocuments = 0,
}: StatusColumnProps) => {
    const advanceStatusMutation = useAdvanceStatus();
    const settingsQuery = useGetSettings();

    const currentStatus = toTransactionStatus(status);
    const nextStatus = getNextStatus(currentStatus);
    const canAdvance = canAdvanceStatus(currentStatus);

    if (readOnly) {
        return <StatusBadge status={currentStatus} />;
    }

    const autoDraftToPending = settingsQuery.data?.autoDraftToPending ?? false;
    const isAutoDraftToPendingBlocked =
        autoDraftToPending &&
        currentStatus === 'draft' &&
        nextStatus === 'pending';

    // Check if status progression is blocked by document requirements
    const isDocumentBlockedForReconciliation = (): {
        blocked: boolean;
        message: string;
    } => {
        // Only block when trying to progress to "reconciled"
        if (nextStatus !== 'reconciled') {
            return { blocked: false, message: '' };
        }

        // No required document types - not blocked
        if (requiredDocumentTypes === 0) {
            return { blocked: false, message: '' };
        }

        // Documents requirement already met
        if (hasAllRequiredDocuments) {
            return { blocked: false, message: '' };
        }

        // Documents are missing - determine the appropriate message
        if (minRequiredDocuments === 0) {
            const missing = requiredDocumentTypes - attachedRequiredTypes;
            return {
                blocked: true,
                message: `Missing ${missing} required document type${missing > 1 ? 's' : ''}. Attach all required documents before reconciling.`,
            };
        } else {
            const needed = Math.min(
                minRequiredDocuments,
                requiredDocumentTypes,
            );
            return {
                blocked: true,
                message: `Need at least ${needed} of ${requiredDocumentTypes} required document type${requiredDocumentTypes > 1 ? 's' : ''} attached (currently ${attachedRequiredTypes}).`,
            };
        }
    };

    const documentBlock = isDocumentBlockedForReconciliation();

    const handleAdvanceStatus = () => {
        if (!canAdvance || !nextStatus) return;

        // Check document requirements before allowing advancement
        if (documentBlock.blocked) {
            toast.error(documentBlock.message);
            return;
        }

        advanceStatusMutation.mutate({
            transactionId,
            currentStatus,
            transactionData: {
                date: transaction.date
                    ? new Date(transaction.date)
                    : new Date(),
                amount: transaction.amount ?? 0,
                payee: transaction.payee,
                payeeCustomerId: transaction.payeeCustomerId,
                notes: transaction.notes,
                accountId: transaction.accountId,
                creditAccountId: transaction.creditAccountId,
                debitAccountId: transaction.debitAccountId,
                splitGroupId: transaction.splitGroupId,
                splitType: transaction.splitType,
            },
        });
    };

    const isPending = advanceStatusMutation.isPending;

    // If cannot advance, just show the badge without dropdown
    if (!canAdvance || !nextStatus || isAutoDraftToPendingBlocked) {
        return (
            <TooltipProvider>
                <Tooltip>
                    <TooltipTrigger asChild>
                        <StatusBadge
                            status={currentStatus}
                            data-row-interactive="true"
                        />
                    </TooltipTrigger>
                    {isAutoDraftToPendingBlocked && (
                        <TooltipContent className="max-w-xs">
                            <p>
                                Automatic status is enabled for Draft → Pending.
                                Fill required fields and save to move to
                                Pending.
                            </p>
                        </TooltipContent>
                    )}
                </Tooltip>
            </TooltipProvider>
        );
    }

    // If can advance, show badge with dropdown
    // If blocked by documents, show warning indicator
    return (
        <TooltipProvider>
            <DropdownMenu>
                <Tooltip>
                    <TooltipTrigger asChild>
                        <DropdownMenuTrigger asChild>
                            <StatusBadge
                                status={currentStatus}
                                data-row-interactive="true"
                                className={cn(
                                    'cursor-pointer transition-opacity hover:opacity-80',
                                    documentBlock.blocked &&
                                        'border-warning/60',
                                )}
                                leading={
                                    documentBlock.blocked && (
                                        <>
                                            <AlertCircle
                                                className="mr-1 size-3 text-warning"
                                                aria-hidden="true"
                                            />
                                            <span className="sr-only">
                                                Documents required.{' '}
                                            </span>
                                        </>
                                    )
                                }
                            />
                        </DropdownMenuTrigger>
                    </TooltipTrigger>
                    {documentBlock.blocked && (
                        <TooltipContent className="max-w-xs">
                            <p className="text-warning">
                                {documentBlock.message}
                            </p>
                        </TooltipContent>
                    )}
                </Tooltip>
                <DropdownMenuContent align="start">
                    <DropdownMenuItem
                        disabled={isPending || documentBlock.blocked}
                        onClick={handleAdvanceStatus}
                        className={cn(
                            documentBlock.blocked && 'text-muted-foreground',
                        )}
                    >
                        <ArrowRight className="mr-2 size-4" />
                        {documentBlock.blocked ? (
                            <span className="flex items-center gap-1">
                                <AlertCircle className="size-3 text-warning" />
                                Documents required
                            </span>
                        ) : (
                            `Advance to ${TRANSACTION_STATUS_INFO[nextStatus].label}`
                        )}
                    </DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>
        </TooltipProvider>
    );
};
