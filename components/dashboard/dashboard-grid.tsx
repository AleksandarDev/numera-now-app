'use client';

import {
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
import { useDashboardStore } from '@/lib/widgets/store';
import type { WidgetConfig } from '@/lib/widgets/types';
import { DraggableWidget } from './draggable-widget';

export function DashboardGrid() {
    const { widgets, reorderWidgets, isEditMode } = useDashboardStore();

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

            const newOrder = arrayMove(widgets, oldIndex, newIndex);
            reorderWidgets(newOrder);
        }
    }

    const getColSpan = (widget: WidgetConfig): number => {
        return widget.colSpan || 1;
    };

    return (
        <DndContext
            sensors={isEditMode ? sensors : []}
            collisionDetection={closestCenter}
            onDragEnd={handleDragEnd}
        >
            <SortableContext
                items={widgets.map((w) => w.id)}
                strategy={rectSortingStrategy}
            >
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 grid-flow-row-dense gap-6 mb-8">
                    {widgets.map((widget) => {
                        const colSpan = getColSpan(widget);
                        const gridColSpanClasses =
                            {
                                1: '',
                                2: 'md:col-span-2 lg:col-span-2',
                                3: 'md:col-span-2 lg:col-span-3',
                                4: 'md:col-span-2 lg:col-span-4',
                            }[colSpan] || '';

                        return (
                            <div
                                key={widget.id}
                                className={`col-span-1 ${gridColSpanClasses} min-w-0`}
                            >
                                <DraggableWidget widget={widget} />
                            </div>
                        );
                    })}
                </div>
            </SortableContext>
        </DndContext>
    );
}
