'use client';

import {
    CheckboxIndicator,
    Checkbox as CheckboxPrimitive,
} from '@ui-sdk/react/checkbox';
import { Check, Minus } from 'lucide-react';
import type * as React from 'react';

import { cn } from '@/lib/utils';

type CheckboxProps = Omit<
    React.ComponentProps<typeof CheckboxPrimitive>,
    'className'
> & {
    className?: string;
};

function Checkbox({ className, ...props }: CheckboxProps) {
    return (
        <CheckboxPrimitive
            className={cn(
                'peer size-4 shrink-0 rounded-sm border border-primary ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50 data-[checked]:bg-primary data-[checked]:text-primary-foreground data-[indeterminate]:bg-primary data-[indeterminate]:text-primary-foreground',
                className,
            )}
            {...props}
        >
            <CheckboxIndicator className="flex items-center justify-center text-current">
                {(state) =>
                    state.indeterminate ? (
                        <Minus aria-hidden="true" className="size-4" />
                    ) : (
                        <Check aria-hidden="true" className="size-4" />
                    )
                }
            </CheckboxIndicator>
        </CheckboxPrimitive>
    );
}

export { Checkbox, type CheckboxProps };
