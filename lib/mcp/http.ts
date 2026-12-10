import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import type { NumeraMcpContext } from './context.ts';
import { MCP_READ_SCOPE, type McpOAuthConfig } from './oauth.ts';
import { createNumeraMcpServer } from './server.ts';

export type McpAuthenticator = (
    request: Request,
) => Promise<NumeraMcpContext | null>;

export type HandleMcpRequestOptions = {
    authenticate: McpAuthenticator;
    createServer?: (context: NumeraMcpContext) => McpServer;
    oauth?: McpOAuthConfig | null;
};

export const createUnauthorizedMcpResponse = (
    oauth?: McpOAuthConfig | null,
    tokenPresented = false,
) => {
    const headers = new Headers({ 'Cache-Control': 'no-store' });
    if (oauth) {
        const error = tokenPresented ? ', error="invalid_token"' : '';
        headers.set(
            'WWW-Authenticate',
            `Bearer resource_metadata="${oauth.metadataUrl}", scope="${MCP_READ_SCOPE}"${error}`,
        );
    }
    return Response.json(
        {
            jsonrpc: '2.0',
            id: null,
            error: {
                code: -32001,
                message: 'Unauthorized.',
            },
        },
        { status: 401, headers },
    );
};

export const handleMcpRequest = async (
    request: Request,
    options: HandleMcpRequestOptions,
) => {
    const origin = request.headers.get('Origin');
    if (origin && origin !== new URL(request.url).origin) {
        return new Response('Forbidden', { status: 403 });
    }
    const context = await options.authenticate(request);

    if (!context) {
        return createUnauthorizedMcpResponse(
            options.oauth,
            request.headers.has('Authorization'),
        );
    }

    const server = (options.createServer ?? createNumeraMcpServer)(context);
    const transport = new WebStandardStreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
    });

    await server.connect(transport);

    try {
        return await transport.handleRequest(request, {
            authInfo: context.authInfo,
        });
    } finally {
        await server.close();
    }
};
