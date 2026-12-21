import { Suspense } from 'react';
import { SettingsIndex } from '@/features/settings/components/settings-index';

// Old `?section=` links and the bank's sign-in callback are redirected in
// proxy.ts, before this renders.
export default function SettingsPage() {
    return (
        <Suspense fallback={null}>
            <SettingsIndex />
        </Suspense>
    );
}
