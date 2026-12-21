import { OpenFinancesSettingsCard } from '@/components/open-finances-settings-card';
import { SettingsSection } from '@/features/settings/components/settings-section';

export default function OpenFinancesSettingsPage() {
    return (
        <SettingsSection slug="open-finances">
            <OpenFinancesSettingsCard />
        </SettingsSection>
    );
}
