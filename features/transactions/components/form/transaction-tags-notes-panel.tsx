'use client';

import { useMemo, useState } from 'react';
import { useFormContext, useWatch } from 'react-hook-form';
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
import { Textarea } from '@/components/ui/textarea';
import { useGetSuggestedTags } from '@/features/tags/api/use-get-suggested-tags';
import { TagMultiSelect } from '@/features/tags/components/tag-multi-select';
import type {
    TransactionFormInput,
    TransactionFormValues,
} from '@/features/transactions/schemas/transaction-form';

export type TagOption = {
    label: string;
    value: string;
    color?: string | null;
};

type Props = {
    disabled?: boolean;
    tagOptions: TagOption[];
    onCreateTag: (name: string) => void;
};

/**
 * Tags, with suggestions from the customer's earlier transactions, and notes.
 * Both stay editable on completed and reconciled transactions.
 */
export function TransactionTagsNotesPanel({
    disabled,
    tagOptions,
    onCreateTag,
}: Props) {
    const { control } = useFormContext<
        TransactionFormInput,
        unknown,
        TransactionFormValues
    >();
    const [payeeCustomerId, tagIds] = useWatch({
        control,
        name: ['payeeCustomerId', 'tagIds'],
    });
    const customerId = payeeCustomerId ?? '';

    const [isTagMenuOpen, setIsTagMenuOpen] = useState(false);
    const shouldFetchSuggestions = !!customerId && (tagIds ?? []).length === 0;
    const suggestedTagsQuery = useGetSuggestedTags(
        shouldFetchSuggestions || isTagMenuOpen ? customerId : undefined,
    );
    const suggestedTagIds = useMemo(
        () =>
            suggestedTagsQuery.data?.map((suggestion) => suggestion.tagId) ??
            [],
        [suggestedTagsQuery.data],
    );

    const quickAssignSuggestions = useMemo<QuickAssignSuggestion[]>(
        () =>
            suggestedTagIds.slice(0, 3).map((tagId) => ({
                id: tagId,
                label:
                    tagOptions.find((tag) => tag.value === tagId)?.label ??
                    'Unknown',
            })),
        [suggestedTagIds, tagOptions],
    );

    // Suggested tags first in the menu, marked as such.
    const resolvedTagOptions = useMemo(() => {
        if (suggestedTagIds.length === 0) {
            return tagOptions;
        }

        const suggestedIdSet = new Set(suggestedTagIds);
        const suggested = tagOptions
            .filter((option) => suggestedIdSet.has(option.value))
            .map((option) => ({ ...option, suggested: true }));
        const remaining = tagOptions.filter(
            (option) => !suggestedIdSet.has(option.value),
        );

        return [...suggested, ...remaining];
    }, [tagOptions, suggestedTagIds]);

    return (
        <div className="space-y-4">
            <FormField
                control={control}
                name="tagIds"
                render={({ field }) => (
                    <FormItem>
                        <FormLabel>Tags (Optional)</FormLabel>
                        <FormControl>
                            <TagMultiSelect
                                placeholder="Select tags..."
                                options={resolvedTagOptions}
                                onCreate={onCreateTag}
                                value={field.value}
                                onChange={field.onChange}
                                disabled={disabled}
                                onMenuOpen={() => setIsTagMenuOpen(true)}
                                onMenuClose={() => setIsTagMenuOpen(false)}
                            />
                        </FormControl>
                        {field.value.length === 0 && customerId && (
                            <QuickAssignSuggestions
                                suggestions={quickAssignSuggestions}
                                isLoading={
                                    shouldFetchSuggestions &&
                                    suggestedTagsQuery.isLoading
                                }
                                onSelect={(tagId) =>
                                    field.onChange([...field.value, tagId])
                                }
                                disabled={disabled}
                            />
                        )}
                        <FormMessage />
                    </FormItem>
                )}
            />

            <FormField
                control={control}
                name="notes"
                render={({ field }) => (
                    <FormItem>
                        <FormLabel>Notes (Optional)</FormLabel>
                        <FormControl>
                            <Textarea
                                {...field}
                                value={field.value ?? ''}
                                disabled={disabled}
                                placeholder="Optional notes..."
                            />
                        </FormControl>
                        <FormMessage />
                    </FormItem>
                )}
            />
        </div>
    );
}
