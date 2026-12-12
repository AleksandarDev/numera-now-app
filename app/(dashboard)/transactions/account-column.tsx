import { ChevronRight } from 'lucide-react';
import { AccountName } from '@/components/account-name';
import { Amount } from '@/components/amount';
import type { ValidationIssue } from './validation';
import { ValidationIndicator } from './validation-indicator';

// Helper function to generate unique keys for validation indicators
const generateValidationKey = (
    issue: ValidationIssue,
    operation: 'credit' | 'debit',
    suffix?: string,
): string => {
    const accountId = issue.doubleEntryIssue?.accountId ?? 'unknown';
    const suffixPart = suffix ? `-${suffix}` : '';
    return `${issue.type}-${accountId}-${operation}${suffixPart}`;
};

type AccountColumnProps = {
    account?: string | null;
    accountCode?: string | null;
    accountIsOpen?: boolean | null;
    creditAccount?: string | null;
    creditAccountCode?: string | null;
    creditAccountIsOpen?: boolean | null;
    creditAccountType?: string | null;
    amount: number;
    debitAccount?: string | null;
    debitAccountCode?: string | null;
    debitAccountIsOpen?: boolean | null;
    debitAccountType?: string | null;
    validationIssues?: ValidationIssue[];
};

export const AccountColumn = ({
    account,
    accountCode,
    accountIsOpen,
    creditAccount,
    creditAccountCode,
    creditAccountIsOpen,
    creditAccountType,
    amount,
    debitAccount,
    debitAccountCode,
    debitAccountIsOpen,
    debitAccountType,
    validationIssues = [],
}: AccountColumnProps) => {
    // Helper function to find validation issues for specific account
    const getCreditAccountIssues = () => {
        return validationIssues.filter(
            (issue) =>
                issue.doubleEntryIssue?.operation === 'credit' &&
                issue.type === 'double-entry',
        );
    };

    const getDebitAccountIssues = () => {
        return validationIssues.filter(
            (issue) =>
                issue.doubleEntryIssue?.operation === 'debit' &&
                issue.type === 'double-entry',
        );
    };

    // Legacy single-account transaction: keep the amount in the same grid
    // column as double-entry rows so amounts line up down the table.
    if (account)
        return (
            <div className="grid grid-cols-[1fr_12px_auto_12px_1fr] gap-2 items-center">
                <div className="flex items-center gap-2">
                    {accountIsOpen === false && (
                        <div className="flex items-center gap-2">
                            <ValidationIndicator
                                message={`Account "${account}" is closed/inactive`}
                                severity="warning"
                            />
                            <p className="text-sm text-secondary-foreground">
                                Account is not open
                            </p>
                        </div>
                    )}
                    <AccountName account={account} accountCode={accountCode} />
                </div>
                <span aria-hidden="true" />
                <Amount value={amount} tone="negative" pill />
            </div>
        );

    if (creditAccount && debitAccount) {
        const creditIssues = getCreditAccountIssues();
        const debitIssues = getDebitAccountIssues();

        return (
            <div className="grid grid-cols-[1fr_12px_auto_12px_1fr] gap-2 items-center">
                <div className="flex items-center gap-2">
                    {creditAccountIsOpen === false && (
                        <ValidationIndicator
                            message={`Credit account "${creditAccount}" is closed/inactive`}
                            severity="warning"
                        />
                    )}
                    {creditAccountType === 'debit' && (
                        <ValidationIndicator
                            message={`Credit account "${creditAccount}" is debit-only and should not be used as a credit account`}
                            severity="error"
                        />
                    )}
                    {creditIssues.map((issue) => (
                        <ValidationIndicator
                            key={generateValidationKey(issue, 'credit')}
                            message={issue.message}
                            severity={issue.severity}
                            explanation={issue.explanation}
                        />
                    ))}
                    <AccountName
                        account={creditAccount}
                        accountCode={creditAccountCode}
                    />
                </div>
                <ChevronRight className="size-4 min-w-4 text-muted-foreground" />
                <Amount value={amount} tone="negative" pill />
                <ChevronRight className="size-4 min-w-4 text-muted-foreground" />
                <div className="flex items-center gap-2">
                    {debitAccountIsOpen === false && (
                        <ValidationIndicator
                            message={`Debit account "${debitAccount}" is closed/inactive`}
                            severity="warning"
                        />
                    )}
                    {debitAccountType === 'credit' && (
                        <ValidationIndicator
                            message={`Debit account "${debitAccount}" is credit-only and should not be used as a debit account`}
                            severity="error"
                        />
                    )}
                    {debitIssues.map((issue) => (
                        <ValidationIndicator
                            key={generateValidationKey(issue, 'debit')}
                            message={issue.message}
                            severity={issue.severity}
                            explanation={issue.explanation}
                        />
                    ))}
                    <AccountName
                        account={debitAccount}
                        accountCode={debitAccountCode}
                    />
                </div>
            </div>
        );
    }

    // Handle case where only one account is present (credit OR debit but not both)
    if (creditAccount || debitAccount) {
        const creditIssues = getCreditAccountIssues();
        const debitIssues = getDebitAccountIssues();

        return (
            <div className="grid grid-cols-[1fr_12px_auto_12px_1fr] gap-2 items-center">
                {creditAccount ? (
                    <div className="flex items-center gap-2">
                        {creditAccountIsOpen === false && (
                            <ValidationIndicator
                                message={`Credit account "${creditAccount}" is closed/inactive`}
                                severity="warning"
                            />
                        )}
                        {creditAccountType === 'debit' && (
                            <ValidationIndicator
                                message={`Credit account "${creditAccount}" is debit-only and should not be used as a credit account`}
                                severity="error"
                            />
                        )}
                        {creditIssues.map((issue) => (
                            <ValidationIndicator
                                key={generateValidationKey(
                                    issue,
                                    'credit',
                                    'single',
                                )}
                                message={issue.message}
                                severity={issue.severity}
                                explanation={issue.explanation}
                            />
                        ))}
                        <AccountName
                            account={creditAccount}
                            accountCode={creditAccountCode}
                        />
                    </div>
                ) : (
                    <div className="flex items-center gap-2">
                        <ValidationIndicator
                            message="Missing credit account. Both credit and debit accounts are required for proper double-entry accounting."
                            severity="warning"
                        />
                        <p className="text-sm text-secondary-foreground">
                            No credit account
                        </p>
                    </div>
                )}
                <ChevronRight className="size-4 min-w-4 text-muted-foreground" />
                <Amount value={amount} tone="negative" pill />
                <ChevronRight className="size-4 min-w-4 text-muted-foreground" />
                {debitAccount ? (
                    <div className="flex items-center gap-2">
                        {debitAccountIsOpen === false && (
                            <ValidationIndicator
                                message={`Debit account "${debitAccount}" is closed/inactive`}
                                severity="warning"
                            />
                        )}
                        {debitAccountType === 'credit' && (
                            <ValidationIndicator
                                message={`Debit account "${debitAccount}" is credit-only and should not be used as a debit account`}
                                severity="error"
                            />
                        )}
                        {debitIssues.map((issue) => (
                            <ValidationIndicator
                                key={generateValidationKey(
                                    issue,
                                    'debit',
                                    'single',
                                )}
                                message={issue.message}
                                severity={issue.severity}
                                explanation={issue.explanation}
                            />
                        ))}
                        <AccountName
                            account={debitAccount}
                            accountCode={debitAccountCode}
                        />
                    </div>
                ) : (
                    <div className="flex items-center gap-2">
                        <ValidationIndicator
                            message="Missing debit account. Both credit and debit accounts are required for proper double-entry accounting."
                            severity="warning"
                        />
                        <p className="text-sm text-secondary-foreground">
                            No debit account
                        </p>
                    </div>
                )}
            </div>
        );
    }

    // No accounts specified at all
    return (
        <div className="flex items-center gap-2">
            <ValidationIndicator
                message="Transaction has no accounts specified. Accounts are required."
                severity="error"
            />
            <Amount value={amount} tone="negative" pill />
        </div>
    );
};
