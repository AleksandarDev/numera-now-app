import { Info, MinusCircle, PlusCircle } from 'lucide-react';
import type * as React from 'react';
import CurrencyInput from 'react-currency-input-field';

import {
    Tooltip,
    TooltipContent,
    TooltipTrigger,
} from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

type AmountInputProps = {
    value: string;
    onChange: (value: string | undefined) => void;
    placeholder?: string;
    disabled?: boolean;
    hideSign?: boolean;
    /** ISO 4217 code; its symbol goes before the amount. */
    currency?: string;
    // Passed to the input, so a label and react-hook-form's `FormControl`
    // (which also focuses the first invalid field through `ref`) reach it.
    id?: string;
    name?: string;
    ref?: React.Ref<HTMLInputElement>;
    onBlur?: React.FocusEventHandler<HTMLInputElement>;
    'aria-label'?: string;
    'aria-labelledby'?: string;
    'aria-describedby'?: string;
    'aria-invalid'?: boolean | 'true' | 'false';
};

const inputClassName =
    'flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 aria-[invalid=true]:border-destructive';

const symbolCache = new Map<string, string>();

/** "EUR" → "€", "USD" → "$"; the code itself when the browser has no symbol. */
function currencySymbol(currency: string) {
    let symbol = symbolCache.get(currency);
    if (symbol === undefined) {
        try {
            symbol =
                new Intl.NumberFormat('en-US', {
                    style: 'currency',
                    currency,
                    currencyDisplay: 'narrowSymbol',
                })
                    .formatToParts(0)
                    .find((part) => part.type === 'currency')?.value ??
                currency;
        } catch {
            symbol = currency;
        }
        symbolCache.set(currency, symbol);
    }
    return symbol;
}

export const AmountInput = ({
    value,
    onChange,
    placeholder,
    disabled,
    hideSign = false,
    currency = 'EUR',
    ...inputProps
}: AmountInputProps) => {
    const parsedValue = parseFloat(value);
    const isIncome = parsedValue > 0;
    const isExpense = parsedValue < 0;
    const prefix = currencySymbol(currency);

    const onReverseValue = () => {
        if (!value) return;

        const reversedValue = parseFloat(value) * -1;
        onChange(reversedValue.toString());
    };

    // Simple version without sign toggle (for double-entry bookkeeping)
    if (hideSign) {
        return (
            <CurrencyInput
                {...inputProps}
                prefix={prefix}
                className={inputClassName}
                placeholder={placeholder}
                value={value}
                decimalScale={2}
                decimalsLimit={2}
                onValueChange={onChange}
                disabled={disabled}
            />
        );
    }

    return (
        <div className="relative">
            <Tooltip delay={100}>
                <TooltipTrigger
                    render={
                        <button
                            type="button"
                            onClick={onReverseValue}
                            className={cn(
                                'absolute left-1.5 top-1.5 flex items-center justify-center rounded-md bg-muted-foreground p-2 transition hover:bg-muted-foreground/80',
                                isIncome && 'bg-positive hover:bg-positive/90',
                                isExpense && 'bg-negative hover:bg-negative/90',
                            )}
                        />
                    }
                >
                    {!parsedValue && (
                        <Info className="size-3 text-background" />
                    )}
                    {isIncome && (
                        <PlusCircle className="size-3 text-positive-foreground" />
                    )}
                    {isExpense && (
                        <MinusCircle className="size-3 text-negative-foreground" />
                    )}
                </TooltipTrigger>

                <TooltipContent>
                    Use [+] for income and [-] for expenses
                </TooltipContent>
            </Tooltip>

            <CurrencyInput
                {...inputProps}
                prefix={prefix}
                className={cn(inputClassName, 'pl-10')}
                placeholder={placeholder}
                value={value}
                decimalScale={2}
                decimalsLimit={2}
                onValueChange={onChange}
                disabled={disabled}
            />

            <p className="mt-2 text-xs text-muted-foreground">
                {isIncome && 'This will count as an income.'}
                {isExpense && 'This will count as an expense.'}
            </p>
        </div>
    );
};
