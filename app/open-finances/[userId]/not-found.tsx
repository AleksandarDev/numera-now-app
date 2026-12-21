import { LockIcon } from 'lucide-react';

/** A page that's off, or never existed: visitors can't tell which. */
export default function OpenFinancesNotFound() {
    return (
        <main className="flex min-h-dvh items-center justify-center p-4">
            <div className="max-w-md space-y-3 p-8 text-center">
                <LockIcon
                    className="mx-auto size-10 text-muted-foreground"
                    aria-hidden="true"
                />
                <h1 className="text-2xl font-bold text-foreground">
                    Not available
                </h1>
                <p className="text-muted-foreground">
                    This page isn&apos;t public.
                </p>
            </div>
        </main>
    );
}
