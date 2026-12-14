'use client';

import { Plus, Split, X } from 'lucide-react';
import { useFieldArray, useFormContext, useWatch } from 'react-hook-form';
import { AccountSelect } from '@/components/account-select';
import { AmountInput } from '@/components/amount-input';
import { Button } from '@/components/ui/button';
import {
    FormControl,
    FormField,
    FormItem,
    FormLabel,
    FormMessage,
} from '@/components/ui/form';
import { Textarea } from '@/components/ui/textarea';
import type {
    TransactionFormInput,
    TransactionFormValues,
} from '@/features/transactions/schemas/transaction-form';
import { emptySplitEntry, getSplitTotals } from '@/lib/transaction-form';
import { cn } from '@/lib/utils';

import { EntryRow } from './transaction-entry-panel';

type Props = {
    disabled?: boolean;
    /** Leaves split mode, dropping the parts. */
    onCancel: () => void;
};

/**
 * The parts a transaction is being split into: at least two, each its own
 * entry, and together exactly the transaction's amount. The form's Save
 * button confirms the split.
 */
export function TransactionSplitPanel({ disabled, onCancel }: Props) {
    const { control, formState } = useFormContext<
        TransactionFormInput,
        unknown,
        TransactionFormValues
    >();
    const { fields, append, remove } = useFieldArray({
        control,
        name: 'splits',
    });
    const [amount, splits, creditAccountId] = useWatch({
        control,
        name: ['amount', 'splits', 'creditAccountId'],
    });

    const totals = getSplitTotals(amount, splits ?? []);
    const balanceError =
        formState.errors.splits?.root?.message ??
        formState.errors.splits?.message;

    return (
        <section aria-labelledby="split-editor-title" className="space-y-4">
            <div className="flex items-center justify-between">
                <h3
                    id="split-editor-title"
                    className="flex items-center gap-2 text-sm font-semibold"
                >
                    <Split aria-hidden className="size-4" />
                    Split transaction
                </h3>
                <Button
                    variant="ghost"
                    size="sm"
                    onClick={onCancel}
                    disabled={disabled}
                >
                    Cancel
                </Button>
            </div>

            <ol className="space-y-2">
                {fields.map((field, index) => (
                    <li
                        key={field.id}
                        className="space-y-2 rounded-md border bg-background p-2"
                    >
                        <div className="flex h-6 items-center justify-between">
                            <span className="text-xs font-medium text-muted-foreground">
                                Part {index + 1}
                            </span>
                            {fields.length > 2 && (
                                <Button
                                    variant="ghost"
                                    size="icon-sm"
                                    className="size-6"
                                    aria-label={`Remove part ${index + 1}`}
                                    onClick={() => remove(index)}
                                    disabled={disabled}
                                >
                                    <X aria-hidden className="size-3" />
                                </Button>
                            )}
                        </div>

                        <EntryRow
                            credit={
                                <FormField
                                    control={control}
                                    name={`splits.${index}.creditAccountId`}
                                    render={({ field: split }) => (
                                        <FormItem>
                                            <FormLabel>
                                                Credit account
                                            </FormLabel>
                                            <FormControl>
                                                <AccountSelect
                                                    value={split.value}
                                                    onChange={split.onChange}
                                                    disabled={disabled}
                                                    placeholder="Select account..."
                                                    excludeReadOnly
                                                    allowedTypes={[
                                                        'credit',
                                                        'neutral',
                                                    ]}
                                                />
                                            </FormControl>
                                            <FormMessage className="text-xs" />
                                        </FormItem>
                                    )}
                                />
                            }
                            amount={
                                <FormField
                                    control={control}
                                    name={`splits.${index}.amount`}
                                    render={({ field: split }) => (
                                        <FormItem>
                                            <FormLabel>Amount</FormLabel>
                                            <FormControl>
                                                <AmountInput
                                                    ref={split.ref}
                                                    name={split.name}
                                                    value={split.value}
                                                    onChange={(value) =>
                                                        split.onChange(
                                                            value ?? '',
                                                        )
                                                    }
                                                    onBlur={split.onBlur}
                                                    disabled={disabled}
                                                    placeholder="0.00"
                                                    hideSign
                                                />
                                            </FormControl>
                                            <FormMessage className="text-xs" />
                                        </FormItem>
                                    )}
                                />
                            }
                            debit={
                                <FormField
                                    control={control}
                                    name={`splits.${index}.debitAccountId`}
                                    render={({ field: split }) => (
                                        <FormItem>
                                            <FormLabel>Debit account</FormLabel>
                                            <FormControl>
                                                <AccountSelect
                                                    value={split.value}
                                                    onChange={split.onChange}
                                                    disabled={disabled}
                                                    placeholder="Select account..."
                                                    excludeReadOnly
                                                    allowedTypes={[
                                                        'debit',
                                                        'neutral',
                                                    ]}
                                                />
                                            </FormControl>
                                            <FormMessage className="text-xs" />
                                        </FormItem>
                                    )}
                                />
                            }
                        />

                        <FormField
                            control={control}
                            name={`splits.${index}.notes`}
                            render={({ field: split }) => (
                                <FormItem className="space-y-1">
                                    <FormLabel className="text-xs">
                                        Notes (Optional)
                                    </FormLabel>
                                    <FormControl>
                                        <Textarea
                                            {...split}
                                            disabled={disabled}
                                            placeholder="Optional notes for this part..."
                                            className="h-16 min-h-0 text-xs"
                                        />
                                    </FormControl>
                                </FormItem>
                            )}
                        />
                    </li>
                ))}
            </ol>

            <Button
                variant="outline"
                size="sm"
                className="w-full"
                onClick={() => append(emptySplitEntry(creditAccountId ?? ''))}
                disabled={disabled}
            >
                <Plus aria-hidden className="mr-1 size-4" />
                Add part
            </Button>

            <div
                className={cn(
                    'space-y-1 rounded-md border p-3',
                    totals.isBalanced
                        ? 'border-positive/30 bg-positive-soft'
                        : 'border-destructive/30 bg-destructive/10',
                )}
            >
                <div className="flex justify-between text-sm">
                    <span className="font-medium">Summary</span>
                    {totals.isBalanced ? (
                        <span className="font-medium text-positive">
                            ✓ Balanced
                        </span>
                    ) : (
                        <span className="font-medium text-destructive">
                            ⚠ Unbalanced
                        </span>
                    )}
                </div>
                <div className="grid grid-cols-2 gap-2 text-sm">
                    <div className="flex justify-between">
                        <span className="text-muted-foreground">Original:</span>
                        <span className="font-mono font-medium">
                            {totals.original.toFixed(2)}
                        </span>
                    </div>
                    <div className="flex justify-between">
                        <span className="text-muted-foreground">
                            Split total:
                        </span>
                        <span className="font-mono font-medium">
                            {totals.total.toFixed(2)}
                        </span>
                    </div>
                </div>
                {!totals.isBalanced && (
                    <div className="mt-1 text-xs text-destructive">
                        Difference: {totals.difference.toFixed(2)}
                    </div>
                )}
                {balanceError && (
                    <p
                        role="alert"
                        className="mt-1 text-xs font-medium text-destructive"
                    >
                        {balanceError}
                    </p>
                )}
            </div>
        </section>
    );
}
