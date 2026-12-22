'use client';

import { create } from 'zustand';
import { createDefaultWidgets, createWidgetInstance } from './registry';
import type { DashboardLayout, WidgetConfig, WidgetType } from './types';

interface DashboardStore extends DashboardLayout {
    addWidget: (type: WidgetType) => WidgetConfig;
    removeWidget: (id: string) => void;
    updateWidget: (id: string, config: Partial<WidgetConfig>) => void;
    reorderWidgets: (newOrder: WidgetConfig[]) => void;
    resetToDefault: () => void;
    setWidgets: (widgets: WidgetConfig[]) => void;
    /** False until the saved layout (or the default, for a new user) is in. */
    isInitialized: boolean;
    setInitialized: (initialized: boolean) => void;
    isEditMode: boolean;
    setEditMode: (isEditMode: boolean) => void;
    toggleEditMode: () => void;
}

/**
 * Dashboard store for managing widget layout and configuration
 * Note: This store no longer uses localStorage. State is synced with the database
 * via the DashboardSync component.
 */
export const useDashboardStore = create<DashboardStore>()((set) => ({
    widgets: createDefaultWidgets(),
    isInitialized: false,
    isEditMode: false,

    setWidgets: (widgets) =>
        set({
            widgets,
        }),

    setEditMode: (isEditMode) => set({ isEditMode }),

    toggleEditMode: () =>
        set((state) => ({
            isEditMode: !state.isEditMode,
        })),

    setInitialized: (initialized) =>
        set({
            isInitialized: initialized,
        }),

    addWidget: (type) => {
        const widget = createWidgetInstance(type);
        set((state) => ({
            widgets: [...state.widgets, widget],
        }));
        return widget;
    },

    removeWidget: (id) =>
        set((state) => ({
            widgets: state.widgets.filter((widget) => widget.id !== id),
        })),

    updateWidget: (id, config) =>
        set((state) => ({
            widgets: state.widgets.map((widget) =>
                widget.id === id ? { ...widget, ...config } : widget,
            ) as WidgetConfig[],
        })),

    reorderWidgets: (newOrder) =>
        set({
            widgets: newOrder,
        }),

    resetToDefault: () =>
        set({
            widgets: createDefaultWidgets(),
        }),
}));
