'use client';

import { RefreshCcw } from 'lucide-react';
import { DateFilter } from '@/components/date-filter';
import { PageHeader } from '@/components/shell/page-shell';
import { Button } from '@/components/ui/button';
import { useDashboardStore } from '@/lib/widgets/store';
import { WidgetStoreButton } from './widget-store-button';

export function DashboardControls() {
    const { resetToDefault, isEditMode } = useDashboardStore();

    return (
        <PageHeader
            title="Overview"
            period={<DateFilter />}
            actions={
                isEditMode && (
                    <>
                        <WidgetStoreButton />
                        <Button variant="ghost" onClick={resetToDefault}>
                            <RefreshCcw className="mr-2 h-4 w-4" />
                            Reset Layout
                        </Button>
                    </>
                )
            }
        />
    );
}
