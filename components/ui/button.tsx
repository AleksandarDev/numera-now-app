'use client';

import { Button as ButtonPrimitive } from '@ui-sdk/react/button';
import { cva, type VariantProps } from 'class-variance-authority';
import { Loader2 } from 'lucide-react';
import type * as React from 'react';

import { cn } from '@/lib/utils';

const buttonVariants = cva(
    'cursor-default inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium ring-offset-background transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 data-[disabled]:pointer-events-none data-[disabled]:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0',
    {
        variants: {
            variant: {
                yellow: 'bg-warning text-warning-foreground',
                default:
                    'bg-primary text-primary-foreground hover:bg-primary/90',
                destructive:
                    'bg-destructive text-destructive-foreground hover:bg-destructive/90',
                outline:
                    'border border-input bg-background hover:bg-accent hover:text-accent-foreground',
                secondary:
                    'bg-secondary text-secondary-foreground hover:bg-secondary/80',
                ghost: 'hover:bg-accent hover:text-accent-foreground',
                link: 'text-primary underline-offset-4 hover:underline',
            },
            size: {
                default: 'h-10 px-4 py-2',
                xs: 'h-7 gap-1 rounded-md px-2 text-xs',
                sm: 'h-9 rounded-md px-3',
                lg: 'h-11 rounded-md px-8',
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
                            className="size-4 animate-spin"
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
