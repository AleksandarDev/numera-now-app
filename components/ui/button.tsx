'use client';

import { Button as ButtonPrimitive } from '@ui-sdk/react/button';
import { cva, type VariantProps } from 'class-variance-authority';
import { Loader2 } from 'lucide-react';
import type * as React from 'react';

import { cn } from '@/lib/utils';

// The variants keep the look the app's buttons have always had: a tinted
// `secondary`, an `outline` without its own fill (so it sits on cards in dark
// mode), a tight gap between icon and label, and labels that may wrap on
// narrow screens.
const buttonVariants = cva(
    'cursor-default select-none inline-flex items-center justify-center gap-1 rounded-md text-sm font-medium ring-offset-background transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 data-[disabled]:pointer-events-none data-[disabled]:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0',
    {
        variants: {
            variant: {
                yellow: 'bg-warning text-warning-foreground',
                default:
                    'bg-primary text-primary-foreground hover:bg-primary/70 active:bg-primary/80',
                destructive:
                    'bg-destructive text-destructive-foreground hover:bg-destructive/90',
                outline:
                    'border border-input hover:bg-accent hover:text-accent-foreground active:bg-primary/10',
                secondary:
                    'bg-primary/15 text-primary hover:bg-primary/25 active:bg-primary/35',
                ghost: 'hover:bg-primary/10 hover:text-accent-foreground active:bg-primary/20',
                link: 'text-primary underline-offset-4 hover:underline',
            },
            size: {
                default: 'h-10 px-4 py-2',
                xs: 'h-7 gap-0.5 px-2',
                sm: 'h-9 px-3',
                lg: 'h-11 gap-2 px-6',
                icon: 'size-10',
                'icon-sm': 'size-8',
            },
        },
        defaultVariants: {
            variant: 'default',
            size: 'default',
        },
    },
);

type ButtonProps = Omit<
    React.ComponentProps<typeof ButtonPrimitive>,
    'className'
> &
    VariantProps<typeof buttonVariants> & {
        className?: string;
        /**
         * Shows a spinner before the label and blocks presses while your own
         * async work runs (a mutation, a form submit). The button stays
         * focusable and reports `aria-busy`. A Promise returned from `onClick`
         * shows the same spinner on its own, without this prop.
         */
        loading?: boolean;
    };

function Button({
    className,
    variant,
    size,
    loading = false,
    disabled,
    focusableWhenDisabled,
    children,
    ...props
}: ButtonProps) {
    const iconOnly = size === 'icon' || size === 'icon-sm';

    return (
        <ButtonPrimitive
            aria-busy={loading || undefined}
            {...props}
            disabled={disabled || loading}
            focusableWhenDisabled={focusableWhenDisabled || loading}
            className={cn(buttonVariants({ variant, size, className }))}
        >
            {(state) => {
                const content =
                    typeof children === 'function' ? children(state) : children;
                if (!loading && !state.pending) {
                    return content;
                }
                // Keep the label so the accessible name doesn't change while
                // busy; icon-only buttons swap their icon for the spinner.
                return (
                    <>
                        <Loader2
                            aria-hidden="true"
                            data-slot="spinner"
                            className={cn(
                                'size-4 animate-spin',
                                !iconOnly && 'mr-2',
                            )}
                        />
                        {iconOnly ? (
                            <span className="sr-only">{content}</span>
                        ) : (
                            content
                        )}
                    </>
                );
            }}
        </ButtonPrimitive>
    );
}

export { Button, type ButtonProps, buttonVariants };
