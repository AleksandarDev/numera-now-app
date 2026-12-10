import { Card, CardContent, CardHeader } from '@signalco/ui-primitives/Card';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

type CardSkeletonProps = {
    /** Number of placeholder rows in the body. */
    rows?: number;
    className?: string;
};

/** Placeholder for a card while its data loads. */
export function CardSkeleton({ rows = 3, className }: CardSkeletonProps) {
    return (
        <Card className={className} aria-busy="true">
            <span className="sr-only">Loading…</span>
            <CardHeader>
                <Skeleton className="h-6 w-32" />
                <Skeleton className="h-4 w-48" />
            </CardHeader>
            <CardContent className="space-y-2">
                {Array.from({ length: rows }, (_, index) => (
                    <Skeleton
                        // biome-ignore lint/suspicious/noArrayIndexKey: static placeholder rows
                        key={index}
                        className={cn('h-5', index % 2 ? 'w-2/3' : 'w-full')}
                    />
                ))}
            </CardContent>
        </Card>
    );
}
