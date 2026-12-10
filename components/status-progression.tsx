'use client';

import { Button } from '@signalco/ui-primitives/Button';
import { Card, CardContent } from '@signalco/ui-primitives/Card';
import { AlertCircle, ArrowRight, CheckCircle, Undo2 } from 'lucide-react';
import { Fragment, useState } from 'react';
import { StatusBadge } from '@/components/status-badge';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
    nextTransactionStatus,
    TRANSACTION_STATUS_INFO as STATUS_INFO,
    TRANSACTION_STATUSES as STATUS_ORDER,
    type StatusTone,
    type TransactionStatus,
    transactionStatusRank,
} from '@/lib/transaction-status';
import { cn } from '@/lib/utils';

/** Current step circle, in the status's tone. */
const currentStepTone: Record<StatusTone, string> = {
    neutral: 'border-border bg-muted text-muted-foreground',
    warning: 'border-warning/40 bg-warning-soft text-warning',
    info: 'border-info/40 bg-info-soft text-info',
    positive: 'border-positive/40 bg-positive-soft text-positive',
};

interface StatusProgressionProps {
    currentStatus: TransactionStatus;
    onAdvance: (nextStatus: TransactionStatus) => Promise<void>;
    onUnreconcile?: (reason: string) => Promise<void>;
    onUncomplete?: (reason: string) => Promise<void>;
    disabled?: boolean;
    autoDraftToPendingEnabled?: boolean;
    canReconcile?: boolean;
    reconciliationBlockers?: string[];
    // Document validation props
    hasAllRequiredDocuments?: boolean;
    requiredDocumentTypes?: number;
    attachedRequiredTypes?: number;
    minRequiredDocuments?: number;
}

export function StatusProgression({
    currentStatus,
    onAdvance,
    onUnreconcile,
    onUncomplete,
    disabled = false,
    autoDraftToPendingEnabled = false,
    canReconcile = true,
    reconciliationBlockers = [],
    hasAllRequiredDocuments = true,
    requiredDocumentTypes = 0,
    attachedRequiredTypes = 0,
    minRequiredDocuments = 0,
}: StatusProgressionProps) {
    const [isAdvancing, setIsAdvancing] = useState(false);
    const [isUnreconciling, setIsUnreconciling] = useState(false);
    const [isUncompleting, setIsUncompleting] = useState(false);
    const [showUnreconcileDialog, setShowUnreconcileDialog] = useState(false);
    const [showUncompleteDialog, setShowUncompleteDialog] = useState(false);
    const [unreconcileReason, setUnreconcileReason] = useState('');
    const [uncompleteReason, setUncompleteReason] = useState('');

    const currentIndex = transactionStatusRank(currentStatus);
    const nextStatus = nextTransactionStatus(currentStatus);

    // Check if document requirements block progression
    const getDocumentBlocker = (): string | null => {
        // Only check when advancing to reconciled
        if (nextStatus !== 'reconciled') {
            return null;
        }

        // No required document types
        if (requiredDocumentTypes === 0 || hasAllRequiredDocuments) {
            return null;
        }

        // Generate appropriate message
        if (minRequiredDocuments === 0) {
            const missing = requiredDocumentTypes - attachedRequiredTypes;
            return `Attach ${missing} more required document type${missing > 1 ? 's' : ''}`;
        } else {
            const needed = Math.min(
                minRequiredDocuments,
                requiredDocumentTypes,
            );
            const stillNeed = needed - attachedRequiredTypes;
            return `Attach ${stillNeed} more of the ${requiredDocumentTypes} required document types`;
        }
    };

    const documentBlocker = getDocumentBlocker();
    const isDocumentBlocked = documentBlocker !== null;

    const isAutoDraftToPendingBlocked =
        autoDraftToPendingEnabled &&
        currentStatus === 'draft' &&
        nextStatus === 'pending';

    const handleAdvance = async () => {
        if (
            !nextStatus ||
            isAdvancing ||
            disabled ||
            isDocumentBlocked ||
            isAutoDraftToPendingBlocked
        )
            return;

        // Check if trying to advance to reconciled but conditions aren't met
        if (nextStatus === 'reconciled' && !canReconcile) {
            return;
        }

        setIsAdvancing(true);
        try {
            await onAdvance(nextStatus);
        } finally {
            setIsAdvancing(false);
        }
    };

    const handleUnreconcile = async () => {
        if (!onUnreconcile || !unreconcileReason.trim()) return;

        setIsUnreconciling(true);
        try {
            await onUnreconcile(unreconcileReason.trim());
            setShowUnreconcileDialog(false);
            setUnreconcileReason('');
        } finally {
            setIsUnreconciling(false);
        }
    };

    const handleUncomplete = async () => {
        if (!onUncomplete || !uncompleteReason.trim()) return;

        setIsUncompleting(true);
        try {
            await onUncomplete(uncompleteReason.trim());
            setShowUncompleteDialog(false);
            setUncompleteReason('');
        } finally {
            setIsUncompleting(false);
        }
    };

    const isReconcileBlocked = nextStatus === 'reconciled' && !canReconcile;

    return (
        <>
            <Dialog
                open={showUnreconcileDialog}
                onOpenChange={setShowUnreconcileDialog}
            >
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Unreconcile Transaction</DialogTitle>
                        <DialogDescription>
                            This will change the transaction status from
                            Reconciled to Completed. Please provide a reason for
                            this action.
                        </DialogDescription>
                    </DialogHeader>
                    <div className="space-y-4 py-4">
                        <div className="space-y-2">
                            <Label htmlFor="reason">
                                Reason for unreconciling
                            </Label>
                            <Textarea
                                id="reason"
                                placeholder="Enter the reason for unreconciling this transaction..."
                                value={unreconcileReason}
                                onChange={(e) =>
                                    setUnreconcileReason(e.target.value)
                                }
                                className="min-h-[100px]"
                            />
                        </div>
                    </div>
                    <DialogFooter>
                        <Button
                            variant="outlined"
                            onClick={() => {
                                setShowUnreconcileDialog(false);
                                setUnreconcileReason('');
                            }}
                            disabled={isUnreconciling}
                        >
                            Cancel
                        </Button>
                        <Button
                            variant="solid"
                            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                            onClick={handleUnreconcile}
                            disabled={
                                isUnreconciling || !unreconcileReason.trim()
                            }
                        >
                            {isUnreconciling
                                ? 'Unreconciling...'
                                : 'Unreconcile'}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            <Dialog
                open={showUncompleteDialog}
                onOpenChange={setShowUncompleteDialog}
            >
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Uncomplete Transaction</DialogTitle>
                        <DialogDescription>
                            This will change the transaction status from
                            Completed to Pending. Please provide a reason for
                            this action.
                        </DialogDescription>
                    </DialogHeader>
                    <div className="space-y-4 py-4">
                        <div className="space-y-2">
                            <Label htmlFor="uncomplete-reason">
                                Reason for uncompleting
                            </Label>
                            <Textarea
                                id="uncomplete-reason"
                                placeholder="Enter the reason for uncompleting this transaction..."
                                value={uncompleteReason}
                                onChange={(e) =>
                                    setUncompleteReason(e.target.value)
                                }
                                className="min-h-[100px]"
                            />
                        </div>
                    </div>
                    <DialogFooter>
                        <Button
                            variant="outlined"
                            onClick={() => {
                                setShowUncompleteDialog(false);
                                setUncompleteReason('');
                            }}
                            disabled={isUncompleting}
                        >
                            Cancel
                        </Button>
                        <Button
                            variant="solid"
                            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                            onClick={handleUncomplete}
                            disabled={
                                isUncompleting || !uncompleteReason.trim()
                            }
                        >
                            {isUncompleting ? 'Uncompleting...' : 'Uncomplete'}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            <Card>
                <CardContent
                    className={cn(
                        'p-4',
                        currentStatus !== 'reconciled' && 'space-y-4 pb-3',
                    )}
                >
                    {/* Simplified view for reconciled transactions */}
                    {currentStatus === 'reconciled' ? (
                        <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                                <CheckCircle className="size-5 text-positive" />
                                <StatusBadge status="reconciled" />
                                <p className="text-sm text-muted-foreground">
                                    Transaction is locked
                                </p>
                            </div>
                            {onUnreconcile && (
                                <Button
                                    variant="outlined"
                                    size="sm"
                                    onClick={() =>
                                        setShowUnreconcileDialog(true)
                                    }
                                    disabled={disabled}
                                    className="gap-1"
                                >
                                    <Undo2 className="w-4 h-4" />
                                    Unreconcile
                                </Button>
                            )}
                        </div>
                    ) : (
                        <>
                            {/* Status Timeline */}
                            <div className="grid grid-cols-[repeat(7,1fr)]">
                                {STATUS_ORDER.map((status, index) => {
                                    const isCurrent = status === currentStatus;
                                    const isPast = index < currentIndex;

                                    return (
                                        <Fragment key={status}>
                                            <div className="flex items-center flex-1">
                                                <div className="flex flex-col items-center flex-1">
                                                    <div
                                                        className={cn(
                                                            'w-10 h-10 rounded-full border-2 flex items-center justify-center transition-all',
                                                            isCurrent &&
                                                                currentStepTone[
                                                                    STATUS_INFO[
                                                                        status
                                                                    ].tone
                                                                ],
                                                            isPast &&
                                                                'border-positive/40 bg-positive-soft',
                                                            !isCurrent &&
                                                                !isPast &&
                                                                'border-border bg-muted/50',
                                                        )}
                                                    >
                                                        {isPast ? (
                                                            <CheckCircle className="size-5 text-positive" />
                                                        ) : (
                                                            <span
                                                                className={cn(
                                                                    'text-sm font-semibold',
                                                                    isCurrent
                                                                        ? ''
                                                                        : 'text-muted-foreground',
                                                                )}
                                                            >
                                                                {index + 1}
                                                            </span>
                                                        )}
                                                    </div>
                                                    <div className="mt-2 text-center">
                                                        <div
                                                            className={cn(
                                                                'text-xs font-medium',
                                                                isCurrent
                                                                    ? 'text-foreground'
                                                                    : 'text-muted-foreground',
                                                            )}
                                                        >
                                                            {
                                                                STATUS_INFO[
                                                                    status
                                                                ].label
                                                            }
                                                        </div>
                                                    </div>
                                                </div>
                                            </div>
                                            {index <
                                                STATUS_ORDER.length - 1 && (
                                                <div
                                                    className={cn(
                                                        'flex-1 h-0.5 mx-2 mt-5',
                                                        index < currentIndex
                                                            ? 'bg-positive/40'
                                                            : 'bg-border',
                                                    )}
                                                />
                                            )}
                                        </Fragment>
                                    );
                                })}
                            </div>

                            {/* Current Status Info */}
                            <div>
                                <div className="flex items-center justify-between">
                                    <div className="flex items-center gap-1">
                                        <StatusBadge status={currentStatus} />
                                        <p className="text-sm text-muted-foreground">
                                            {
                                                STATUS_INFO[currentStatus]
                                                    .description
                                            }
                                        </p>
                                    </div>
                                    <div className="flex items-center gap-2">
                                        {/* Uncomplete button for completed status */}
                                        {currentStatus === 'completed' &&
                                            onUncomplete && (
                                                <Button
                                                    variant="outlined"
                                                    size="sm"
                                                    onClick={() =>
                                                        setShowUncompleteDialog(
                                                            true,
                                                        )
                                                    }
                                                    disabled={disabled}
                                                    className="gap-1"
                                                >
                                                    <Undo2 className="w-4 h-4" />
                                                    Uncomplete
                                                </Button>
                                            )}
                                        {nextStatus &&
                                            !isAutoDraftToPendingBlocked && (
                                                <Button
                                                    onClick={handleAdvance}
                                                    disabled={
                                                        disabled ||
                                                        isAdvancing ||
                                                        isReconcileBlocked ||
                                                        isDocumentBlocked
                                                    }
                                                    className="gap-2"
                                                >
                                                    {isAdvancing ? (
                                                        <>Processing...</>
                                                    ) : (
                                                        <>
                                                            {
                                                                STATUS_INFO[
                                                                    nextStatus
                                                                ].label
                                                            }
                                                            <ArrowRight className="size-4" />
                                                        </>
                                                    )}
                                                </Button>
                                            )}
                                    </div>
                                </div>
                                {isAutoDraftToPendingBlocked && (
                                    <p className="mt-2 text-xs text-muted-foreground">
                                        Automatic status is enabled: Draft →
                                        Pending. Save the transaction once
                                        required fields are filled.
                                    </p>
                                )}
                            </div>

                            {/* Document Blockers */}
                            {isDocumentBlocked && (
                                <div className="rounded-lg border border-warning/30 bg-warning-soft p-4">
                                    <div className="flex items-start gap-2">
                                        <AlertCircle className="mt-0.5 size-5 shrink-0 text-warning" />
                                        <div>
                                            <p className="mb-2 text-sm font-medium text-foreground">
                                                Cannot reconcile. Missing
                                                required documents:
                                            </p>
                                            <p className="text-sm text-foreground/80">
                                                {documentBlocker}
                                            </p>
                                            <p className="mt-2 text-xs text-muted-foreground">
                                                {minRequiredDocuments === 0
                                                    ? `${attachedRequiredTypes}/${requiredDocumentTypes} required document types attached`
                                                    : `${attachedRequiredTypes}/${Math.min(minRequiredDocuments, requiredDocumentTypes)} minimum required (of ${requiredDocumentTypes} types)`}
                                            </p>
                                        </div>
                                    </div>
                                </div>
                            )}

                            {/* Reconciliation Blockers */}
                            {isReconcileBlocked &&
                                reconciliationBlockers.length > 0 && (
                                    <div className="rounded-lg border border-warning/30 bg-warning-soft p-4">
                                        <div className="flex items-start gap-2">
                                            <AlertCircle className="mt-0.5 size-5 shrink-0 text-warning" />
                                            <div>
                                                <p className="mb-2 text-sm font-medium text-foreground">
                                                    Cannot reconcile yet. Please
                                                    complete:
                                                </p>
                                                <ul className="list-inside list-disc space-y-1 text-sm text-foreground/80">
                                                    {reconciliationBlockers.map(
                                                        (blocker) => (
                                                            <li key={blocker}>
                                                                {blocker}
                                                            </li>
                                                        ),
                                                    )}
                                                </ul>
                                            </div>
                                        </div>
                                    </div>
                                )}
                        </>
                    )}
                </CardContent>
            </Card>
        </>
    );
}
