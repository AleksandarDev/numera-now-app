'use client';

import { useMutationState } from '@tanstack/react-query';
import { Pencil } from 'lucide-react';
import { DateFilter } from '@/components/date-filter';
import { SavedIndicator } from '@/components/saved-indicator';
import { PageHeader } from '@/components/shell/page-shell';
import { Button } from '@/components/ui/button';
import { DASHBOARD_LAYOUT_MUTATION_KEY } from '@/features/dashboard/api/use-update-dashboard-layout';
import { useDashboardStore } from '@/lib/widgets/store';

export function DashboardControls() {
    const isEditMode = useDashboardStore((state) => state.isEditMode);
    const isInitialized = useDashboardStore((state) => state.isInitialized);
    const setEditMode = useDashboardStore((state) => state.setEditMode);
    // The layout saves itself; show that quietly instead of a toast.
    const [lastSave] = useMutationState({
        filters: { mutationKey: DASHBOARD_LAYOUT_MUTATION_KEY },
        select: (mutation) => mutation.state,
    }).slice(-1);

    return (
        <PageHeader
            title="Overview"
            period={<DateFilter />}
            actions={
                <div className="flex items-center gap-2">
                    {lastSave && (
                        <SavedIndicator
                            mutation={{
                                isPending: lastSave.status === 'pending',
                                isSuccess: lastSave.status === 'success',
                                submittedAt: lastSave.submittedAt,
                            }}
                        />
                    )}
                    {!isEditMode && (
                        <Button
                            variant="outline"
                            size="sm"
                            className="bg-background"
                            disabled={!isInitialized}
                            onClick={() => setEditMode(true)}
                        >
                            <Pencil aria-hidden="true" className="size-4" />
                            Edit dashboard
                        </Button>
                    )}
                </div>
            }
        />
    );
}
