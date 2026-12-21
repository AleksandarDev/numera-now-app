'use client';

import { format, parse } from 'date-fns';
import { Loader2 } from 'lucide-react';
import { type FormEvent, useId, useState } from 'react';
import { AmountInput } from '@/components/amount-input';
import { DatePicker } from '@/components/date-picker';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useUpdateDocumentFields } from '@/features/documents/api/use-update-document-fields';
import { cn } from '@/lib/utils';

export type DocumentFieldValues = {
    id: string;
    /** ISO timestamp at UTC midnight, or null. */
    documentDate: string | null;
    amount: number | null;
    currency: string | null;
    issuerName: string | null;
    issuerVatNumber: string | null;
    issuerIban: string | null;
    invoiceNumber: string | null;
};

type FormState = {
    documentDate: string;
    amount: string;
    currency: string;
    issuerName: string;
    issuerVatNumber: string;
    issuerIban: string;
    invoiceNumber: string;
};

const toFormState = (document: DocumentFieldValues): FormState => ({
    documentDate: document.documentDate?.slice(0, 10) ?? '',
    amount: document.amount !== null ? (document.amount / 1000).toFixed(2) : '',
    currency: document.currency ?? '',
    issuerName: document.issuerName ?? '',
    issuerVatNumber: document.issuerVatNumber ?? '',
    issuerIban: document.issuerIban ?? '',
    invoiceNumber: document.invoiceNumber ?? '',
});

const textOrNull = (value: string) => value.trim() || null;

/** Only the fields that changed, in the PATCH body's shape. */
function changedFields(initial: FormState, current: FormState) {
    const json: Record<string, string | number | null> = {};
    for (const key of Object.keys(current) as (keyof FormState)[]) {
        if (current[key] === initial[key]) continue;
        if (key === 'amount') {
            const amount = Number.parseFloat(current.amount);
            json.amount = Number.isFinite(amount)
                ? Math.round(Math.abs(amount) * 1000)
                : null;
        } else {
            json[key] = textOrNull(current[key]);
        }
    }
    return json;
}

/** The document's date, total, issuer and number, editable in place. */
export function DocumentFieldsForm({
    document,
    disabled,
    className,
}: {
    document: DocumentFieldValues;
    disabled?: boolean;
    className?: string;
}) {
    const id = useId();
    const [initial, setInitial] = useState(() => toFormState(document));
    const [values, setValues] = useState(initial);
    const update = useUpdateDocumentFields();
    const changes = changedFields(initial, values);
    const dirty = Object.keys(changes).length > 0;

    const set = (key: keyof FormState) => (value: string) =>
        setValues((previous) => ({ ...previous, [key]: value }));

    const onSubmit = (event: FormEvent) => {
        event.preventDefault();
        if (!dirty) return;
        const saved = values;
        update.mutate(
            { id: document.id, json: changes },
            { onSuccess: () => setInitial(saved) },
        );
    };

    const fieldId = (name: string) => `${id}-${name}`;
    const isBusy = disabled || update.isPending;

    return (
        <form
            onSubmit={onSubmit}
            className={cn('space-y-3', className)}
            aria-label="Document details"
        >
            <div className="grid gap-3 sm:grid-cols-2 [&>*]:min-w-0">
                <div className="space-y-1.5">
                    <Label htmlFor={fieldId('date')}>Date</Label>
                    <DatePicker
                        id={fieldId('date')}
                        placeholder="Document date"
                        disabled={isBusy}
                        value={
                            values.documentDate
                                ? parse(
                                      values.documentDate,
                                      'yyyy-MM-dd',
                                      new Date(),
                                  )
                                : undefined
                        }
                        onChange={(date) =>
                            set('documentDate')(
                                date ? format(date, 'yyyy-MM-dd') : '',
                            )
                        }
                    />
                </div>
                <div className="grid grid-cols-[minmax(0,1fr)_5rem] gap-2">
                    <div className="space-y-1.5">
                        <Label htmlFor={fieldId('amount')}>Total</Label>
                        <AmountInput
                            id={fieldId('amount')}
                            hideSign
                            currency={
                                /^[A-Z]{3}$/.test(values.currency)
                                    ? values.currency
                                    : 'EUR'
                            }
                            placeholder="0.00"
                            disabled={isBusy}
                            value={values.amount}
                            onChange={(value) => set('amount')(value ?? '')}
                        />
                    </div>
                    <div className="space-y-1.5">
                        <Label htmlFor={fieldId('currency')}>Currency</Label>
                        <Input
                            id={fieldId('currency')}
                            placeholder="EUR"
                            maxLength={3}
                            autoCapitalize="characters"
                            disabled={isBusy}
                            value={values.currency}
                            onChange={(event) =>
                                set('currency')(
                                    event.target.value.toUpperCase(),
                                )
                            }
                        />
                    </div>
                </div>
                <div className="space-y-1.5">
                    <Label htmlFor={fieldId('issuer')}>Issuer</Label>
                    <Input
                        id={fieldId('issuer')}
                        placeholder="Who issued it"
                        disabled={isBusy}
                        value={values.issuerName}
                        onChange={(event) =>
                            set('issuerName')(event.target.value)
                        }
                    />
                </div>
                <div className="space-y-1.5">
                    <Label htmlFor={fieldId('invoice')}>Invoice number</Label>
                    <Input
                        id={fieldId('invoice')}
                        disabled={isBusy}
                        value={values.invoiceNumber}
                        onChange={(event) =>
                            set('invoiceNumber')(event.target.value)
                        }
                    />
                </div>
                <div className="space-y-1.5">
                    <Label htmlFor={fieldId('vat')}>Issuer VAT number</Label>
                    <Input
                        id={fieldId('vat')}
                        disabled={isBusy}
                        value={values.issuerVatNumber}
                        onChange={(event) =>
                            set('issuerVatNumber')(event.target.value)
                        }
                    />
                </div>
                <div className="space-y-1.5">
                    <Label htmlFor={fieldId('iban')}>Issuer IBAN</Label>
                    <Input
                        id={fieldId('iban')}
                        disabled={isBusy}
                        value={values.issuerIban}
                        onChange={(event) =>
                            set('issuerIban')(event.target.value)
                        }
                    />
                </div>
            </div>
            {dirty && (
                <div className="flex items-center gap-2">
                    <Button type="submit" size="sm" disabled={isBusy}>
                        {update.isPending && (
                            <Loader2
                                className="mr-2 size-4 animate-spin"
                                aria-hidden
                            />
                        )}
                        Save details
                    </Button>
                    <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={isBusy}
                        onClick={() => setValues(initial)}
                    >
                        Undo changes
                    </Button>
                </div>
            )}
        </form>
    );
}
