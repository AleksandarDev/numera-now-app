'use client';

import { Button } from '@signalco/ui-primitives/Button';
import { AlertTriangle } from 'lucide-react';
import { useEffect } from 'react';
import { PageShell } from '@/components/shell/page-shell';

export default function DashboardError({
    error,
    reset,
}: {
    error: Error & { digest?: string };
    reset: () => void;
}) {
    useEffect(() => {
        console.error(error);
    }, [error]);

    return (
        <PageShell>
            <div
                role="alert"
                className="flex flex-col items-center gap-3 rounded-lg border bg-card px-6 py-16 text-center shadow-sm"
            >
                <AlertTriangle
                    className="size-8 text-destructive"
                    aria-hidden="true"
                />
                <h1 className="text-lg font-semibold">Something went wrong</h1>
                <p className="max-w-md text-sm text-muted-foreground">
                    This page couldn&apos;t load. Try again, and if it keeps
                    happening, reload the app.
                </p>
                {error.digest && (
                    <p className="font-mono text-xs text-muted-foreground">
                        Reference: {error.digest}
                    </p>
                )}
                <Button variant="solid" onClick={reset}>
                    Try again
                </Button>
            </div>
        </PageShell>
    );
}
