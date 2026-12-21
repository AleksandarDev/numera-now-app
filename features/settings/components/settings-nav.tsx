'use client';

import {
    BookOpen,
    Bot,
    ChevronRight,
    FileType,
    Globe,
    KeyRound,
    type LucideIcon,
    Plug,
    ScrollText,
    SlidersHorizontal,
    Tag,
    Workflow,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useNavHref } from '@/components/shell/nav-link';
import { isActiveRoute } from '@/components/shell/nav-routing';
import { cn } from '@/lib/utils';
import {
    groupedSettingsSections,
    type SettingsSlug,
    settingsHref,
} from '../settings-sections';

const SECTION_ICONS: Record<SettingsSlug, LucideIcon> = {
    general: SlidersHorizontal,
    accounting: BookOpen,
    automation: Workflow,
    tags: Tag,
    documents: FileType,
    connections: Plug,
    'api-keys': KeyRound,
    mcp: Bot,
    'open-finances': Globe,
    audit: ScrollText,
};

const groups = groupedSettingsSections();

/** The settings sidebar, shown from `md` up. */
export function SettingsNav({ className }: { className?: string }) {
    const pathname = usePathname();
    const navHref = useNavHref();

    return (
        <nav aria-label="Settings" className={cn('space-y-5', className)}>
            {groups.map((group) => (
                <div key={group.id} className="space-y-1">
                    <p
                        id={`settings-nav-${group.id}`}
                        className="px-2.5 text-xs font-medium text-muted-foreground"
                    >
                        {group.label}
                    </p>
                    <ul
                        aria-labelledby={`settings-nav-${group.id}`}
                        className="space-y-0.5"
                    >
                        {group.sections.map((section) => {
                            const href = settingsHref(section.slug);
                            const isActive = isActiveRoute(pathname, href);
                            const Icon = SECTION_ICONS[section.slug];
                            return (
                                <li key={section.slug}>
                                    <Link
                                        href={navHref(href)}
                                        aria-current={
                                            isActive ? 'page' : undefined
                                        }
                                        className={cn(
                                            'flex min-h-8 items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm font-medium leading-snug transition-colors',
                                            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                                            isActive
                                                ? 'bg-accent text-accent-foreground'
                                                : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground',
                                        )}
                                    >
                                        <Icon
                                            className="size-4 shrink-0"
                                            aria-hidden="true"
                                        />
                                        <span className="min-w-0">
                                            {section.label}
                                        </span>
                                    </Link>
                                </li>
                            );
                        })}
                    </ul>
                </div>
            ))}
        </nav>
    );
}

/** Every section as a tappable list: the settings home on small screens. */
export function SettingsSectionList() {
    const navHref = useNavHref();

    return (
        <div className="space-y-6">
            {groups.map((group) => (
                <section
                    key={group.id}
                    aria-labelledby={`settings-list-${group.id}`}
                    className="space-y-2"
                >
                    <h2
                        id={`settings-list-${group.id}`}
                        className="px-1 text-xs font-medium text-muted-foreground"
                    >
                        {group.label}
                    </h2>
                    <ul className="divide-y overflow-hidden rounded-lg border bg-card text-card-foreground shadow-sm">
                        {group.sections.map((section) => {
                            const Icon = SECTION_ICONS[section.slug];
                            return (
                                <li key={section.slug}>
                                    <Link
                                        href={navHref(
                                            settingsHref(section.slug),
                                        )}
                                        className="flex min-h-14 items-center gap-3 px-4 py-3 transition-colors hover:bg-accent/60 focus-visible:bg-accent/60 focus-visible:outline-none"
                                    >
                                        <Icon
                                            className="size-5 shrink-0 text-muted-foreground"
                                            aria-hidden="true"
                                        />
                                        <span className="min-w-0 flex-1">
                                            <span className="block text-sm font-medium">
                                                {section.label}
                                            </span>
                                            <span className="block text-xs text-muted-foreground">
                                                {section.description}
                                            </span>
                                        </span>
                                        <ChevronRight
                                            className="size-4 shrink-0 text-muted-foreground"
                                            aria-hidden="true"
                                        />
                                    </Link>
                                </li>
                            );
                        })}
                    </ul>
                </section>
            ))}
        </div>
    );
}
