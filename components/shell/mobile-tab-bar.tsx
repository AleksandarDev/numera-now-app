'use client';

import { ClerkLoaded, UserButton } from '@clerk/nextjs';
import { MoreHorizontal } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import {
    Sheet,
    SheetContent,
    SheetDescription,
    SheetHeader,
    SheetTitle,
} from '@/components/ui/sheet';
import { cn } from '@/lib/utils';
import {
    mainNavItems,
    mobileTabHrefs,
    type NavItem,
    settingsNavItem,
} from './nav-items';
import {
    NavLink,
    useIsActiveRoute,
    useNavBadges,
    useNavHref,
} from './nav-link';
import { ThemeToggle } from './theme-toggle';

const tabItems = mobileTabHrefs
    .map((href) => mainNavItems.find((item) => item.href === href))
    .filter((item): item is NavItem => Boolean(item));
const moreItems = [
    ...mainNavItems.filter((item) => !mobileTabHrefs.includes(item.href)),
    settingsNavItem,
];

const tabClassName =
    'relative flex h-full flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring';

function TabBadge({ count }: { count: number }) {
    if (count <= 0) return null;
    return (
        <span className="absolute left-1/2 top-1.5 ml-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-semibold leading-none text-destructive-foreground">
            {count > 99 ? '99+' : count}
            <span className="sr-only"> needing attention</span>
        </span>
    );
}

export function MobileTabBar() {
    const [moreOpen, setMoreOpen] = useState(false);
    const badges = useNavBadges();
    const isActive = useIsActiveRoute();
    const navHref = useNavHref();

    const moreIsActive = moreItems.some((item) => isActive(item.href));
    const moreBadge = moreItems.reduce(
        (sum, item) => sum + (item.badge ? badges[item.badge] : 0),
        0,
    );

    return (
        <>
            <nav
                aria-label="Main"
                className="fixed inset-x-0 bottom-0 z-40 border-t bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur supports-[backdrop-filter]:bg-background/80 lg:hidden"
            >
                <ul className="grid h-16 grid-cols-5">
                    {tabItems.map((item) => {
                        const active = isActive(item.href);
                        const Icon = item.icon;
                        return (
                            <li key={item.href}>
                                <Link
                                    href={navHref(item.href)}
                                    aria-current={active ? 'page' : undefined}
                                    className={cn(
                                        tabClassName,
                                        active
                                            ? 'text-foreground'
                                            : 'text-muted-foreground',
                                    )}
                                >
                                    <Icon
                                        className="size-5"
                                        aria-hidden="true"
                                    />
                                    {item.label}
                                    <TabBadge
                                        count={
                                            item.badge ? badges[item.badge] : 0
                                        }
                                    />
                                </Link>
                            </li>
                        );
                    })}
                    <li>
                        <button
                            type="button"
                            onClick={() => setMoreOpen(true)}
                            aria-haspopup="dialog"
                            aria-expanded={moreOpen}
                            className={cn(
                                tabClassName,
                                'w-full',
                                moreIsActive
                                    ? 'text-foreground'
                                    : 'text-muted-foreground',
                            )}
                        >
                            <MoreHorizontal
                                className="size-5"
                                aria-hidden="true"
                            />
                            More
                            <TabBadge count={moreBadge} />
                        </button>
                    </li>
                </ul>
            </nav>

            <Sheet open={moreOpen} onOpenChange={setMoreOpen}>
                <SheetContent
                    side="bottom"
                    className="rounded-t-xl px-4 pb-[calc(env(safe-area-inset-bottom)+1.5rem)]"
                >
                    <SheetHeader className="text-left">
                        <SheetTitle>More</SheetTitle>
                        <SheetDescription className="sr-only">
                            Other sections and your account
                        </SheetDescription>
                    </SheetHeader>
                    <ul className="mt-2 space-y-1">
                        {moreItems.map((item) => (
                            <li key={item.href}>
                                <NavLink
                                    item={item}
                                    badgeCount={
                                        item.badge ? badges[item.badge] : 0
                                    }
                                    onNavigate={() => setMoreOpen(false)}
                                />
                            </li>
                        ))}
                    </ul>
                    <div className="mt-3 flex items-center justify-between gap-3 border-t px-1.5 pt-4">
                        <span className="text-sm font-medium">Theme</span>
                        <ThemeToggle showLabels />
                    </div>
                    <div className="mt-3 flex items-center border-t px-1.5 pt-4">
                        <ClerkLoaded>
                            <UserButton showName />
                        </ClerkLoaded>
                    </div>
                </SheetContent>
            </Sheet>
        </>
    );
}
