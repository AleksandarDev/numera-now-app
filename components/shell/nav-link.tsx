'use client';

import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useGetIncompleteCustomersCount } from '@/features/customers/api/use-get-incomplete-count';
import { useGetUnattachedDocuments } from '@/features/documents/api/use-get-unattached-documents';
import { cn } from '@/lib/utils';
import type { NavBadgeKey, NavItem } from './nav-items';
import { isActiveRoute, preservedQuery } from './nav-routing';

export function useNavBadges(): Record<NavBadgeKey, number> {
    const { data: incompleteCount } = useGetIncompleteCustomersCount();
    const { data: unattachedDocuments } = useGetUnattachedDocuments();

    return {
        incompleteCustomers: incompleteCount ?? 0,
        unattachedDocuments: unattachedDocuments?.length ?? 0,
    };
}

/** Builds a nav href that keeps only the period params. */
export function useNavHref() {
    const searchParams = useSearchParams();
    return (pathname: string) => ({
        pathname,
        query: preservedQuery(searchParams),
    });
}

export function useIsActiveRoute() {
    const pathname = usePathname();
    return (href: string) => isActiveRoute(pathname, href);
}

type NavLinkProps = {
    item: NavItem;
    badgeCount?: number;
    collapsed?: boolean;
    onNavigate?: () => void;
};

export function NavLink({
    item,
    badgeCount = 0,
    collapsed = false,
    onNavigate,
}: NavLinkProps) {
    const isActive = useIsActiveRoute()(item.href);
    const navHref = useNavHref();
    const Icon = item.icon;

    return (
        <Link
            href={navHref(item.href)}
            onClick={onNavigate}
            aria-current={isActive ? 'page' : undefined}
            title={collapsed ? item.label : undefined}
            className={cn(
                'group relative flex h-9 items-center gap-3 rounded-md px-2.5 text-sm font-medium transition-colors',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                isActive
                    ? 'bg-accent text-accent-foreground'
                    : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground',
                collapsed && 'justify-center px-0',
            )}
        >
            <Icon className="size-4 shrink-0" aria-hidden="true" />
            <span className={cn('truncate', collapsed && 'sr-only')}>
                {item.label}
            </span>
            {badgeCount > 0 && (
                <span
                    className={cn(
                        'flex h-5 min-w-5 items-center justify-center rounded-full bg-destructive px-1.5 text-[11px] font-semibold leading-none text-destructive-foreground',
                        collapsed ? 'absolute -right-0.5 -top-0.5' : 'ml-auto',
                    )}
                >
                    {badgeCount > 99 ? '99+' : badgeCount}
                    <span className="sr-only"> needing attention</span>
                </span>
            )}
        </Link>
    );
}
