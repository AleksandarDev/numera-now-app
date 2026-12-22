import {
    type ValidationIssue,
    validateTransaction,
} from '@/lib/transaction-validation';
import type { ResponseType } from './columns';

export type { ValidationIssue };
export { validateTransaction };

/**
 * Checks if a transaction has any validation issues.
 */
export function hasValidationIssues(transaction: ResponseType): boolean {
    return validateTransaction(transaction).length > 0;
}

/**
 * Gets a formatted message for all validation issues.
 */
export function getValidationMessage(transaction: ResponseType): string {
    const issues = validateTransaction(transaction);
    if (issues.length === 0) return '';

    return issues.map((issue) => issue.message).join('\n');
}
