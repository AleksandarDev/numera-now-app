import { withMcpFinanceActor } from '../finance-route-auth.ts';
import {
    createJsonErrorToolResult,
    createJsonToolResult,
    type NumeraMcpContext,
} from './context.ts';
import type { McpFinanceCall, McpFinanceRoute } from './finance-tool-types.ts';
import {
    MCP_FILE_READ_SCOPE,
    MCP_MANAGE_SCOPE,
    MCP_READ_SCOPE,
    MCP_SESSION_SCOPE,
    type McpScope,
} from './oauth.ts';

const routePermissions: Record<
    McpFinanceRoute['method'],
    ReadonlyArray<[RegExp, McpScope]>
> = {
    GET: [
        [/^\/reports\/(income-statement|balance-sheet)$/, MCP_READ_SCOPE],
        [/^\/transactions\/split-group\/[\w-]+$/, MCP_READ_SCOPE],
        [
            /^\/transactions\/[\w-]+\/(status-history|can-reconcile)$/,
            MCP_READ_SCOPE,
        ],
        [/^\/documents\/types$/, MCP_READ_SCOPE],
        [/^\/documents\/[\w-]+\/download-url$/, MCP_FILE_READ_SCOPE],
    ],
    POST: [
        [/^\/document-types$/, MCP_MANAGE_SCOPE],
        [/^\/(transactions|accounts|customers|tags)$/, MCP_MANAGE_SCOPE],
        [/^\/transactions\/(bulk-create|create-split)$/, MCP_MANAGE_SCOPE],
        [
            /^\/transactions\/[\w-]+\/(split|unreconcile|uncomplete)$/,
            MCP_MANAGE_SCOPE,
        ],
        [/^\/documents\/mcp-uploads(\/complete)?$/, MCP_MANAGE_SCOPE],
        [/^\/documents\/[\w-]+\/(link|unlink)$/, MCP_MANAGE_SCOPE],
    ],
    PATCH: [
        [
            /^\/(transactions|accounts|customers|tags|documents)\/[\w-]+$/,
            MCP_MANAGE_SCOPE,
        ],
    ],
};

export const canUseMcpScope = (context: NumeraMcpContext, required: McpScope) =>
    context.authInfo.scopes.includes(required) ||
    context.authInfo.scopes.includes(MCP_SESSION_SCOPE);

export function createMcpFinanceCall(
    context: NumeraMcpContext,
    dispatch: (request: Request) => Promise<Response>,
): McpFinanceCall {
    return async ({ method, path, query, body }) => {
        const permission = routePermissions[method]?.find(([pattern]) =>
            pattern.test(path),
        )?.[1];
        if (!permission || !canUseMcpScope(context, permission)) {
            return createJsonErrorToolResult({
                status: 403,
                error: 'This action is outside the authorized MCP access.',
            });
        }

        const url = new URL(`/api${path}`, 'https://numera-mcp.internal');
        for (const [key, value] of Object.entries(query ?? {})) {
            if (value !== undefined) url.searchParams.set(key, value);
        }
        const request = new Request(url, {
            method,
            headers:
                body === undefined
                    ? undefined
                    : {
                          'Content-Type': 'application/json',
                      },
            body: body === undefined ? undefined : JSON.stringify(body),
        });
        const response = await withMcpFinanceActor(
            request,
            context.userId,
            dispatch,
        );
        const status = response.status;
        const payload = await response.json().catch(() => undefined);
        if (response.ok) {
            // Inline icons and internal blob locations can dwarf the actual mutation receipt.
            if (payload?.data && typeof payload.data === 'object') {
                if (path.startsWith('/documents/'))
                    delete payload.data.storagePath;
                if (path === '/customers' || path.startsWith('/customers/'))
                    delete payload.data.avatarImage;
            }
            return createJsonToolResult({
                status,
                ...(payload && typeof payload === 'object'
                    ? payload
                    : { data: payload ?? null }),
            });
        }

        const message = payload?.error ?? payload?.message;
        return createJsonErrorToolResult({
            status,
            error:
                status < 500 && typeof message === 'string'
                    ? message
                    : 'Numera could not complete this action.',
        });
    };
}
