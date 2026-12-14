'use client';

import { useGetSettings } from '@/features/settings/api/use-get-settings';
import {
    type AdvanceStatusTransaction,
    useAdvanceStatus,
} from '@/features/transactions/api/use-advance-status';
import { useCanReconcile } from '@/features/transactions/api/use-can-reconcile';
import type { DocumentRequirementInput } from '@/lib/document-requirements';
import { getStatusBlockers, type StatusBlocker } from '@/lib/status-transition';
import {
    nextTransactionStatus,
    type TransactionStatus,
    toTransactionStatus,
} from '@/lib/transaction-status';

type Options = {
    transactionId?: string;
    status: string | null | undefined;
    /** The transaction as loaded, with the amount in units. */
    transaction?: AdvanceStatusTransaction | null;
    /** What the client knows about required documents. */
    documents?: DocumentRequirementInput;
    /** How many documents are attached; a change re-runs the server check. */
    documentCount?: number;
    /**
     * Ask the server what reconciling needs. Table rows turn this on only
     * while their menu is open, so a page doesn't send one request a row.
     */
    checkServer?: boolean;
};

export type StatusTransition = {
    current: TransactionStatus;
    next: TransactionStatus | null;
    /** Draft moves to Pending on save, by the auto-draft setting. */
    automatic: boolean;
    /** What the next status needs, met or not. */
    blockers: StatusBlocker[];
    unmet: StatusBlocker[];
    /** The server check for Reconciled is still loading. */
    checking: boolean;
    canAdvance: boolean;
    pending: boolean;
    /** Moves to the next status. Resolves false if it couldn't. */
    advance: () => Promise<boolean>;
};

/**
 * The next status for a transaction and what stands in the way, the same
 * for the status badge, the row menu and the sheet's stepper.
 */
export function useStatusTransition({
    transactionId,
    status,
    transaction,
    documents,
    documentCount,
    checkServer = true,
}: Options): StatusTransition {
    const settingsQuery = useGetSettings();
    const advanceMutation = useAdvanceStatus();

    const current = toTransactionStatus(status);
    const next = nextTransactionStatus(current);
    const needsServerCheck = next === 'reconciled' && checkServer;
    const reconciliationQuery = useCanReconcile(transactionId, {
        enabled: needsServerCheck,
        revision: documentCount,
    });

    const automatic =
        (settingsQuery.data?.autoDraftToPending ?? false) &&
        current === 'draft';
    const blockers = transaction
        ? getStatusBlockers({
              status: current,
              transaction,
              doubleEntryMode: settingsQuery.data?.doubleEntryMode ?? false,
              documents,
              reconciliation: needsServerCheck
                  ? reconciliationQuery.data
                  : null,
          })
        : [];
    const unmet = blockers.filter((blocker) => !blocker.met);
    const checking = needsServerCheck && reconciliationQuery.isLoading;
    const canAdvance =
        Boolean(transactionId && transaction && next) &&
        !automatic &&
        !checking &&
        unmet.length === 0;

    const advance = async () => {
        if (!canAdvance || !transactionId || !transaction) return false;
        try {
            await advanceMutation.mutateAsync({
                transactionId,
                currentStatus: current,
                transactionData: transaction,
            });
            return true;
        } catch {
            // useAdvanceStatus already shows the error.
            return false;
        }
    };

    return {
        current,
        next,
        automatic,
        blockers,
        unmet,
        checking,
        canAdvance,
        pending: advanceMutation.isPending,
        advance,
    };
}
