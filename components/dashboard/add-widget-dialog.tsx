'use client';

import { Plus } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
} from '@/components/ui/dialog';
import { getAvailableWidgets } from '@/lib/widgets/registry';
import { useDashboardStore } from '@/lib/widgets/store';
import type { WidgetType } from '@/lib/widgets/types';

/** The DOM id of a widget's grid cell, to bring a new one into view. */
export const widgetElementId = (id: string) => `dashboard-widget-${id}`;

export function AddWidgetDialog() {
    const [open, setOpen] = useState(false);
    const addWidget = useDashboardStore((state) => state.addWidget);
    const availableWidgets = getAvailableWidgets();

    const handleAddWidget = (type: WidgetType) => {
        const widget = addWidget(type);
        setOpen(false);
        // New widgets go last; show where it landed.
        requestAnimationFrame(() => {
            document
                .getElementById(widgetElementId(widget.id))
                ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        });
    };

    return (
        <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger render={<Button variant="outline" size="sm" />}>
                <Plus aria-hidden="true" className="size-4" />
                Add widget
            </DialogTrigger>
            <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-[720px]">
                <DialogHeader>
                    <DialogTitle>Add widget</DialogTitle>
                    <DialogDescription>
                        It’s added at the end of your dashboard; drag it into
                        place.
                    </DialogDescription>
                </DialogHeader>

                <ul className="grid gap-3 sm:grid-cols-2">
                    {availableWidgets.map((widget) => {
                        const Preview = widget.preview;
                        return (
                            <li key={widget.type}>
                                <button
                                    type="button"
                                    onClick={() => handleAddWidget(widget.type)}
                                    className="flex h-full w-full flex-col gap-3 rounded-lg border p-3 text-left transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                >
                                    <Preview />
                                    <span className="space-y-1">
                                        <span className="flex items-center justify-between gap-2 font-medium">
                                            {widget.name}
                                            <Plus
                                                aria-hidden="true"
                                                className="size-4 shrink-0 text-muted-foreground"
                                            />
                                        </span>
                                        <span className="block text-sm text-muted-foreground">
                                            {widget.description}
                                        </span>
                                    </span>
                                </button>
                            </li>
                        );
                    })}
                </ul>
            </DialogContent>
        </Dialog>
    );
}
