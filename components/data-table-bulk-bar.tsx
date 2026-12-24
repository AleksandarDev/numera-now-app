'use client';

import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';

/**
 * Floats at the bottom of the screen while rows are selected, above the
 * mobile tab bar, and holds the actions for the selection.
 */
export function DataTableBulkBar({
    count,
    elsewhere = 0,
    onClear,
    children,
}: {
    count: number;
    /** How many of them are on other pages, out of sight. */
    elsewhere?: number;
    onClear: () => void;
    children?: ReactNode;
}) {
    return (
        <div className="pointer-events-none sticky bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-30 mt-3 flex justify-center lg:bottom-6">
            <div
                role="toolbar"
                aria-label="Selected rows"
                className="pointer-events-auto flex max-w-full animate-in fade-in-0 slide-in-from-bottom-2 items-center gap-1 rounded-lg border bg-popover p-1.5 pl-3 text-popover-foreground shadow-lg"
            >
                <span className="whitespace-nowrap text-sm font-medium tabular-nums">
                    {count} selected
                    {elsewhere > 0 && (
                        <span className="sr-only font-normal text-muted-foreground md:not-sr-only">
                            {elsewhere === 1
                                ? ' · 1 on another page'
                                : ` · ${elsewhere} on other pages`}
                        </span>
                    )}
                </span>
                <Button
                    variant="ghost"
                    size="xs"
                    onClick={onClear}
                    aria-label="Clear selection"
                    className="text-muted-foreground"
                >
                    <X aria-hidden="true" className="size-3.5" />
                </Button>
                {children && (
                    <>
                        <span
                            aria-hidden="true"
                            className="mx-1 h-5 w-px bg-border"
                        />
                        <div className="flex items-center gap-1">
                            {children}
                        </div>
                    </>
                )}
            </div>
        </div>
    );
}
