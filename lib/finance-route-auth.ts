import {
    clerkMiddleware as createClerkMiddleware,
    getAuth as getClerkAuth,
} from '@hono/clerk-auth';
import type { Context, MiddlewareHandler } from 'hono';

type FinanceActor = { userId: string };

// Only a Request created by the MCP dispatcher can carry this identity.
const mcpActors = new WeakMap<Request, FinanceActor>();

export async function withMcpFinanceActor<T>(
    request: Request,
    userId: string,
    dispatch: (request: Request) => Promise<T>,
) {
    mcpActors.set(request, { userId });
    try {
        return await dispatch(request);
    } finally {
        mcpActors.delete(request);
    }
}

export const getMcpFinanceActor = (ctx: Context) => mcpActors.get(ctx.req.raw);

export const getFinanceRouteSource = (ctx: Context, fallback: string) =>
    getMcpFinanceActor(ctx) ? 'mcp' : fallback;

export const getAuth = (ctx: Context) =>
    getMcpFinanceActor(ctx) ?? getClerkAuth(ctx);

export function clerkMiddleware(): MiddlewareHandler {
    const clerk = createClerkMiddleware();
    return (ctx, next) => (getMcpFinanceActor(ctx) ? next() : clerk(ctx, next));
}
