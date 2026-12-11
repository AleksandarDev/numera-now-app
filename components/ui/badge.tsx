import { cva, type VariantProps } from 'class-variance-authority';
import type * as React from 'react';

import { cn } from '@/lib/utils';

const badgeVariants = cva(
    'inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2',
    {
        variants: {
            variant: {
                default:
                    'border-transparent bg-primary text-primary-foreground hover:bg-primary/80',
                secondary:
                    'border-transparent bg-secondary text-secondary-foreground hover:bg-secondary/80',
                destructive:
                    'border-transparent bg-destructive/10 text-destructive',
                outline: 'text-foreground',
                /** @deprecated use `info` */
                primary: 'border-info/20 bg-info-soft text-info',
                neutral: 'border-border bg-muted text-muted-foreground',
                positive: 'border-positive/20 bg-positive-soft text-positive',
                negative: 'border-negative/20 bg-negative-soft text-negative',
                warning: 'border-warning/20 bg-warning-soft text-warning',
                info: 'border-info/20 bg-info-soft text-info',
            },
        },
        defaultVariants: {
            variant: 'default',
        },
    },
);

type BadgeProps = React.ComponentProps<'div'> &
    VariantProps<typeof badgeVariants>;

function Badge({ className, variant, ...props }: BadgeProps) {
    return (
        <div
            data-slot="badge"
            className={cn(badgeVariants({ variant }), className)}
            {...props}
        />
    );
}

export { Badge, type BadgeProps, badgeVariants };
