import { handleMcpOAuthEndpoint } from '@/lib/mcp/oauth-endpoints';
import * as store from '@/lib/mcp/oauth-store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const handleRequest = async (
    request: Request,
    { params }: { params: Promise<{ endpoint: string }> },
) => handleMcpOAuthEndpoint(request, (await params).endpoint, store);

export const GET = handleRequest;
export const POST = handleRequest;
