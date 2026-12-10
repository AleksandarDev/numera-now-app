import {
    Card,
    CardContent,
    CardHeader,
    CardTitle,
} from '@signalco/ui-primitives/Card';
import { Loader2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { EmptyState } from '@/components/empty-state';
import { cn } from '@/lib/utils';

type ChartCardProps = {
    title: ReactNode;
    /** Controls in the header, such as a chart type picker. */
    actions?: ReactNode;
    loading?: boolean;
    empty?: boolean;
    emptyTitle?: ReactNode;
    children?: ReactNode;
    className?: string;
    /** Body height; charts size themselves to it. */
    bodyClassName?: string;
};

/** A card that frames one chart, with loading and empty states. */
export function ChartCard({
    title,
    actions,
    loading = false,
    empty = false,
    emptyTitle = 'No data for this period',
    children,
    className,
    bodyClassName,
}: ChartCardProps) {
    return (
        <Card className={className}>
            <CardHeader className="flex flex-col gap-2 space-y-0 lg:flex-row lg:items-center lg:justify-between">
                <CardTitle>{title}</CardTitle>
                {actions}
            </CardHeader>
            <CardContent>
                <div className={cn('h-[350px] w-full', bodyClassName)}>
                    {loading ? (
                        <div
                            className="flex h-full items-center justify-center"
                            aria-busy="true"
                        >
                            <Loader2
                                className="size-6 animate-spin text-muted-foreground"
                                aria-hidden="true"
                            />
                            <span className="sr-only">Loading chart</span>
                        </div>
                    ) : empty ? (
                        <EmptyState className="h-full" title={emptyTitle} />
                    ) : (
                        children
                    )}
                </div>
            </CardContent>
        </Card>
    );
}
