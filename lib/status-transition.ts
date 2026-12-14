/**
 * Moving a transaction to its next status: the server's rule, and what
 * still stands in the way. The status badge, the row menu, the sheet's
 * stepper and the API all use these, so they agree.
 */

import {
    type DocumentRequirementInput,
    describeDocumentAction,
    describeDocumentProgress,
    getDocumentRequirement,
} from './document-requirements.ts';
import {
    isTransactionStatus,
    nextTransactionStatus,
    TRANSACTION_STATUS_INFO,
    type TransactionStatus,
} from './transaction-status.ts';

/** One thing a status change needs. `action` says what to do while unmet. */
export type StatusBlocker = {
    id: string;
    label: string;
    action: string;
    met: boolean;
};

/**
 * The server's rule for a status change: one step forward at a time.
 * Going back from Completed or Reconciled has its own endpoints.
 * Returns the error to show, or null when the change is allowed.
 */
export function getStatusChangeError(
    from: string | null | undefined,
    to: string,
): string | null {
    if (from === to) return null;
    if (
        isTransactionStatus(from) &&
        isTransactionStatus(to) &&
        nextTransactionStatus(from) === to
    ) {
        return null;
    }
    return 'Move the transaction one status at a time. To go back from Completed or Reconciled, uncomplete or unreconcile it.';
}

/** The server's reconciliation check, as `GET /:id/can-reconcile` returns it. */
export type ReconciliationCheck = {
    isReconciled: boolean;
    requiredDocuments?: {
        attachedTypes: number;
        neededTypes: number;
        requiredTypes: number;
        met: boolean;
    };
    conditions: { name: string; met: boolean }[];
};

const CONDITIONS: Record<string, { label: string; action: string }> = {
    hasReceipt: {
        label: 'A document is attached',
        action: 'Attach a document',
    },
};

function documentBlocker(input: DocumentRequirementInput): StatusBlocker[] {
    const requirement = getDocumentRequirement(input);
    if (!requirement.applies) return [];
    return [
        {
            id: 'documents',
            label: describeDocumentProgress(requirement),
            action:
                describeDocumentAction(requirement) ??
                'Attach the required documents',
            met: requirement.met,
        },
    ];
}

/** Everything reconciling needs, from the server's check. */
export function getReconcileBlockers(
    check: ReconciliationCheck,
): StatusBlocker[] {
    const documents = check.requiredDocuments
        ? documentBlocker({
              requiredTypes: check.requiredDocuments.requiredTypes,
              minRequired: check.requiredDocuments.neededTypes,
              attachedTypes: check.requiredDocuments.attachedTypes,
          })
        : [];
    const conditions = check.conditions.map((condition) => ({
        id: condition.name,
        label: CONDITIONS[condition.name]?.label ?? condition.name,
        action: CONDITIONS[condition.name]?.action ?? condition.name,
        met: condition.met,
    }));
    return [...documents, ...conditions];
}

export type StatusBlockersInput = {
    status: TransactionStatus;
    transaction: {
        payee?: string | null;
        payeeCustomerId?: string | null;
        creditAccountId?: string | null;
        debitAccountId?: string | null;
    };
    doubleEntryMode?: boolean;
    /** What the client knows about required documents. */
    documents?: DocumentRequirementInput;
    /** The server's reconciliation check; it wins over `documents`. */
    reconciliation?: ReconciliationCheck | null;
};

/**
 * What moving to the next status needs, met or not. Every status after
 * Draft needs a customer, and both accounts in double-entry mode.
 * Reconciled also needs the documents and conditions from settings.
 */
export function getStatusBlockers({
    status,
    transaction,
    doubleEntryMode = false,
    documents,
    reconciliation,
}: StatusBlockersInput): StatusBlocker[] {
    const next = nextTransactionStatus(status);
    if (!next) return [];

    const blockers: StatusBlocker[] = [
        {
            id: 'customer',
            label: 'Customer selected',
            action: 'Select a customer',
            met: Boolean(transaction.payee || transaction.payeeCustomerId),
        },
    ];
    if (doubleEntryMode) {
        blockers.push({
            id: 'accounts',
            label: 'Credit and debit accounts set',
            action: 'Set the credit and debit accounts',
            met: Boolean(
                transaction.creditAccountId && transaction.debitAccountId,
            ),
        });
    }

    if (next === 'reconciled') {
        if (reconciliation) {
            blockers.push(...getReconcileBlockers(reconciliation));
        } else if (documents) {
            blockers.push(...documentBlocker(documents));
        }
    }

    return blockers;
}

/** The server's error for a refused status change, naming what's missing. */
export function describeBlockedStatusChange(
    to: TransactionStatus,
    blockers: StatusBlocker[],
): string {
    const unmet = blockers.filter((blocker) => !blocker.met);
    const label = TRANSACTION_STATUS_INFO[to].label;
    if (unmet.length === 0) return `This transaction can’t move to ${label}.`;
    return `Before ${label}: ${unmet.map((blocker) => blocker.action).join('; ')}.`;
}
