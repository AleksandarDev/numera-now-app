'use client';

import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';

export type FilterChip = {
    id: string;
    /** What the filter shows, e.g. `Customer: Acme`. */
    label: string;
    onRemove: () => void;
};

/** The active filters as removable chips, with "Clear all" when there are several. */
export function FilterChips({
    chips,
    onClearAll,
}: {
    chips: FilterChip[];
    onClearAll: () => void;
}) {
    if (chips.length === 0) return null;

    return (
        <ul className="flex flex-wrap items-center gap-2" aria-label="Filters">
            {chips.map((chip) => (
                <li
                    key={chip.id}
                    className="inline-flex max-w-full items-center gap-1 rounded-full border bg-muted/50 py-0.5 pl-2.5 pr-0.5 text-sm"
                >
                    <span className="truncate">{chip.label}</span>
                    <button
                        type="button"
                        onClick={chip.onRemove}
                        aria-label={`Remove filter ${chip.label}`}
                        className="rounded-full p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                        <X aria-hidden="true" className="size-3" />
                    </button>
                </li>
            ))}
            {chips.length > 1 && (
                <li>
                    <Button
                        variant="ghost"
                        size="xs"
                        onClick={onClearAll}
                        className="text-muted-foreground"
                    >
                        Clear all
                    </Button>
                </li>
            )}
        </ul>
    );
}
