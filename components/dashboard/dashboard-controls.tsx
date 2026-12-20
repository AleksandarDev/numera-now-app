'use client';

import { useMutationState } from '@tanstack/react-query';
import { RefreshCcw } from 'lucide-react';
import { DateFilter } from '@/components/date-filter';
import { SavedIndicator } from '@/components/saved-indicator';
import { PageHeader } from '@/components/shell/page-shell';
import { Button } from '@/components/ui/button';
import { DASHBOARD_LAYOUT_MUTATION_KEY } from '@/features/dashboard/api/use-update-dashboard-layout';
import { useDashboardStore } from '@/lib/widgets/store';
import { WidgetStoreButton } from './widget-store-button';

export function DashboardControls() {
    const { resetToDefault, isEditMode } = useDashboardStore();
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
                <>
                    {lastSave && (
                        <SavedIndicator
                            mutation={{
                                isPending: lastSave.status === 'pending',
                                isSuccess: lastSave.status === 'success',
                                submittedAt: lastSave.submittedAt,
                            }}
                        />
                    )}
                    {isEditMode && (
                        <>
                            <WidgetStoreButton />
                            <Button variant="ghost" onClick={resetToDefault}>
                                <RefreshCcw className="mr-2 h-4 w-4" />
                                Reset Layout
                            </Button>
                        </>
                    )}
                </>
            }
        />
    );
}
