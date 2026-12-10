'use client';

import { Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
    Combobox,
    type ComboboxAction,
    type ComboboxOption,
    type ComboboxTriggerProps,
} from '@/components/ui/combobox';
import { useGetCustomer } from '@/features/customers/api/use-get-customer';
import { useGetCustomers } from '@/features/customers/api/use-get-customers';
import { useNewCustomer } from '@/features/customers/hooks/use-new-customer';
import { useGetSuggestedCustomers } from '@/features/transactions/api/use-get-suggested-customers';

export type CustomerSelectProps = ComboboxTriggerProps & {
    value?: string;
    onChange: (newValue?: string) => void;
    className?: string;
    placeholder?: string;
    disabled?: boolean;
    onCreate?: (name: string) => Promise<string | undefined>;
    suggestionQuery?: string;
    /** Notes text used for suggesting customers based on transaction history */
    suggestionNotes?: string;
    /** When true, adds an "All customers" option at the top */
    selectAll?: boolean;
};

type CustomerComboboxOption = ComboboxOption & {
    isComplete: boolean;
};

const ALL_CUSTOMERS_OPTION: CustomerComboboxOption = {
    value: 'all',
    label: 'All customers',
    isComplete: true,
};

function CustomerLabel({ option }: { option: CustomerComboboxOption }) {
    return (
        <span className="flex min-w-0 items-center gap-2">
            <span className="truncate">{option.label}</span>
            {!option.isComplete && (
                <span className="whitespace-nowrap text-xs font-medium text-orange-600">
                    (Incomplete)
                </span>
            )}
        </span>
    );
}

export const CustomerSelect = ({
    value,
    onChange,
    className,
    placeholder = 'Select customer...',
    disabled,
    onCreate,
    suggestionQuery,
    suggestionNotes,
    selectAll,
    ...triggerProps
}: CustomerSelectProps) => {
    const [open, setOpen] = useState(false);
    const [search, setSearch] = useState('');

    const { onOpen: onOpenNewCustomer } = useNewCustomer();
    const { data: customers, isLoading: isLoadingCustomers } =
        useGetCustomers();

    const selectedCustomerId = value && value !== 'all' ? value : undefined;
    const selectedCustomerFromList = useMemo(() => {
        if (!selectedCustomerId || !customers) return null;
        return (
            customers.find((customer) => customer.id === selectedCustomerId) ??
            null
        );
    }, [customers, selectedCustomerId]);
    const shouldFetchSelectedCustomer =
        !!selectedCustomerId && (!customers || !selectedCustomerFromList);
    const selectedCustomerQuery = useGetCustomer(selectedCustomerId, {
        enabled: shouldFetchSelectedCustomer,
    });
    const selectedCustomer =
        selectedCustomerFromList ?? selectedCustomerQuery.data ?? null;

    // Suggestions follow what the user types, falling back to the imported
    // payee and the transaction notes while the search is empty.
    const trimmedSearch = search.trim();
    const suggestedCustomersQuery = useGetSuggestedCustomers(
        trimmedSearch || suggestionQuery?.trim() || '',
        trimmedSearch ? '' : (suggestionNotes?.trim() ?? ''),
        { enabled: open },
    );
    const suggestedIdOrder = useMemo(
        () =>
            new Map(
                (suggestedCustomersQuery.data ?? []).map(
                    (suggestion, index) => [suggestion.customerId, index],
                ),
            ),
        [suggestedCustomersQuery.data],
    );

    const options = useMemo(() => {
        let result: Array<{
            id: string;
            name: string;
            friendlyName: string | null;
            isComplete: boolean;
        }> = customers ?? [];

        if (
            selectedCustomer &&
            !result.some((customer) => customer.id === selectedCustomer.id)
        ) {
            result = [selectedCustomer, ...result];
        }

        const hasSuggestions = result.some((customer) =>
            suggestedIdOrder.has(customer.id),
        );
        if (hasSuggestions) {
            const suggested = result
                .filter((customer) => suggestedIdOrder.has(customer.id))
                .sort(
                    (a, b) =>
                        (suggestedIdOrder.get(a.id) ?? 0) -
                        (suggestedIdOrder.get(b.id) ?? 0),
                );
            const remaining = result.filter(
                (customer) => !suggestedIdOrder.has(customer.id),
            );
            result = [...suggested, ...remaining];
        }

        const customerOptions = result.map<CustomerComboboxOption>(
            (customer) => ({
                value: customer.id,
                label: customer.friendlyName || customer.name,
                keywords: [customer.name, customer.friendlyName],
                isComplete: customer.isComplete,
                group: hasSuggestions
                    ? suggestedIdOrder.has(customer.id)
                        ? 'Suggested'
                        : 'Customers'
                    : undefined,
            }),
        );

        return selectAll
            ? [ALL_CUSTOMERS_OPTION, ...customerOptions]
            : customerOptions;
    }, [customers, selectedCustomer, suggestedIdOrder, selectAll]);

    const handleCreate = async (name: string) => {
        if (!onCreate) {
            onOpenNewCustomer();
            return;
        }

        try {
            const createdId = await onCreate(name);
            if (createdId) {
                onChange(createdId);
            }
        } catch (error) {
            console.error('Failed to create customer from picker.', error);
        }
    };

    const actions: ComboboxAction[] = [
        {
            key: 'new-customer',
            label: 'Create new customer',
            icon: <Plus />,
            onSelect: () => onOpenNewCustomer(),
        },
    ];

    return (
        <Combobox
            {...triggerProps}
            options={options}
            value={value || null}
            onChange={onChange}
            disabled={disabled}
            loading={isLoadingCustomers}
            placeholder={placeholder}
            searchPlaceholder="Search customers..."
            emptyText="No customers found"
            className={className}
            contentClassName="min-w-80"
            onOpenChange={setOpen}
            onSearchChange={setSearch}
            onCreate={(name) => void handleCreate(name)}
            actions={actions}
            virtualized
            renderValue={(option) => <CustomerLabel option={option} />}
            renderOption={(option) => <CustomerLabel option={option} />}
        />
    );
};
