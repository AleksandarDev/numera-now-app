import { Suspense } from 'react';
import { DashboardControls } from '@/components/dashboard/dashboard-controls';
import { DashboardEditBar } from '@/components/dashboard/dashboard-edit-bar';
import { DashboardGrid } from '@/components/dashboard/dashboard-grid';
import { DashboardSync } from '@/components/dashboard/dashboard-sync';
import { PageShell } from '@/components/shell/page-shell';
import { OnboardingCard } from '@/features/onboarding/components/onboarding-card';

export default function DashboardPage() {
    return (
        <PageShell>
            <DashboardSync />
            <DashboardControls />
            <OnboardingCard />
            <DashboardEditBar />
            <Suspense>
                <DashboardGrid />
            </Suspense>
        </PageShell>
    );
}
