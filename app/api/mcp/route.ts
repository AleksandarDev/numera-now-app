import { app as financeApi } from '@/app/api/[[...route]]/app';
import { authenticateMcpRequest } from '@/lib/mcp/auth';
import {
    defaultMcpMutationServices,
    defaultMcpReadServices,
} from '@/lib/mcp/default-services';
import { createMcpFinanceCall } from '@/lib/mcp/finance-tool-dispatcher';
import { handleMcpRequest } from '@/lib/mcp/http';
import { getMcpOAuthConfig } from '@/lib/mcp/oauth';
import { createNumeraMcpServer } from '@/lib/mcp/server';
import { bookkeepingServices } from '@/lib/services/mcp-bookkeeping';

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
                bookkeeping: bookkeepingServices,
                mutationServices: defaultMcpMutationServices,
                callFinance: createMcpFinanceCall(context, (req) =>
                    Promise.resolve(financeApi.fetch(req)),
                ),
            }),
    });
};

export const GET = handleAuthenticatedMcpRequest;
export const POST = handleAuthenticatedMcpRequest;
export const DELETE = handleAuthenticatedMcpRequest;
