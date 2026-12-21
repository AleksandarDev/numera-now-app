import { ReconciliationSettingsCard } from '@/components/reconciliation-settings-card';
import { SettingsSection } from '@/features/settings/components/settings-section';
import {
    DocumentTypesHint,
    TransactionStatusAutomationSettings,
} from '@/features/settings/components/workspace-settings';

export default function AutomationSettingsPage() {
    return (
        <SettingsSection slug="automation">
            <TransactionStatusAutomationSettings />
            <ReconciliationSettingsCard />
            <DocumentTypesHint />
        </SettingsSection>
    );
}
