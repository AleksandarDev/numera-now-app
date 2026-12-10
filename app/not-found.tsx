import { FileQuestion } from 'lucide-react';
import Link from 'next/link';
import { Logomark } from '@/components/shell/logo';

export default function NotFound() {
    return (
        <main className="flex min-h-dvh flex-col items-center justify-center gap-6 bg-muted/40 px-4">
            <Logomark />
            <div className="flex w-full max-w-md flex-col items-center gap-3 rounded-lg border bg-card px-6 py-12 text-center shadow-sm">
                <FileQuestion
                    className="size-8 text-muted-foreground"
                    aria-hidden="true"
                />
                <h1 className="text-lg font-semibold">Page not found</h1>
                <p className="text-sm text-muted-foreground">
                    This page doesn&apos;t exist or was moved.
                </p>
                <Link
                    href="/"
                    className="text-sm font-medium underline underline-offset-4 hover:text-foreground"
                >
                    Go to Overview
                </Link>
            </div>
        </main>
    );
}
