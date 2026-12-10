/** Query params that survive navigation between sections. */
export const PRESERVED_QUERY_KEYS = ['from', 'to'] as const;

/**
 * A nav item is active on its own route and anything below it
 * (`/reports/balance-sheet`, `/accounts/123`). Overview only matches `/`.
 */
export function isActiveRoute(pathname: string, href: string): boolean {
    if (href === '/') return pathname === '/';
    return pathname === href || pathname.startsWith(`${href}/`);
}

/** Keeps only the period params, so sheets and filters don't follow you. */
export function preservedQuery(
    searchParams: Pick<URLSearchParams, 'get'>,
): Record<string, string> {
    const query: Record<string, string> = {};
    for (const key of PRESERVED_QUERY_KEYS) {
        const value = searchParams.get(key);
        if (value) query[key] = value;
    }
    return query;
}
