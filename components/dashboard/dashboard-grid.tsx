'use client';

import {
    type Announcements,
    closestCenter,
    DndContext,
    type DragEndEvent,
    KeyboardSensor,
    PointerSensor,
    useSensor,
    useSensors,
} from '@dnd-kit/core';
import {
    arrayMove,
    rectSortingStrategy,
    SortableContext,
    sortableKeyboardCoordinates,
} from '@dnd-kit/sortable';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { getWidgetLabel } from '@/lib/widgets/registry';
import { useDashboardStore } from '@/lib/widgets/store';
import type { WidgetConfig } from '@/lib/widgets/types';
import { widgetElementId } from './add-widget-dialog';
import { DraggableWidget } from './draggable-widget';

const COL_SPAN_CLASSES: Record<number, string> = {
    1: '',
    2: 'md:col-span-2 xl:col-span-2',
    3: 'md:col-span-2 xl:col-span-3',
    4: 'md:col-span-2 xl:col-span-4',
};

// Four columns only from xl: between lg and xl the sidebar leaves too little
// room, and the cards would cut off their labels.
const GRID_CLASSES =
    'mb-8 grid grid-flow-row-dense grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-4';

const screenReaderInstructions = {
    draggable:
        'To move a widget, press Space or Enter, use the arrow keys to move it, then press Space or Enter again to drop it. Escape cancels.',
};

/** What screen readers hear while a widget moves: names and places, not ids. */
const buildAnnouncements = (widgets: WidgetConfig[]): Announcements => {
    const nameOf = (id: string | number) => {
        const widget = widgets.find((entry) => entry.id === id);
        return widget ? getWidgetLabel(widget) : 'Widget';
    };
    const placeOf = (id: string | number) =>
        `place ${widgets.findIndex((entry) => entry.id === id) + 1} of ${widgets.length}`;

    return {
        onDragStart: ({ active }) =>
            `Picked up ${nameOf(active.id)}, at ${placeOf(active.id)}.`,
        onDragOver: ({ active, over }) =>
            over
                ? `${nameOf(active.id)} is over ${placeOf(over.id)}.`
                : `${nameOf(active.id)} is outside the dashboard.`,
        onDragEnd: ({ active, over }) =>
            over
                ? `${nameOf(active.id)} dropped at ${placeOf(over.id)}.`
                : `${nameOf(active.id)} dropped where it was.`,
        onDragCancel: ({ active }) =>
            `Move cancelled. ${nameOf(active.id)} is back at ${placeOf(active.id)}.`,
    };
};

/**
 * Stands in for the dashboard until the saved layout arrives, so the
 * default layout never flashes first.
 */
function DashboardGridSkeleton() {
    const cells = [
        { key: 'kpi-1', className: 'h-[220px]' },
        { key: 'kpi-2', className: 'h-[220px]' },
        { key: 'kpi-3', className: 'h-[220px]' },
        { key: 'kpi-4', className: 'h-[220px]' },
        { key: 'wide', className: 'h-[440px] md:col-span-2 xl:col-span-3' },
        { key: 'side', className: 'h-[440px]' },
    ];
    return (
        <div className={GRID_CLASSES} aria-busy="true">
            {cells.map((cell) => (
                <Skeleton
                    key={cell.key}
                    className={cn('rounded-xl', cell.className)}
                />
            ))}
            <span className="sr-only">Loading dashboard</span>
        </div>
    );
}

export function DashboardGrid() {
    const widgets = useDashboardStore((state) => state.widgets);
    const reorderWidgets = useDashboardStore((state) => state.reorderWidgets);
    const isEditMode = useDashboardStore((state) => state.isEditMode);
    const isInitialized = useDashboardStore((state) => state.isInitialized);

    const sensors = useSensors(
        useSensor(PointerSensor, {
            activationConstraint: {
                distance: 8,
            },
        }),
        useSensor(KeyboardSensor, {
            coordinateGetter: sortableKeyboardCoordinates,
        }),
    );

    function handleDragEnd(event: DragEndEvent) {
        const { active, over } = event;

        if (over && active.id !== over.id) {
            const oldIndex = widgets.findIndex(
                (widget) => widget.id === active.id,
            );
            const newIndex = widgets.findIndex(
                (widget) => widget.id === over.id,
            );

            reorderWidgets(arrayMove(widgets, oldIndex, newIndex));
        }
    }

    if (!isInitialized) {
        return <DashboardGridSkeleton />;
    }

    return (
        <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragEnd={handleDragEnd}
            accessibility={{
                announcements: buildAnnouncements(widgets),
                screenReaderInstructions,
            }}
        >
            <SortableContext
                items={widgets.map((w) => w.id)}
                strategy={rectSortingStrategy}
                disabled={!isEditMode}
            >
                <div className={GRID_CLASSES}>
                    {widgets.map((widget) => (
                        <div
                            key={widget.id}
                            id={widgetElementId(widget.id)}
                            className={cn(
                                'col-span-1 min-w-0 scroll-mt-20',
                                COL_SPAN_CLASSES[widget.colSpan ?? 1],
                            )}
                        >
                            <DraggableWidget widget={widget} />
                        </div>
                    ))}
                </div>
            </SortableContext>
        </DndContext>
    );
}
