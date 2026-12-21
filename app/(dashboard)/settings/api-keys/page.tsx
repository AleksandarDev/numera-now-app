import { ApiKeysSettingsCard } from '@/components/api-keys-settings-card';
import { SettingsSection } from '@/features/settings/components/settings-section';

export default function ApiKeysSettingsPage() {
    return (
        <SettingsSection slug="api-keys">
            <ApiKeysSettingsCard />
        </SettingsSection>
    );
}
