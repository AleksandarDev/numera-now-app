import { AuditSettingsSection } from '@/features/audit/components/audit-settings-section';
import { SettingsSection } from '@/features/settings/components/settings-section';

export default function AuditSettingsPage() {
    return (
        <SettingsSection slug="audit">
            <AuditSettingsSection />
        </SettingsSection>
    );
}
