'use client';

import { useEffect, useRef } from 'react';
import {
    useGetDashboardLayout,
    useUpdateDashboardLayout,
} from '@/features/dashboard/api';
import { useDashboardStore } from '@/lib/widgets/store';

/**
 * DashboardSync component handles synchronization between the dashboard store
 * and the database. It loads the layout on mount and saves changes to the database.
 */
export function DashboardSync() {
    const { data: dashboardData, isLoading } = useGetDashboardLayout();
    const { mutate: updateLayout } = useUpdateDashboardLayout();
    const { widgets, setWidgets, isInitialized, setInitialized, isEditMode } =
        useDashboardStore();
    const isFirstLoad = useRef(true);
    const hasSyncedFromDb = useRef(false);
    const previousWidgetsRef = useRef<string>('');

    // Load initial data from database
    useEffect(() => {
        if (!isLoading && dashboardData && isFirstLoad.current) {
            isFirstLoad.current = false;

            // If user has saved layout, use it; otherwise keep the default
            // layout already in the store. Either way, record what the
            // baseline is so later edits are detected and saved. (New users
            // get an empty list from the API and must still be able to save.)
            if (
                dashboardData.widgets &&
                Array.isArray(dashboardData.widgets) &&
                dashboardData.widgets.length > 0
            ) {
                setWidgets(dashboardData.widgets);
                previousWidgetsRef.current = JSON.stringify(
                    dashboardData.widgets,
                );
            } else {
                previousWidgetsRef.current = JSON.stringify(
                    useDashboardStore.getState().widgets,
                );
            }
            hasSyncedFromDb.current = true;

            setInitialized(true);
        }
    }, [isLoading, dashboardData, setWidgets, setInitialized]);

    // Sync changes to database. Debounced while editing; flushed right away
    // when the user leaves edit mode so the last change is never dropped.
    // Only saves if widgets have actually changed since the last save.
    useEffect(() => {
        if (!isInitialized || !hasSyncedFromDb.current) {
            return;
        }

        const currentWidgetsJson = JSON.stringify(widgets);
        if (currentWidgetsJson === previousWidgetsRef.current) {
            return;
        }

        const save = () => {
            // Update the ref first to prevent duplicate saves
            previousWidgetsRef.current = currentWidgetsJson;
            updateLayout({
                widgets,
            });
        };

        if (!isEditMode) {
            save();
            return;
        }

        const timeoutId = setTimeout(save, 1000);

        return () => clearTimeout(timeoutId);
    }, [widgets, isInitialized, isEditMode, updateLayout]);

    return null;
}
