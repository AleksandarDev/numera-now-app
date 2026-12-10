'use client';

import { useMemo } from 'react';
import {
    Combobox,
    type ComboboxOption,
    type ComboboxTriggerProps,
} from '@/components/ui/combobox';
import { useGetAccount } from '@/features/accounts/api/use-get-account';
import { useGetAccounts } from '@/features/accounts/api/use-get-accounts';
import { AccountName } from './account-name';

export type AccountSelectProps = ComboboxTriggerProps & {
    value: string;
    onChange: (newValue: string) => void;
    selectAll?: boolean;
    className?: string;
    placeholder?: string;
    disabled?: boolean;
    showClosed?: boolean;
    excludeReadOnly?: boolean;
    allowedTypes?: Array<'credit' | 'debit' | 'neutral'>;
    suggestedAccountIds?: string[];
    onOpenChange?: (open: boolean) => void;
    accounts?: AccountOption[];
};

type AccountOption = {
    id: string;
    name: string;
    code: string | null;
    isOpen?: boolean;
    isReadOnly?: boolean;
    accountType?: 'credit' | 'debit' | 'neutral';
    accountClass?: string | null;
    openingBalance?: number;
    hasInvalidConfig?: boolean;
};

type AccountComboboxOption = ComboboxOption & {
    code: string | null;
};

const ALL_ACCOUNTS_OPTION: AccountComboboxOption = {
    value: 'all',
    label: 'All accounts',
    code: null,
};

export const AccountSelect = ({
    value,
    onChange,
    selectAll,
    className,
    placeholder,
    disabled,
    showClosed = false,
    excludeReadOnly = false,
    allowedTypes,
    suggestedAccountIds,
    onOpenChange,
    accounts: providedAccounts,
    ...triggerProps
}: AccountSelectProps) => {
    const suggestedIdOrder = useMemo(
        () =>
            new Map(
                (suggestedAccountIds ?? [])
                    .filter(Boolean)
                    .map((accountId, index) => [accountId, index]),
            ),
        [suggestedAccountIds],
    );

    // TODO: Don't load all accounts if filter is not open, load only the selected one
    const { data: fetchedAccounts, isLoading: isLoadingAccounts } =
        useGetAccounts({
            pageSize: 9999,
            accountId: null,
            showClosed,
        });

    const accounts = providedAccounts ?? fetchedAccounts;
    const isLoading = providedAccounts ? false : isLoadingAccounts;

    const selectedAccountId = value && value !== 'all' ? value : '';
    const selectedAccountFromList = useMemo(() => {
        if (!selectedAccountId || !accounts) return null;
        return (
            accounts.find((account) => account.id === selectedAccountId) ?? null
        );
    }, [accounts, selectedAccountId]);
    const shouldFetchSelectedAccount =
        !!selectedAccountId && (!accounts || !selectedAccountFromList);
    const selectedAccountQuery = useGetAccount(selectedAccountId, {
        enabled: shouldFetchSelectedAccount,
    });
    const selectedAccount =
        selectedAccountFromList ?? selectedAccountQuery.data ?? null;

    const options = useMemo(() => {
        let result: Array<{
            id: string;
            name: string;
            code: string | null;
            isReadOnly?: boolean;
            accountType?: string | null;
        }> = accounts ?? [];

        if (excludeReadOnly) {
            result = result.filter((account) => !account.isReadOnly);
        }

        if (allowedTypes && allowedTypes.length > 0) {
            result = result.filter((account) =>
                allowedTypes.includes(
                    (account.accountType ?? 'neutral') as
                        | 'credit'
                        | 'debit'
                        | 'neutral',
                ),
            );
        }

        // Keep the selected account selectable even when it is filtered out
        // or not loaded yet.
        if (
            selectedAccount &&
            !result.some((account) => account.id === selectedAccount.id)
        ) {
            result = [selectedAccount, ...result];
        }

        const hasSuggestions = result.some((account) =>
            suggestedIdOrder.has(account.id),
        );
        if (hasSuggestions) {
            const suggested = result
                .filter((account) => suggestedIdOrder.has(account.id))
                .sort(
                    (a, b) =>
                        (suggestedIdOrder.get(a.id) ?? 0) -
                        (suggestedIdOrder.get(b.id) ?? 0),
                );
            const remaining = result.filter(
                (account) => !suggestedIdOrder.has(account.id),
            );
            result = [...suggested, ...remaining];
        }

        const accountOptions = result.map<AccountComboboxOption>((account) => ({
            value: account.id,
            label: account.name,
            code: account.code,
            keywords: [account.code],
            group: hasSuggestions
                ? suggestedIdOrder.has(account.id)
                    ? 'Suggested'
                    : 'Accounts'
                : undefined,
        }));

        return selectAll
            ? [ALL_ACCOUNTS_OPTION, ...accountOptions]
            : accountOptions;
    }, [
        accounts,
        excludeReadOnly,
        allowedTypes,
        selectedAccount,
        suggestedIdOrder,
        selectAll,
    ]);

    return (
        <Combobox
            {...triggerProps}
            options={options}
            value={value || null}
            onChange={onChange}
            disabled={isLoading || disabled}
            loading={isLoading}
            placeholder={placeholder ?? 'Select account'}
            searchPlaceholder="Filter accounts..."
            emptyText="No accounts found"
            className={className}
            contentClassName="min-w-80"
            onOpenChange={onOpenChange}
            virtualized
            estimateOptionSize={44}
            renderValue={(option) => (
                <AccountName account={option.label} accountCode={option.code} />
            )}
            renderOption={(option) => (
                <AccountName account={option.label} accountCode={option.code} />
            )}
        />
    );
};
