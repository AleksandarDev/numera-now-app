import { Suspense } from 'react';
import { DashboardControls } from '@/components/dashboard/dashboard-controls';
import { DashboardGrid } from '@/components/dashboard/dashboard-grid';
import { DashboardSync } from '@/components/dashboard/dashboard-sync';
import { EditModeButton } from '@/components/dashboard/edit-mode-button';
import { PageShell } from '@/components/shell/page-shell';

export default function DashboardPage() {
    return (
        <PageShell>
            <DashboardSync />
            <DashboardControls />
            <Suspense>
                <DashboardGrid />
            </Suspense>
            <EditModeButton />
        </PageShell>
    );
}
