'use client';

// Client: the year-closing wizard has no 'use client' of its own.
import { AccountingPeriodsSettingsCard } from '@/features/accounting-periods/components/accounting-periods-settings-card';
import { YearClosingWizard } from '@/features/accounting-periods/components/year-closing-wizard';
import { SettingsSection } from '@/features/settings/components/settings-section';
import { DoubleEntrySettings } from '@/features/settings/components/workspace-settings';

export default function AccountingSettingsPage() {
    return (
        <SettingsSection slug="accounting">
            <DoubleEntrySettings />
            <AccountingPeriodsSettingsCard />
            <YearClosingWizard />
        </SettingsSection>
    );
}
