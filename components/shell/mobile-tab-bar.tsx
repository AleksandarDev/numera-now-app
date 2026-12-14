'use client';

import { ClerkLoaded, useClerk, useUser } from '@clerk/nextjs';
import { MoreHorizontal } from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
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

/**
 * The signed-in user with account and sign-out actions.
 *
 * Clerk's UserButton opens its menu straight into <body>, under the open
 * sheet, where the sheet makes it inert. So each action closes the sheet
 * first and runs once it has finished closing.
 */
function AccountRow({
    closeThen,
}: {
    closeThen: (action: () => void) => void;
}) {
    const { user } = useUser();
    const clerk = useClerk();
    if (!user) return null;

    const name =
        user.fullName ?? user.primaryEmailAddress?.emailAddress ?? 'Account';

    return (
        <div className="mt-3 flex items-center gap-3 border-t px-1.5 pt-4">
            <Image
                src={user.imageUrl}
                alt=""
                width={32}
                height={32}
                unoptimized
                className="size-8 shrink-0 rounded-full"
            />
            <span className="min-w-0 flex-1 truncate text-sm font-medium">
                {name}
            </span>
            <Button
                variant="outline"
                size="sm"
                onClick={() => closeThen(() => clerk.openUserProfile())}
            >
                Account
            </Button>
            <Button
                variant="ghost"
                size="sm"
                onClick={() => closeThen(() => void clerk.signOut())}
            >
                Sign out
            </Button>
        </div>
    );
}

export function MobileTabBar() {
    const [moreOpen, setMoreOpen] = useState(false);
    const afterClose = useRef<(() => void) | null>(null);
    const closeThen = (action: () => void) => {
        afterClose.current = action;
        setMoreOpen(false);
    };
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

            <Sheet
                open={moreOpen}
                onOpenChange={setMoreOpen}
                onOpenChangeComplete={(open) => {
                    if (open || !afterClose.current) return;
                    const action = afterClose.current;
                    afterClose.current = null;
                    action();
                }}
            >
                <SheetContent
                    side="bottom"
                    className="block rounded-t-xl px-4 pt-6 pb-[calc(env(safe-area-inset-bottom)+1.5rem)]"
                >
                    <SheetHeader className="px-0 pt-0 text-left">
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
                    <ClerkLoaded>
                        <AccountRow closeThen={closeThen} />
                    </ClerkLoaded>
                </SheetContent>
            </Sheet>
        </>
    );
}
