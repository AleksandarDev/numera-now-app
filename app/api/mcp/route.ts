import { authenticateMcpRequest } from '@/lib/mcp/auth';
import {
    defaultMcpMutationServices,
    defaultMcpReadServices,
} from '@/lib/mcp/default-services';
import { handleMcpRequest } from '@/lib/mcp/http';
import { getMcpOAuthConfig } from '@/lib/mcp/oauth';
import { createNumeraMcpServer } from '@/lib/mcp/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const handleAuthenticatedMcpRequest = (request: Request) => {
    const oauth = getMcpOAuthConfig(request);
    return handleMcpRequest(request, {
        authenticate: (request) => authenticateMcpRequest(request, oauth),
        oauth,
        createServer: (context) =>
            createNumeraMcpServer(context, {
                readServices: defaultMcpReadServices,
                mutationServices: defaultMcpMutationServices,
            }),
    });
};

export const GET = handleAuthenticatedMcpRequest;
export const POST = handleAuthenticatedMcpRequest;
export const DELETE = handleAuthenticatedMcpRequest;
