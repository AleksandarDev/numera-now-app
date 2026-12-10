'use client';

import { ClerkLoaded, ClerkLoading, UserButton } from '@clerk/nextjs';
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { cn } from '@/lib/utils';
import { Logomark, Wordmark } from './logo';
import { mainNavItems, settingsNavItem } from './nav-items';
import { NavLink, useNavBadges } from './nav-link';
import { SIDEBAR_COLLAPSED_COOKIE } from './sidebar-cookie';
import { ThemeCycleButton, ThemeToggle } from './theme-toggle';

export function AppSidebar({
    defaultCollapsed = false,
}: {
    defaultCollapsed?: boolean;
}) {
    const [collapsed, setCollapsed] = useState(defaultCollapsed);
    const badges = useNavBadges();

    const toggleCollapsed = () => {
        const next = !collapsed;
        setCollapsed(next);
        // biome-ignore lint/suspicious/noDocumentCookie: a plain cookie lets the server layout render the right width
        document.cookie = `${SIDEBAR_COLLAPSED_COOKIE}=${next ? '1' : '0'}; path=/; max-age=31536000; samesite=lax`;
    };

    return (
        <aside
            className={cn(
                'sticky top-0 hidden h-dvh shrink-0 flex-col border-r bg-background transition-[width] duration-200 lg:flex',
                collapsed ? 'w-16' : 'w-60',
            )}
        >
            <div
                className={cn(
                    'flex h-16 items-center',
                    collapsed ? 'justify-center' : 'px-5',
                )}
            >
                <Link
                    href="/"
                    className="rounded-md text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                    {collapsed ? (
                        <>
                            <Logomark className="size-7" />
                            <span className="sr-only">Numera Now</span>
                        </>
                    ) : (
                        <Wordmark className="h-6" />
                    )}
                </Link>
            </div>

            <nav
                aria-label="Main"
                className={cn(
                    'flex-1 overflow-y-auto',
                    collapsed ? 'px-2' : 'px-3',
                )}
            >
                <ul className="space-y-1">
                    {mainNavItems.map((item) => (
                        <li key={item.href}>
                            <NavLink
                                item={item}
                                collapsed={collapsed}
                                badgeCount={item.badge ? badges[item.badge] : 0}
                            />
                        </li>
                    ))}
                </ul>
            </nav>

            <div
                className={cn(
                    'space-y-1 border-t py-3',
                    collapsed ? 'px-2' : 'px-3',
                )}
            >
                <NavLink item={settingsNavItem} collapsed={collapsed} />
                {collapsed ? (
                    <ThemeCycleButton />
                ) : (
                    <div className="px-1 py-1">
                        <ThemeToggle className="flex w-full" />
                    </div>
                )}
                <div
                    className={cn(
                        'flex h-10 items-center gap-2',
                        collapsed ? 'justify-center' : 'px-1.5',
                    )}
                >
                    <ClerkLoaded>
                        <UserButton showName={!collapsed} />
                    </ClerkLoaded>
                    <ClerkLoading>
                        <div className="size-7 animate-pulse rounded-full bg-muted" />
                    </ClerkLoading>
                </div>
                <button
                    type="button"
                    onClick={toggleCollapsed}
                    aria-label={
                        collapsed ? 'Expand sidebar' : 'Collapse sidebar'
                    }
                    aria-expanded={!collapsed}
                    className={cn(
                        'flex h-9 w-full items-center gap-3 rounded-md px-2.5 text-sm text-muted-foreground transition-colors hover:bg-accent/60 hover:text-foreground',
                        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                        collapsed && 'justify-center px-0',
                    )}
                >
                    {collapsed ? (
                        <PanelLeftOpen className="size-4" aria-hidden="true" />
                    ) : (
                        <>
                            <PanelLeftClose
                                className="size-4"
                                aria-hidden="true"
                            />
                            Collapse
                        </>
                    )}
                </button>
            </div>
        </aside>
    );
}
