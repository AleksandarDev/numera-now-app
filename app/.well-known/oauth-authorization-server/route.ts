import {
    authorizationServerMetadata,
    oauthMetadataResponse,
} from '@/lib/mcp/oauth';

export const GET = (request: Request) =>
    oauthMetadataResponse(request, authorizationServerMetadata);
