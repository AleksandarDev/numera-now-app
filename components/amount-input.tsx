import { Info, MinusCircle, PlusCircle } from 'lucide-react';
import CurrencyInput from 'react-currency-input-field';

import {
    Tooltip,
    TooltipContent,
    TooltipProvider,
    TooltipTrigger,
} from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

type AmountInputProps = {
    value: string;
    onChange: (value: string | undefined) => void;
    placeholder?: string;
    disabled?: boolean;
    hideSign?: boolean;
};

export const AmountInput = ({
    value,
    onChange,
    placeholder,
    disabled,
    hideSign = false,
}: AmountInputProps) => {
    const parsedValue = parseFloat(value);
    const isIncome = parsedValue > 0;
    const isExpense = parsedValue < 0;

    const onReverseValue = () => {
        if (!value) return;

        const reversedValue = parseFloat(value) * -1;
        onChange(reversedValue.toString());
    };

    // Simple version without sign toggle (for double-entry bookkeeping)
    if (hideSign) {
        return (
            <CurrencyInput
                prefix="€"
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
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
            <TooltipProvider>
                <Tooltip delayDuration={100}>
                    <TooltipTrigger asChild>
                        <button
                            type="button"
                            onClick={onReverseValue}
                            className={cn(
                                'absolute left-1.5 top-1.5 flex items-center justify-center rounded-md bg-muted-foreground p-2 transition hover:bg-muted-foreground/80',
                                isIncome && 'bg-positive hover:bg-positive/90',
                                isExpense && 'bg-negative hover:bg-negative/90',
                            )}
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
                        </button>
                    </TooltipTrigger>

                    <TooltipContent>
                        Use [+] for income and [-] for expenses
                    </TooltipContent>
                </Tooltip>
            </TooltipProvider>

            <CurrencyInput
                prefix="€"
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 pl-10 text-sm ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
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
