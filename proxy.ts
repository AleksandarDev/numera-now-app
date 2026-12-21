import { clerkMiddleware, createRouteMatcher } from '@clerk/nextjs/server';
import { NextResponse } from 'next/server';
import {
    frameAncestorsPolicy,
    NO_FRAMING_POLICY,
    userIdFromOpenFinancesPath,
} from '@/features/open-finances/open-finances';
import { resolveSettingsRedirect } from '@/features/settings/settings-sections';
import { getOpenFinancesSettings } from '@/lib/services/open-finances';

const isProtectedRoute = createRouteMatcher([
    '/',
    '/accounts(.*)',
    '/transactions(.*)',
    '/customers(.*)',
    '/settings(.*)',
    '/new(.*)',
]);

export const proxy = clerkMiddleware(async (auth, request) => {
    // Old `/settings?section=` links and the bank's sign-in callback.
    if (request.nextUrl.pathname === '/settings') {
        const target = resolveSettingsRedirect(request.nextUrl.searchParams);
        if (target) return NextResponse.redirect(new URL(target, request.url));
    }

    const response = NextResponse.next();

    // Public Open Finances pages can be framed only when their owner allows
    // embedding (and the page is on). Allowed origins can be narrowed with
    // ALLOWED_EMBED_ORIGINS; any origin is allowed by default.
    const openFinancesUserId = userIdFromOpenFinancesPath(
        request.nextUrl.pathname,
    );
    if (openFinancesUserId) {
        const policy = frameAncestorsPolicy(
            await getOpenFinancesSettings(openFinancesUserId).catch(() => null),
            process.env.ALLOWED_EMBED_ORIGINS,
        );
        response.headers.set('Content-Security-Policy', policy);
        if (policy === NO_FRAMING_POLICY) {
            response.headers.set('X-Frame-Options', 'DENY');
        } else {
            response.headers.delete('X-Frame-Options');
        }
        // Add CORS headers for public API access
        response.headers.set('Access-Control-Allow-Origin', '*');
        response.headers.set('Access-Control-Allow-Methods', 'GET, OPTIONS');
        response.headers.set('Access-Control-Allow-Headers', 'Content-Type');
    }

    // Protect routes that are not open-finances
    if (isProtectedRoute(request)) {
        await auth.protect();
    }

    return response;
});

export const config = {
    matcher: ['/((?!.*\\..*|_next).*)', '/', '/(api|trpc)(.*)'],
};
