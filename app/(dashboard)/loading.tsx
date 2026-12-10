import { PageShell } from '@/components/shell/page-shell';
import { Skeleton } from '@/components/ui/skeleton';

export default function DashboardLoading() {
    return (
        <PageShell aria-busy="true">
            <span className="sr-only">Loading…</span>
            <div className="space-y-2">
                <Skeleton className="h-8 w-48" />
                <Skeleton className="h-4 w-72" />
            </div>
            <div className="rounded-lg border bg-card p-4 shadow-sm">
                <div className="space-y-3">
                    <Skeleton className="h-10 w-full max-w-sm" />
                    {Array.from({ length: 8 }, (_, index) => (
                        <Skeleton
                            // biome-ignore lint/suspicious/noArrayIndexKey: static placeholder rows
                            key={index}
                            className="h-10 w-full"
                        />
                    ))}
                </div>
            </div>
        </PageShell>
    );
}
