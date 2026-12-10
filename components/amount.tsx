import type { HTMLAttributes } from 'react';
import { cn, formatCurrency } from '@/lib/utils';

type AmountTone =
    /** Green when above zero, red when below. */
    | 'auto'
    /** Only negative amounts are coloured. */
    | 'negative'
    /** Inherit the surrounding colour. */
    | 'none';

type AmountProps = Omit<HTMLAttributes<HTMLSpanElement>, 'children'> & {
    /** Amount in currency units (not milliunits). */
    value: number;
    tone?: AmountTone;
    /** Show "+" on positive amounts. */
    showPlus?: boolean;
    /** Render as a tinted pill, as in the transactions table. */
    pill?: boolean;
};

const textTone = {
    positive: 'text-positive',
    negative: 'text-negative',
} as const;

const pillTone = {
    positive: 'bg-positive-soft text-positive',
    negative: 'bg-negative-soft text-negative',
    info: 'bg-info-soft text-info',
    neutral: 'bg-muted text-muted-foreground',
} as const;

/**
 * A formatted money amount with tabular figures, never wrapped across lines.
 */
export function Amount({
    value,
    tone = 'auto',
    showPlus = false,
    pill = false,
    className,
    ...props
}: AmountProps) {
    const sign = value < 0 ? 'negative' : value > 0 ? 'positive' : 'zero';
    const color =
        tone === 'none' || sign === 'zero'
            ? null
            : sign === 'negative'
              ? 'negative'
              : tone === 'auto'
                ? 'positive'
                : null;

    return (
        <span
            {...props}
            className={cn(
                'whitespace-nowrap tabular-nums',
                pill
                    ? [
                          'inline-flex items-center rounded-full px-3 py-1.5 text-sm font-semibold',
                          pillTone[
                              color ?? (sign === 'zero' ? 'neutral' : 'info')
                          ],
                      ]
                    : color && textTone[color],
                className,
            )}
        >
            {formatCurrency(value, {
                signDisplay: showPlus ? 'exceptZero' : 'auto',
            })}
        </span>
    );
}
