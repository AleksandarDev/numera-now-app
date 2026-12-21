import { SettingsSection } from '@/features/settings/components/settings-section';
import {
    AppearanceSettings,
    DefaultCustomerCountrySettings,
} from '@/features/settings/components/workspace-settings';

export default function GeneralSettingsPage() {
    return (
        <SettingsSection slug="general">
            <AppearanceSettings />
            <DefaultCustomerCountrySettings />
        </SettingsSection>
    );
}
