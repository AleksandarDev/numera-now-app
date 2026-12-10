export const MCP_READ_SCOPE = 'numera:read';
export const MCP_WRITE_SCOPE = 'numera:write';
export const MCP_MANAGE_SCOPE = 'numera:manage';
export const MCP_FILE_READ_SCOPE = 'numera:files:read';
export const MCP_SESSION_SCOPE = 'numera:user';
export const MCP_OAUTH_ACCESS_TOKEN_PREFIX = 'numera_at_';

export const MCP_OAUTH_SCOPES = [
    MCP_READ_SCOPE,
    MCP_WRITE_SCOPE,
    MCP_MANAGE_SCOPE,
    MCP_FILE_READ_SCOPE,
] as const;

export type McpScope = (typeof MCP_OAUTH_SCOPES)[number];

export type McpOAuthConfig = {
    issuer: string;
    resource: string;
    metadataUrl: string;
};

export type OAuthClient = {
    clientId: string;
    name: string;
    redirectUris: string[];
};

export type AuthorizationRequest = {
    clientId: string;
    name: string;
    redirectUri: string;
    resource: string;
    scopes: McpScope[];
    state: string | null;
    codeChallenge: string;
};

export type OAuthTokens = {
    accessToken: string;
    refreshToken: string;
    expiresIn: number;
    scopes: McpScope[];
};

export const MCP_RESOURCE_PATH = '/api/mcp';
export const MCP_RESOURCE_METADATA_PATH = `/.well-known/oauth-protected-resource${MCP_RESOURCE_PATH}`;
export const MCP_OAUTH_ENDPOINT_PATH = `${MCP_RESOURCE_PATH}/oauth`;

const productionResource = `https://app.numera.now${MCP_RESOURCE_PATH}`;
const loopbackHosts = new Set(['localhost', '127.0.0.1', '[::1]']);

export const getMcpOAuthConfig = (request: Request): McpOAuthConfig | null => {
    const requestUrl = new URL(request.url);
    const previewHost = process.env.VERCEL_URL;
    const localRequest =
        process.env.NODE_ENV !== 'production' &&
        loopbackHosts.has(requestUrl.hostname);
    const defaultResource =
        process.env.VERCEL_ENV === 'preview' && previewHost
            ? `https://${previewHost}${MCP_RESOURCE_PATH}`
            : localRequest
              ? `${requestUrl.origin}${MCP_RESOURCE_PATH}`
              : productionResource;
    const resource = URL.parse(process.env.MCP_RESOURCE_URL ?? defaultResource);
    if (
        !resource ||
        resource.origin !== requestUrl.origin ||
        resource.href !== `${resource.origin}${MCP_RESOURCE_PATH}` ||
        (resource.protocol !== 'https:' &&
            !(
                resource.protocol === 'http:' &&
                loopbackHosts.has(resource.hostname)
            ))
    ) {
        return null;
    }

    return {
        issuer: resource.origin,
        resource: resource.href,
        metadataUrl: `${resource.origin}${MCP_RESOURCE_METADATA_PATH}`,
    };
};

export const protectedResourceMetadata = (config: McpOAuthConfig) => ({
    resource: config.resource,
    resource_name: 'Numera',
    authorization_servers: [config.issuer],
    scopes_supported: MCP_OAUTH_SCOPES,
    bearer_methods_supported: ['header'],
});

export const authorizationServerMetadata = (config: McpOAuthConfig) => {
    const endpoint = `${config.issuer}${MCP_OAUTH_ENDPOINT_PATH}`;
    return {
        issuer: config.issuer,
        authorization_endpoint: `${endpoint}/authorize`,
        token_endpoint: `${endpoint}/token`,
        registration_endpoint: `${endpoint}/register`,
        revocation_endpoint: `${endpoint}/revoke`,
        response_types_supported: ['code'],
        grant_types_supported: ['authorization_code', 'refresh_token'],
        code_challenge_methods_supported: ['S256'],
        token_endpoint_auth_methods_supported: ['none'],
        revocation_endpoint_auth_methods_supported: ['none'],
        scopes_supported: MCP_OAUTH_SCOPES,
        authorization_response_iss_parameter_supported: true,
    };
};

export const oauthMetadataResponse = (
    request: Request,
    metadata: (
        config: McpOAuthConfig,
    ) => ReturnType<
        typeof authorizationServerMetadata | typeof protectedResourceMetadata
    >,
) => {
    const config = getMcpOAuthConfig(request);
    return config
        ? Response.json(metadata(config), {
              headers: {
                  'Access-Control-Allow-Origin': '*',
                  'Cache-Control': 'public, max-age=300',
              },
          })
        : new Response(null, { status: 404 });
};

export const oauthCallback = (
    request: AuthorizationRequest,
    code: string | null,
) => {
    const callback = new URL(request.redirectUri);
    callback.searchParams.delete('code');
    callback.searchParams.delete('error');
    callback.searchParams.delete('state');
    if (code) {
        callback.searchParams.set('code', code);
    } else {
        callback.searchParams.set('error', 'access_denied');
    }
    if (request.state !== null) {
        callback.searchParams.set('state', request.state);
    }
    callback.searchParams.set('iss', new URL(request.resource).origin);
    return callback.href;
};
