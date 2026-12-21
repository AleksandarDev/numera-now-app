'use client';

import { Loader2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { PageHeader } from '@/components/shell/page-shell';
import { DEFAULT_SETTINGS_SLUG, settingsHref } from '../settings-sections';
import { SettingsSectionList } from './settings-nav';

/** Matches Tailwind's `md`, where the settings sidebar appears. */
const SIDEBAR_QUERY = '(min-width: 768px)';

/**
 * `/settings`: on small screens, the list of sections. With the sidebar on
 * screen the list would repeat it, so wider screens go to General instead.
 */
export function SettingsIndex() {
    const router = useRouter();

    useEffect(() => {
        const sidebarShown = window.matchMedia(SIDEBAR_QUERY);
        const openDefault = () => {
            if (!sidebarShown.matches) return;
            router.replace(
                `${settingsHref(DEFAULT_SETTINGS_SLUG)}${window.location.search}`,
            );
        };
        openDefault();
        sidebarShown.addEventListener('change', openDefault);
        return () => sidebarShown.removeEventListener('change', openDefault);
    }, [router]);

    return (
        <>
            <div className="space-y-6 md:hidden">
                <PageHeader title="Settings" />
                <SettingsSectionList />
            </div>
            <div
                role="status"
                className="hidden h-40 items-center justify-center md:flex"
            >
                <Loader2
                    className="size-6 animate-spin text-muted-foreground"
                    aria-hidden="true"
                />
                <span className="sr-only">Opening settings</span>
            </div>
        </>
    );
}
