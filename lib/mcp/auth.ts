import { clerkClient } from '@clerk/nextjs/server';

import { MCP_SOURCE, type NumeraMcpContext } from './context.ts';
import {
    MCP_OAUTH_ACCESS_TOKEN_PREFIX,
    MCP_READ_SCOPE,
    MCP_SESSION_SCOPE,
    type McpOAuthConfig,
} from './oauth.ts';
import { verifyAccessToken } from './oauth-store.ts';

export const authenticateMcpRequest = async (
    request: Request,
    oauth: McpOAuthConfig | null,
): Promise<NumeraMcpContext | null> => {
    const token = request.headers
        .get('Authorization')
        ?.match(/^Bearer ([^\s,]+)$/i)?.[1];
    if (token?.startsWith(MCP_OAUTH_ACCESS_TOKEN_PREFIX)) {
        if (!oauth) return null;

        const grant = await verifyAccessToken(token, oauth.resource);
        if (!grant?.scopes.includes(MCP_READ_SCOPE)) return null;

        return {
            userId: grant.userId,
            source: MCP_SOURCE,
            authInfo: {
                token,
                clientId: grant.clientId,
                scopes: grant.scopes,
                expiresAt: grant.expiresAt,
                resource: new URL(oauth.resource),
            },
        };
    }

    const client = await clerkClient();
    const requestState = await client.authenticateRequest(request, {
        acceptsToken: 'session_token',
    });

    if (!requestState.isAuthenticated) {
        return null;
    }

    const { userId } = requestState.toAuth();

    if (!userId) {
        return null;
    }

    return {
        userId,
        source: MCP_SOURCE,
        authInfo: {
            token: requestState.token,
            clientId: userId,
            scopes: [MCP_SESSION_SCOPE],
            extra: {
                userId,
                clerkTokenType: requestState.tokenType,
            },
        },
    };
};
