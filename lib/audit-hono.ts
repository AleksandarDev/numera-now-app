import { createId } from '@paralleldrive/cuid2';
import type { Context, MiddlewareHandler } from 'hono';

import { db } from '@/db/drizzle';
import { writeAuditEvent } from '@/lib/audit';
import {
    buildMutationAuditEvents,
    shouldAuditHttpMutation,
} from '@/lib/audit-route-core';
import { getAuth, getFinanceRouteSource } from '@/lib/finance-route-auth';

const getAuthenticatedUserId = (ctx: Context) => {
    try {
        return getAuth(ctx)?.userId ?? null;
    } catch {
        return null;
    }
};

const readJsonResponse = async (ctx: Context) => {
    const contentType = ctx.res.headers.get('content-type') ?? '';
    if (!contentType.includes('application/json')) {
        return undefined;
    }

    try {
        return await ctx.res.clone().json();
    } catch {
        return undefined;
    }
};

/**
 * The id that groups everything one request did. The middleware records it;
 * a route that writes its own events passes it along, so the log shows them
 * as one change.
 */
export const getAuditRequestId = (ctx: Context): string => {
    const fromHeader =
        ctx.req.header('x-request-id') ??
        ctx.req.header('x-vercel-id') ??
        ctx.req.header('cf-ray');
    if (fromHeader) return fromHeader;

    const existing = ctx.get('auditRequestId');
    if (typeof existing === 'string') return existing;
    const created = createId();
    ctx.set('auditRequestId', created);
    return created;
};

export const auditMutationMiddleware: MiddlewareHandler = async (ctx, next) => {
    await next();

    if (!shouldAuditHttpMutation(ctx.req.method, ctx.res.status)) {
        return;
    }
    const userId = getAuthenticatedUserId(ctx);
    if (!userId) {
        return;
    }

    const responseJson = await readJsonResponse(ctx);
    const requestId = getAuditRequestId(ctx);

    const events = buildMutationAuditEvents({
        method: ctx.req.method,
        path: ctx.req.path,
        status: ctx.res.status,
        userId,
        requestId,
        responseJson,
        source: getFinanceRouteSource(ctx, 'hono_route'),
    });

    for (const event of events) {
        await writeAuditEvent(db, event);
    }
};
