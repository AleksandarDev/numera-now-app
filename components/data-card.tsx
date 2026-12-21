import { cva, type VariantProps } from 'class-variance-authority';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { cn, formatCurrency, formatPercentage } from '@/lib/utils';

const boxVariant = cva('shrink-0 rounded-md p-3', {
    variants: {
        variant: {
            default: 'bg-info-soft',
            success: 'bg-positive-soft',
            danger: 'bg-negative-soft',
            warning: 'bg-warning-soft',
        },
    },
    defaultVariants: {
        variant: 'default',
    },
});

const iconVariant = cva('size-6', {
    variants: {
        variant: {
            default: 'text-info',
            success: 'text-positive',
            danger: 'text-negative',
            warning: 'text-warning',
        },
    },
    defaultVariants: {
        variant: 'default',
    },
});

type BoxVariants = VariantProps<typeof boxVariant>;
type IconVariants = VariantProps<typeof iconVariant>;

type DataCardProps = BoxVariants &
    IconVariants & {
        icon: LucideIcon;
        title: string;
        value?: number;
        dateRange: string;
        percentageChange?: number;
        /** Set to false for metrics where an increase is bad (e.g. expenses). */
        increaseIsGood?: boolean;
        /** Replaces the "% from last period" line. */
        change?: ReactNode;
        /** A small chart under the figure, such as a sparkline. */
        trend?: ReactNode;
    };

export const DataCard = ({
    title,
    value = 0,
    percentageChange = 0,
    increaseIsGood = true,
    icon: Icon,
    variant,
    dateRange,
    change,
    trend,
}: DataCardProps) => {
    const isImprovement = increaseIsGood
        ? percentageChange > 0
        : percentageChange < 0;
    const isDecline = increaseIsGood
        ? percentageChange < 0
        : percentageChange > 0;

    return (
        <Card className="h-full">
            <CardHeader className="flex flex-row items-center justify-between gap-x-4">
                <div className="space-y-2">
                    <CardTitle>{title}</CardTitle>

                    <p className="line-clamp-1 text-sm text-secondary-foreground">
                        {dateRange}
                    </p>
                </div>

                <div className={cn(boxVariant({ variant }))}>
                    <Icon
                        aria-hidden="true"
                        className={cn(iconVariant({ variant }))}
                    />
                </div>
            </CardHeader>

            <CardContent>
                <p className="mb-2 line-clamp-1 break-all text-2xl font-bold tabular-nums">
                    {formatCurrency(value)}
                </p>

                {change ?? (
                    <p
                        className={cn(
                            'line-clamp-1 text-sm text-muted-foreground',
                            isImprovement && 'text-positive',
                            isDecline && 'text-negative',
                        )}
                    >
                        {formatPercentage(percentageChange, {
                            addPrefix: true,
                        })}{' '}
                        from last period.
                    </p>
                )}
                {trend && <div className="mt-3">{trend}</div>}
            </CardContent>
        </Card>
    );
};

export const DataCardLoading = () => {
    return (
        <Card className="h-full min-h-[192px]">
            <CardHeader className="flex flex-row items-center justify-between">
                <div className="space-y-2">
                    <Skeleton className="h-6 w-24" />
                    <Skeleton className="h-6 w-40" />
                </div>

                <Skeleton className="size-12" />
            </CardHeader>

            <CardContent>
                <Skeleton className="mb-2 h-10 w-24 shrink-0" />
                <Skeleton className="h-4 w-40 shrink-0" />
            </CardContent>
        </Card>
    );
};
