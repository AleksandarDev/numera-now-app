import type { ReactNode } from 'react';
import { Suspense } from 'react';
import { PageShell } from '@/components/shell/page-shell';
import { SettingsNav } from '@/features/settings/components/settings-nav';

export default function SettingsLayout({ children }: { children: ReactNode }) {
    return (
        <PageShell>
            <div className="md:grid md:grid-cols-[12rem_minmax(0,1fr)] md:gap-8 lg:grid-cols-[14rem_minmax(0,1fr)] xl:gap-12">
                <aside className="hidden md:block">
                    <div className="sticky top-4 space-y-4 lg:top-8">
                        <p className="px-2.5 text-lg font-semibold tracking-tight">
                            Settings
                        </p>
                        <Suspense fallback={null}>
                            <SettingsNav />
                        </Suspense>
                    </div>
                </aside>
                <div className="min-w-0">{children}</div>
            </div>
        </PageShell>
    );
}
