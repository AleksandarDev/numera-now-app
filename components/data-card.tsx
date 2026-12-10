import {
    Card,
    CardContent,
    CardHeader,
    CardTitle,
} from '@signalco/ui-primitives/Card';
import { Typography } from '@signalco/ui-primitives/Typography';
import { cva, type VariantProps } from 'class-variance-authority';
import type { IconType } from 'react-icons';
import { Skeleton } from '@/components/ui/skeleton';
import { cn, formatCurrency, formatPercentage } from '@/lib/utils';

import { CountUp } from './count-up';

const boxVariant = cva('shrink-0 rounded-md p-3', {
    variants: {
        variant: {
            default: 'bg-blue-500/20',
            success: 'bg-emerald-500/20',
            danger: 'bg-rose-500/20',
            warning: 'bg-yellow-500/20',
        },
    },
    defaultVariants: {
        variant: 'default',
    },
});

const iconVariant = cva('size-6', {
    variants: {
        variant: {
            default: 'fill-blue-500',
            success: 'fill-emerald-500',
            danger: 'fill-rose-500',
            warning: 'fill-yellow-500',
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
        icon: IconType;
        title: string;
        value?: number;
        dateRange: string;
        percentageChange?: number;
        /** Set to false for metrics where an increase is bad (e.g. expenses). */
        increaseIsGood?: boolean;
    };

export const DataCard = ({
    title,
    value = 0,
    percentageChange = 0,
    increaseIsGood = true,
    icon: Icon,
    variant,
    dateRange,
}: DataCardProps) => {
    const isImprovement = increaseIsGood
        ? percentageChange > 0
        : percentageChange < 0;
    const isDecline = increaseIsGood
        ? percentageChange < 0
        : percentageChange > 0;

    return (
        <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-x-4">
                <div className="space-y-2">
                    <CardTitle>{title}</CardTitle>

                    <Typography level="body2" className="line-clamp-1">
                        {dateRange}
                    </Typography>
                </div>

                <div className={cn(boxVariant({ variant }))}>
                    <Icon className={cn(iconVariant({ variant }))} />
                </div>
            </CardHeader>

            <CardContent>
                <h1 className="mb-2 line-clamp-1 break-all text-2xl font-bold">
                    <CountUp
                        preserveValue
                        start={0}
                        end={value}
                        decimals={2}
                        decimalPlaces={2}
                        formattingFn={formatCurrency}
                    />
                </h1>

                <p
                    className={cn(
                        'line-clamp-1 text-sm text-muted-foreground',
                        isImprovement && 'text-emerald-600',
                        isDecline && 'text-rose-600',
                    )}
                >
                    {formatPercentage(percentageChange, { addPrefix: true })}{' '}
                    from last period.
                </p>
            </CardContent>
        </Card>
    );
};

export const DataCardLoading = () => {
    return (
        <Card className="h-[192px]">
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
