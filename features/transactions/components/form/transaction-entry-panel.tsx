'use client';

import { ChevronRight } from 'lucide-react';
import { type ReactNode, useMemo, useState } from 'react';
import { useFormContext, useWatch } from 'react-hook-form';
import { AccountSelect } from '@/components/account-select';
import { AmountInput } from '@/components/amount-input';
import {
    type QuickAssignSuggestion,
    QuickAssignSuggestions,
} from '@/components/quick-assign-suggestions';
import {
    FormControl,
    FormField,
    FormItem,
    FormLabel,
    FormMessage,
} from '@/components/ui/form';
import { useGetAccounts } from '@/features/accounts/api/use-get-accounts';
import { useGetSuggestedAccounts } from '@/features/transactions/api/use-get-suggested-accounts';
import type {
    TransactionFormInput,
    TransactionFormValues,
} from '@/features/transactions/schemas/transaction-form';
import { cn } from '@/lib/utils';

/**
 * The credit account → amount → debit account row, shared by the entry and
 * each split part. Each cell is a `FormItem` (label, control, message); the
 * arrows line up with the controls below the labels. On a phone the three
 * stack, since side by side they leave the amount no room.
 */
export function EntryRow({
    credit,
    amount,
    debit,
    className,
}: {
    credit: ReactNode;
    amount: ReactNode;
    debit: ReactNode;
    className?: string;
}) {
    return (
        <div
            className={cn(
                'grid grid-cols-1 items-start gap-4 sm:grid-cols-[2fr_16px_minmax(min-content,1fr)_16px_2fr] sm:gap-1',
                className,
            )}
        >
            {credit}
            <EntryArrow />
            {amount}
            <EntryArrow />
            {debit}
        </div>
    );
}

// Each label sits on a 24px line, then the FormItem's 8px gap: the arrow
// centres on the 40px control below.
function EntryArrow() {
    return (
        <ChevronRight
            aria-hidden
            className="mt-11 hidden size-4 shrink-0 opacity-60 sm:block"
        />
    );
}

type AccountOption = { id: string; name: string; code: string | null };

function toQuickAssign(
    accountIds: string[],
    accounts: AccountOption[] | undefined,
): QuickAssignSuggestion[] {
    return accountIds.slice(0, 3).map((accountId) => {
        const account = accounts?.find((option) => option.id === accountId);
        return {
            id: accountId,
            label: account
                ? `${account.code ? `${account.code} - ` : ''}${account.name}`
                : 'Unknown',
        };
    });
}

type Props = {
    /** Completed and reconciled transactions keep their accounts and amount. */
    locked: boolean;
};

/**
 * The transaction's single entry, with account suggestions from the
 * customer's earlier transactions.
 */
export function TransactionEntryPanel({ locked }: Props) {
    const { control } = useFormContext<
        TransactionFormInput,
        unknown,
        TransactionFormValues
    >();
    const [payeeCustomerId, creditAccountId, debitAccountId] = useWatch({
        control,
        name: ['payeeCustomerId', 'creditAccountId', 'debitAccountId'],
    });
    const customerId = payeeCustomerId ?? '';

    const [isAccountSelectOpen, setIsAccountSelectOpen] = useState(false);
    const { data: accounts } = useGetAccounts({ pageSize: 9999 });

    const shouldFetchSuggestions =
        !!customerId && (!creditAccountId || !debitAccountId);
    const suggestedAccountsQuery = useGetSuggestedAccounts(customerId, {
        enabled: shouldFetchSuggestions || isAccountSelectOpen,
    });
    const suggestedCreditAccountIds = useMemo(
        () =>
            suggestedAccountsQuery.data?.credit.map(
                (suggestion) => suggestion.accountId,
            ) ?? [],
        [suggestedAccountsQuery.data?.credit],
    );
    const suggestedDebitAccountIds = useMemo(
        () =>
            suggestedAccountsQuery.data?.debit.map(
                (suggestion) => suggestion.accountId,
            ) ?? [],
        [suggestedAccountsQuery.data?.debit],
    );
    const isLoadingSuggestions =
        shouldFetchSuggestions && suggestedAccountsQuery.isLoading;

    return (
        <EntryRow
            credit={
                <FormField
                    control={control}
                    name="creditAccountId"
                    render={({ field }) => (
                        <FormItem>
                            <FormLabel>Credit account</FormLabel>
                            <FormControl>
                                <AccountSelect
                                    value={field.value ?? ''}
                                    onChange={field.onChange}
                                    disabled={locked}
                                    placeholder="Select account..."
                                    excludeReadOnly
                                    allowedTypes={['credit', 'neutral']}
                                    suggestedAccountIds={
                                        suggestedCreditAccountIds
                                    }
                                    onOpenChange={setIsAccountSelectOpen}
                                />
                            </FormControl>
                            {!field.value && customerId && (
                                <QuickAssignSuggestions
                                    suggestions={toQuickAssign(
                                        suggestedCreditAccountIds,
                                        accounts,
                                    )}
                                    isLoading={isLoadingSuggestions}
                                    onSelect={field.onChange}
                                    disabled={locked}
                                />
                            )}
                            <FormMessage />
                        </FormItem>
                    )}
                />
            }
            amount={
                <FormField
                    control={control}
                    name="amount"
                    render={({ field }) => (
                        <FormItem>
                            <FormLabel>Amount</FormLabel>
                            <FormControl>
                                <AmountInput
                                    ref={field.ref}
                                    name={field.name}
                                    value={field.value}
                                    onChange={(value) =>
                                        field.onChange(value ?? '')
                                    }
                                    onBlur={field.onBlur}
                                    disabled={locked}
                                    placeholder="0.00"
                                    hideSign
                                />
                            </FormControl>
                            <FormMessage />
                        </FormItem>
                    )}
                />
            }
            debit={
                <FormField
                    control={control}
                    name="debitAccountId"
                    render={({ field }) => (
                        <FormItem>
                            <FormLabel>Debit account</FormLabel>
                            <FormControl>
                                <AccountSelect
                                    value={field.value ?? ''}
                                    onChange={field.onChange}
                                    disabled={locked}
                                    placeholder="Select account..."
                                    excludeReadOnly
                                    allowedTypes={['debit', 'neutral']}
                                    suggestedAccountIds={
                                        suggestedDebitAccountIds
                                    }
                                    onOpenChange={setIsAccountSelectOpen}
                                />
                            </FormControl>
                            {!field.value && customerId && (
                                <QuickAssignSuggestions
                                    suggestions={toQuickAssign(
                                        suggestedDebitAccountIds,
                                        accounts,
                                    )}
                                    isLoading={isLoadingSuggestions}
                                    onSelect={field.onChange}
                                    disabled={locked}
                                />
                            )}
                            <FormMessage />
                        </FormItem>
                    )}
                />
            }
        />
    );
}
