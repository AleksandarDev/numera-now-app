'use client';

import { Check, Pencil, RotateCcw } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { useDashboardStore } from '@/lib/widgets/store';
import { AddWidgetDialog } from './add-widget-dialog';

/** How long Undo stays on screen, as for deletes. */
const UNDO_DURATION = 8000;

/**
 * Shown while editing: what mode you're in and the layout actions. Reset
 * happens at once and offers Undo, like deletes elsewhere in the app.
 */
export function DashboardEditBar() {
    const isEditMode = useDashboardStore((state) => state.isEditMode);
    const setEditMode = useDashboardStore((state) => state.setEditMode);
    const resetToDefault = useDashboardStore((state) => state.resetToDefault);
    const setWidgets = useDashboardStore((state) => state.setWidgets);

    if (!isEditMode) return null;

    const reset = () => {
        const previous = useDashboardStore.getState().widgets;
        resetToDefault();
        toast.success('Dashboard reset to the default layout', {
            duration: UNDO_DURATION,
            action: {
                label: 'Undo',
                onClick: () => setWidgets(previous),
            },
        });
    };

    return (
        <section
            aria-label="Editing dashboard"
            className="sticky top-2 z-30 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border bg-background/95 px-3 py-2 shadow-sm backdrop-blur supports-[backdrop-filter]:bg-background/80"
        >
            <p className="flex flex-1 items-center gap-2 text-sm font-medium">
                <Pencil
                    aria-hidden="true"
                    className="size-4 shrink-0 text-muted-foreground"
                />
                <span className="whitespace-nowrap">Editing dashboard</span>
                <span className="hidden text-muted-foreground xl:inline">
                    · Drag widgets by their handle to move them
                </span>
            </p>
            <div className="flex flex-wrap items-center gap-2">
                <AddWidgetDialog />
                <Button variant="ghost" size="sm" onClick={reset}>
                    <RotateCcw aria-hidden="true" className="size-4" />
                    Reset
                </Button>
                <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setEditMode(false)}
                >
                    <Check aria-hidden="true" className="size-4" />
                    Done
                </Button>
            </div>
        </section>
    );
}
