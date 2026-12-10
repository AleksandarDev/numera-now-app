import {
    oauthMetadataResponse,
    protectedResourceMetadata,
} from '@/lib/mcp/oauth';

export const GET = (request: Request) =>
    oauthMetadataResponse(request, protectedResourceMetadata);
