import { Suspense } from 'react';
import { ConnectionsSettings } from '@/features/settings/components/connections-settings';

export default function ConnectionsSettingsPage() {
    return (
        <Suspense fallback={null}>
            <ConnectionsSettings />
        </Suspense>
    );
}
