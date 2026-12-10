'use client';

import { Button } from '@signalco/ui-primitives/Button';
import { RefreshCcw } from 'lucide-react';
import { DateFilter } from '@/components/date-filter';
import { PageHeader } from '@/components/shell/page-shell';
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
                        <Button variant="plain" onClick={resetToDefault}>
                            <RefreshCcw className="mr-2 h-4 w-4" />
                            Reset Layout
                        </Button>
                    </>
                )
            }
        />
    );
}
