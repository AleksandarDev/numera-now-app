import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { PageHeader } from '@/components/shell/page-shell';
import { getSettingsSection, type SettingsSlug } from '../settings-sections';

type SettingsSectionProps = {
    slug: SettingsSlug;
    /** Buttons for the section, next to its title. */
    actions?: ReactNode;
    children: ReactNode;
};

/**
 * A settings page: its title and description, then its cards. On small
 * screens, where there's no sidebar, a back link leads to the section list.
 */
export function SettingsSection({
    slug,
    actions,
    children,
}: SettingsSectionProps) {
    const section = getSettingsSection(slug);

    return (
        <div className="space-y-4 lg:space-y-6">
            <div className="space-y-2">
                <Link
                    href="/settings"
                    className="inline-flex items-center gap-1 rounded-sm text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:hidden"
                >
                    <ArrowLeft className="size-4" aria-hidden="true" />
                    Settings
                </Link>
                <PageHeader
                    title={section.label}
                    description={section.description}
                    actions={actions}
                />
            </div>
            <div className="space-y-4">{children}</div>
        </div>
    );
}
