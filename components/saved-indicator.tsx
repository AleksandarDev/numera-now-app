'use client';

import { Check, Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { cn } from '@/lib/utils';

/** How long "Saved" stays after a save finishes. */
const SAVED_VISIBLE_MS = 2500;

type SaveState = {
    isPending: boolean;
    isSuccess: boolean;
    /** Changes with every save; from useMutation. */
    submittedAt: number;
};

/**
 * A quiet "Saving…" / "Saved" next to settings that save on change, in
 * place of a toast for every toggle. Errors still toast.
 */
export function SavedIndicator({
    mutation,
    className,
}: {
    mutation: SaveState;
    className?: string;
}) {
    const { isPending, isSuccess, submittedAt } = mutation;
    const [showSaved, setShowSaved] = useState(false);

    useEffect(() => {
        if (!isSuccess || !submittedAt) return;
        setShowSaved(true);
        const timer = setTimeout(() => setShowSaved(false), SAVED_VISIBLE_MS);
        return () => clearTimeout(timer);
    }, [isSuccess, submittedAt]);

    return (
        <span
            aria-live="polite"
            className={cn(
                'inline-flex items-center gap-1 text-xs font-normal text-muted-foreground',
                className,
            )}
        >
            {isPending ? (
                <>
                    <Loader2
                        className="size-3 animate-spin"
                        aria-hidden="true"
                    />
                    Saving…
                </>
            ) : showSaved ? (
                <>
                    <Check
                        className="size-3 text-positive"
                        aria-hidden="true"
                    />
                    Saved
                </>
            ) : null}
        </span>
    );
}
