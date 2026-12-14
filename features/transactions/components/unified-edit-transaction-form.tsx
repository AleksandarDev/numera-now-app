'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { Lock, Split } from 'lucide-react';
import { type ReactNode, useEffect } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Form } from '@/components/ui/form';
import {
    type TransactionFormInput,
    type TransactionFormValues,
    transactionFormSchema,
} from '@/features/transactions/schemas/transaction-form';
import {
    initialSplitEntries,
    isNonZeroFormAmount,
    type SplitTransactionData,
    toSplitTransactionData,
} from '@/lib/transaction-form';
import type { TransactionStatus } from '@/lib/transaction-status';

import { TransactionBasicsPanel } from './form/transaction-basics-panel';
import { TransactionEntryPanel } from './form/transaction-entry-panel';
import { TransactionFormFooter } from './form/transaction-form-footer';
import { TransactionSplitPanel } from './form/transaction-split-panel';
import {
    type TagOption,
    TransactionTagsNotesPanel,
} from './form/transaction-tags-notes-panel';

type Props = {
    id?: string;
    disabled?: boolean;
    tagOptions: TagOption[];
    onCreateTag: (name: string) => void;
    onCreateCustomer: (name: string) => Promise<string | undefined>;
    /** Saves the entry; the form keeps its edits when the promise rejects. */
    onSubmit: (values: TransactionFormValues) => Promise<unknown>;
    /** Turns on split mode, where Save splits the transaction instead. */
    onSplit?: (data: SplitTransactionData) => Promise<unknown>;
    onDuplicate?: () => void | Promise<void>;
    onDelete?: () => void | Promise<void>;
    /** Reports whether the form has unsaved changes. */
    onDirtyChange?: (isDirty: boolean) => void;
    defaultValues?: Partial<TransactionFormInput>;
    /** Raw payee text (when customer is not matched) */
    payeeText?: string | null;
    /** The saved status: drafts may lack accounts, and completed or reconciled ones lock the financial fields. */
    currentStatus?: TransactionStatus;
    /** Whether this transaction is already split */
    isSplit?: boolean;
    /** Shown between the fields and the footer, like the split group. */
    children?: ReactNode;
};

/**
 * The transaction sheet's details form, for creating and editing a
 * transaction and splitting it into parts. Validated by
 * `transactionFormSchema`.
 */
export const UnifiedEditTransactionForm = ({
    id,
    disabled,
    tagOptions,
    onCreateTag,
    onCreateCustomer,
    onSubmit,
    onSplit,
    onDuplicate,
    onDelete,
    onDirtyChange,
    defaultValues,
    payeeText,
    currentStatus = 'draft',
    isSplit = false,
    children,
}: Props) => {
    const form = useForm<TransactionFormInput, unknown, TransactionFormValues>({
        resolver: zodResolver(transactionFormSchema),
        defaultValues: {
            date: defaultValues?.date ?? new Date(),
            payeeCustomerId: defaultValues?.payeeCustomerId ?? '',
            creditAccountId: defaultValues?.creditAccountId ?? '',
            debitAccountId: defaultValues?.debitAccountId ?? '',
            amount: defaultValues?.amount ?? '0',
            tagIds: defaultValues?.tagIds ?? [],
            notes: defaultValues?.notes ?? '',
            status: currentStatus,
            isSplitting: false,
            splits: [],
        },
    });
    const { isDirty, isSubmitting } = form.formState;
    const [isSplitting, amount] = useWatch({
        control: form.control,
        name: ['isSplitting', 'amount'],
    });

    // The saved status can move while the sheet is open (the status bar
    // above the form); follow it without counting it as an edit.
    useEffect(() => {
        if (form.getValues('status') !== currentStatus) {
            form.resetField('status', { defaultValue: currentStatus });
        }
    }, [currentStatus, form]);

    useEffect(() => {
        onDirtyChange?.(isDirty);
    }, [isDirty, onDirtyChange]);
    useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);

    const isReconciled = currentStatus === 'reconciled';
    const isCompleted = currentStatus === 'completed';
    const isFinancialFieldsLocked = isCompleted || isReconciled;

    const startSplit = () => {
        const values = form.getValues();
        form.setValue('splits', initialSplitEntries(values), {
            shouldDirty: true,
        });
        form.setValue('isSplitting', true, { shouldDirty: true });
    };

    const cancelSplit = () => {
        form.setValue('isSplitting', false, { shouldDirty: true });
        form.setValue('splits', [], { shouldDirty: true });
        form.clearErrors('splits');
    };

    const handleValidSubmit = async (values: TransactionFormValues) => {
        try {
            if (values.isSplitting) {
                await onSplit?.(toSplitTransactionData(values.splits));
            } else {
                await onSubmit(values);
            }
            // Saved: what's in the form now is what's stored.
            form.reset(form.getValues());
        } catch {
            // The mutation reports the error; keep the edits for a retry.
        }
    };

    const submitLabel = isSplitting
        ? 'Confirm split'
        : id
          ? 'Save changes'
          : 'Create transaction';

    return (
        <Form {...form}>
            <form
                onSubmit={form.handleSubmit(handleValidSubmit)}
                autoCapitalize="off"
                autoComplete="off"
                noValidate
                className="space-y-6"
            >
                {isReconciled && (
                    <Alert>
                        <Lock className="size-4" />
                        <AlertDescription>
                            This transaction is reconciled. Only tags and notes
                            can be changed.
                        </AlertDescription>
                    </Alert>
                )}
                {isCompleted && (
                    <Alert>
                        <Lock className="size-4" />
                        <AlertDescription>
                            This transaction is completed. Accounts, amount,
                            date, and customer cannot be changed.
                        </AlertDescription>
                    </Alert>
                )}

                <TransactionBasicsPanel
                    locked={isFinancialFieldsLocked}
                    payeeText={payeeText}
                    onCreateCustomer={onCreateCustomer}
                />

                <hr />

                <TransactionEntryPanel locked={isFinancialFieldsLocked} />

                {!isSplit &&
                    !isSplitting &&
                    !isFinancialFieldsLocked &&
                    onSplit && (
                        <div className="flex justify-center">
                            <Button
                                variant="outline"
                                size="sm"
                                onClick={startSplit}
                                disabled={
                                    disabled || !isNonZeroFormAmount(amount)
                                }
                            >
                                <Split aria-hidden className="mr-2 size-4" />
                                Split Transaction
                            </Button>
                        </div>
                    )}

                {isSplitting && (
                    <TransactionSplitPanel
                        disabled={disabled}
                        onCancel={cancelSplit}
                    />
                )}

                <hr />

                <TransactionTagsNotesPanel
                    disabled={disabled}
                    tagOptions={tagOptions}
                    onCreateTag={onCreateTag}
                />

                {children}

                <TransactionFormFooter
                    submitLabel={submitLabel}
                    disabled={disabled}
                    isSubmitting={isSubmitting}
                    onDuplicate={onDuplicate}
                    onDelete={id && !isReconciled ? onDelete : undefined}
                />
            </form>
        </Form>
    );
};
