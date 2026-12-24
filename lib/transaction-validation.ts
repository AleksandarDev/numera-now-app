/**
 * The warnings and errors a transaction row shows in the list: one set of
 * rules for the table, the sheet and the server's "needs attention" counts.
 * Pure, with relative `.ts` imports only, so `node --test` can load it.
 */

import type { AccountClass } from './accounting.ts';
import {
    describeDocumentAction,
    describeDocumentProgress,
    getDocumentRequirement,
} from './document-requirements.ts';
import {
    type DoubleEntryValidationIssue,
    validateAccountOperation,
} from './double-entry-validation.ts';

export type ValidationIssue = {
    type:
        | 'customer'
        | 'account'
        | 'account-closed'
        | 'documents'
        | 'documents-status-block'
        | 'double-entry';
    /**
     * Tells the two customer warnings apart: a payee with no customer linked
     * (`customer-unlinked`) and no payee or customer at all
     * (`customer-missing`).
     */
    code?: 'customer-unlinked' | 'customer-missing';
    message: string;
    severity: 'warning' | 'error';
    explanation?: string;
    doubleEntryIssue?: DoubleEntryValidationIssue;
};

/** The fields of a transaction row the rules read. */
export type ValidatableTransaction = {
    status?: string | null;
    payee?: string | null;
    payeeCustomerName?: string | null;
    account?: string | null;
    accountIsOpen?: boolean | null;
    creditAccount?: string | null;
    creditAccountId?: string | null;
    creditAccountIsOpen?: boolean | null;
    creditAccountType?: string | null;
    creditAccountClass?: AccountClass | null;
    debitAccount?: string | null;
    debitAccountId?: string | null;
    debitAccountIsOpen?: boolean | null;
    debitAccountType?: string | null;
    debitAccountClass?: AccountClass | null;
    requiredDocumentTypes?: number | null;
    minRequiredDocuments?: number | null;
    attachedRequiredTypes?: number | null;
    /** Set on the entries that closing a year writes. */
    closingPeriodId?: string | null;
};

/** A payee is set but no customer record is linked to it. */
export const isUnlinkedPayee = (
    transaction: Pick<ValidatableTransaction, 'payee' | 'payeeCustomerName'>,
) => !!transaction.payee && !transaction.payeeCustomerName;

/**
 * Validates a transaction and returns any validation issues found.
 * This centralized validation logic makes it easy to add, update, or adjust validation rules.
 */
export function validateTransaction(
    transaction: ValidatableTransaction,
): ValidationIssue[] {
    // Closing a year writes these entries itself: no customer, no document, and
    // income debited or expenses credited on purpose.
    if (transaction.closingPeriodId) return [];

    const issues: ValidationIssue[] = [];

    // Customer validation: Check if transaction has a customer reference but no linked customer
    const hasPayee = !!transaction.payee;
    const hasCustomer = !!transaction.payeeCustomerName;

    if (isUnlinkedPayee(transaction)) {
        issues.push({
            type: 'customer',
            code: 'customer-unlinked',
            message:
                'Customer not linked. This transaction has a payee but no associated customer record.',
            severity: 'warning',
        });
    } else if (!hasPayee && !hasCustomer) {
        issues.push({
            type: 'customer',
            code: 'customer-missing',
            message:
                'No customer information. This transaction has no payee or customer data.',
            severity: 'warning',
        });
    }

    // Account validation: Check if any accounts involved are closed/inactive
    if (transaction.account && transaction.accountIsOpen === false) {
        issues.push({
            type: 'account-closed',
            message: `Account "${transaction.account}" is closed/inactive.`,
            severity: 'warning',
        });
    }

    if (
        transaction.creditAccount &&
        transaction.creditAccountIsOpen === false
    ) {
        issues.push({
            type: 'account-closed',
            message: `Credit account "${transaction.creditAccount}" is closed/inactive.`,
            severity: 'warning',
        });
    }

    if (transaction.debitAccount && transaction.debitAccountIsOpen === false) {
        issues.push({
            type: 'account-closed',
            message: `Debit account "${transaction.debitAccount}" is closed/inactive.`,
            severity: 'warning',
        });
    }

    // Account type validation: Check if credit/debit accounts match their type requirements
    if (
        transaction.creditAccount &&
        transaction.creditAccountType === 'debit'
    ) {
        issues.push({
            type: 'account',
            message: `Credit account "${transaction.creditAccount}" is debit-only and should not be used as a credit account.`,
            severity: 'error',
        });
    }

    if (transaction.debitAccount && transaction.debitAccountType === 'credit') {
        issues.push({
            type: 'account',
            message: `Debit account "${transaction.debitAccount}" is credit-only and should not be used as a debit account.`,
            severity: 'error',
        });
    }

    // Document validation: Check if required documents are attached
    // Only warn if transaction is not in draft status and has required document types defined
    const documentRequirement = getDocumentRequirement({
        requiredTypes: transaction.requiredDocumentTypes ?? 0,
        minRequired: transaction.minRequiredDocuments,
        attachedTypes: transaction.attachedRequiredTypes ?? 0,
    });
    if (transaction.status !== 'draft' && !documentRequirement.met) {
        issues.push({
            type: 'documents',
            message: `${describeDocumentProgress(documentRequirement)}. ${describeDocumentAction(documentRequirement)} before reconciling.`,
            severity: 'warning',
        });
    }

    // Smart double-entry validation: Check if operations match account classes
    const isDraft = transaction.status === 'draft';
    // Adjustment entries aren't detected yet, so unusual operations are
    // always flagged and the explanation says why.
    const isClosingOrAdjustment = false;

    // Validate credit account operation
    if (transaction.creditAccount && transaction.creditAccountId) {
        const creditIssue = validateAccountOperation(
            transaction.creditAccountClass,
            'credit',
            transaction.creditAccountId,
            transaction.creditAccount,
            isDraft,
            isClosingOrAdjustment,
        );

        if (creditIssue) {
            issues.push({
                type: 'double-entry',
                message: creditIssue.message,
                severity: creditIssue.severity,
                explanation: creditIssue.explanation,
                doubleEntryIssue: creditIssue,
            });
        }
    }

    // Validate debit account operation
    if (transaction.debitAccount && transaction.debitAccountId) {
        const debitIssue = validateAccountOperation(
            transaction.debitAccountClass,
            'debit',
            transaction.debitAccountId,
            transaction.debitAccount,
            isDraft,
            isClosingOrAdjustment,
        );

        if (debitIssue) {
            issues.push({
                type: 'double-entry',
                message: debitIssue.message,
                severity: debitIssue.severity,
                explanation: debitIssue.explanation,
                doubleEntryIssue: debitIssue,
            });
        }
    }

    return issues;
}
