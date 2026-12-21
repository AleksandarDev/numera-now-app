import { DocumentTypesSettingsCard } from '@/components/document-types-settings-card';
import { SettingsSection } from '@/features/settings/components/settings-section';

export default function DocumentTypesSettingsPage() {
    return (
        <SettingsSection slug="documents">
            <DocumentTypesSettingsCard />
        </SettingsSection>
    );
}
