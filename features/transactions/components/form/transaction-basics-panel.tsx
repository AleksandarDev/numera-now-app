'use client';

import { Lock } from 'lucide-react';
import { useMemo } from 'react';
import { useFormContext, useWatch } from 'react-hook-form';
import { CustomerSelect } from '@/components/customer-select';
import { DatePicker } from '@/components/date-picker';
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
import { useGetCustomers } from '@/features/customers/api/use-get-customers';
import { useGetSuggestedCustomers } from '@/features/transactions/api/use-get-suggested-customers';
import type {
    TransactionFormInput,
    TransactionFormValues,
} from '@/features/transactions/schemas/transaction-form';

type Props = {
    /** Completed and reconciled transactions keep their date and customer. */
    locked: boolean;
    /** The imported payee text, when no customer matched it. */
    payeeText?: string | null;
    onCreateCustomer: (name: string) => Promise<string | undefined>;
};

/** Date and customer, with customer suggestions from the imported payee. */
export function TransactionBasicsPanel({
    locked,
    payeeText,
    onCreateCustomer,
}: Props) {
    const { control } = useFormContext<
        TransactionFormInput,
        unknown,
        TransactionFormValues
    >();
    const [payeeCustomerId, notes] = useWatch({
        control,
        name: ['payeeCustomerId', 'notes'],
    });

    const { data: customers } = useGetCustomers();

    const shouldFetchSuggestions = !payeeCustomerId && (!!payeeText || !!notes);
    const suggestedCustomersQuery = useGetSuggestedCustomers(
        payeeText ?? '',
        notes ?? '',
        { enabled: shouldFetchSuggestions },
    );

    const suggestions = useMemo<QuickAssignSuggestion[]>(() => {
        if (!suggestedCustomersQuery.data || payeeCustomerId) return [];
        return suggestedCustomersQuery.data
            .slice(0, 3)
            .map((suggestion) => ({
                id: suggestion.customerId,
                label:
                    customers?.find(
                        (customer) => customer.id === suggestion.customerId,
                    )?.name ?? '',
            }))
            .filter((suggestion) => suggestion.label);
    }, [suggestedCustomersQuery.data, customers, payeeCustomerId]);

    return (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField
                control={control}
                name="date"
                render={({ field }) => (
                    <FormItem>
                        <FormLabel>Date</FormLabel>
                        <FormControl>
                            <DatePicker
                                value={field.value}
                                onChange={(date) => {
                                    if (date) field.onChange(date);
                                }}
                                disabled={locked}
                            />
                        </FormControl>
                        <FormMessage />
                    </FormItem>
                )}
            />

            <FormField
                control={control}
                name="payeeCustomerId"
                render={({ field }) => (
                    <FormItem>
                        <FormLabel>
                            Customer
                            {locked && (
                                <Lock
                                    aria-hidden
                                    className="ml-1 inline size-3"
                                />
                            )}
                        </FormLabel>
                        <FormControl>
                            <CustomerSelect
                                value={field.value ?? ''}
                                onChange={(value) =>
                                    field.onChange(value ?? '')
                                }
                                disabled={locked}
                                placeholder="Select customer..."
                                onCreate={onCreateCustomer}
                                suggestionQuery={payeeText ?? ''}
                                suggestionNotes={notes ?? ''}
                            />
                        </FormControl>
                        {!field.value && (
                            <QuickAssignSuggestions
                                suggestions={suggestions}
                                isLoading={
                                    shouldFetchSuggestions &&
                                    suggestedCustomersQuery.isLoading
                                }
                                onSelect={field.onChange}
                                disabled={locked}
                            />
                        )}
                        {payeeText && !field.value && (
                            <p className="mt-1 text-xs text-warning">
                                Imported payee:{' '}
                                <span className="font-medium">{payeeText}</span>
                            </p>
                        )}
                        <FormMessage />
                    </FormItem>
                )}
            />
        </div>
    );
}
