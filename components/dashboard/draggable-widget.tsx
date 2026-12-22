'use client';

import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { GripVertical, Settings2, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { getWidgetDefinition, getWidgetLabel } from '@/lib/widgets/registry';
import { useDashboardStore } from '@/lib/widgets/store';
import type { WidgetConfig } from '@/lib/widgets/types';
import { WidgetConfigDialog } from './widget-config-dialog';

/** How long Undo stays on screen, as for deletes. */
const UNDO_DURATION = 8000;

interface DraggableWidgetProps {
    widget: WidgetConfig;
}

export function DraggableWidget({ widget }: DraggableWidgetProps) {
    const [isConfigOpen, setIsConfigOpen] = useState(false);
    const isEditMode = useDashboardStore((state) => state.isEditMode);
    const removeWidget = useDashboardStore((state) => state.removeWidget);
    const setWidgets = useDashboardStore((state) => state.setWidgets);
    const definition = getWidgetDefinition(widget.type);
    const label = getWidgetLabel(widget);

    const {
        attributes,
        listeners,
        setNodeRef,
        setActivatorNodeRef,
        transform,
        transition,
        isDragging,
    } = useSortable({
        id: widget.id,
        disabled: !isEditMode,
    });

    const style = {
        transform: CSS.Translate.toString(transform),
        transition,
    };

    if (!definition) {
        return null;
    }

    const WidgetComponent = definition.component;

    // Removes at once and offers Undo, which puts it back where it was.
    const remove = () => {
        const index = useDashboardStore
            .getState()
            .widgets.findIndex((entry) => entry.id === widget.id);
        removeWidget(widget.id);
        toast.success(`${label} removed`, {
            duration: UNDO_DURATION,
            action: {
                label: 'Undo',
                onClick: () => {
                    const current = useDashboardStore.getState().widgets;
                    if (current.some((entry) => entry.id === widget.id)) {
                        return;
                    }
                    const next = [...current];
                    next.splice(Math.max(0, index), 0, widget);
                    setWidgets(next);
                },
            },
        });
    };

    return (
        <>
            <div
                ref={setNodeRef}
                style={style}
                className={cn(
                    'flex h-full flex-col',
                    isEditMode &&
                        'gap-2 rounded-xl border border-dashed border-border bg-muted/30 p-2',
                    isDragging && 'relative z-50 opacity-60 shadow-lg',
                )}
            >
                {isEditMode && (
                    <div className="flex items-center justify-between gap-1">
                        <Button
                            ref={setActivatorNodeRef}
                            variant="ghost"
                            size="sm"
                            className="min-w-0 cursor-grab touch-none justify-start px-2 active:cursor-grabbing"
                            aria-label={`Move ${label}`}
                            {...attributes}
                            {...listeners}
                        >
                            <GripVertical
                                aria-hidden="true"
                                className="size-4 text-muted-foreground"
                            />
                            <span className="truncate text-xs">{label}</span>
                        </Button>
                        <div className="flex shrink-0 items-center gap-1">
                            <Button
                                variant="ghost"
                                size="sm"
                                className="px-2"
                                aria-label={`Configure ${label}`}
                                onClick={() => setIsConfigOpen(true)}
                            >
                                <Settings2
                                    aria-hidden="true"
                                    className="size-4"
                                />
                                Configure
                            </Button>
                            <Button
                                variant="ghost"
                                size="sm"
                                className="px-2 text-destructive hover:text-destructive"
                                aria-label={`Remove ${label}`}
                                onClick={remove}
                            >
                                <Trash2 aria-hidden="true" className="size-4" />
                                Remove
                            </Button>
                        </div>
                    </div>
                )}

                {/* While editing, the widget itself is a picture: no links or
                    buttons inside it take clicks or focus. */}
                <div className="min-h-0 flex-1 [&>*]:h-full" inert={isEditMode}>
                    <WidgetComponent config={widget} />
                </div>
            </div>

            <WidgetConfigDialog
                widget={widget}
                open={isConfigOpen}
                onOpenChange={setIsConfigOpen}
            />
        </>
    );
}
