import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';

import {
    getMcpOAuthConfig,
    MCP_READ_SCOPE,
    MCP_WRITE_SCOPE,
    type McpScope,
    type OAuthTokens,
} from './oauth.ts';

type OAuthStore = Pick<
    typeof import('./oauth-store.ts'),
    | 'createClient'
    | 'getClient'
    | 'storeAuthorization'
    | 'exchangeAuthorizationCode'
    | 'refreshAccessToken'
    | 'revokeToken'
    | 'limitOAuthRequest'
>;

const MAX_BODY_BYTES = 16 * 1024;
const CLIENT_ID = /^numera_client_[\w-]{32}$/;
const PKCE_CHALLENGE = /^[A-Za-z0-9_-]{43}$/;
const PKCE_VERIFIER = /^[A-Za-z0-9._~-]{43,128}$/;
const LOOPBACK =
    /^(http:\/\/(?:localhost|127\.0\.0\.1|\[::1\]))(?::[0-9]+)?(?=[/?]|$)/;
const RESPONSE_PARAMETERS = [
    'code',
    'state',
    'iss',
    'error',
    'error_description',
    'error_uri',
];

const endpoints = {
    register: { method: 'POST', limit: 30, globalLimit: 500 },
    authorize: { method: 'GET', limit: 120, globalLimit: 3000 },
    token: { method: 'POST', limit: 1000, globalLimit: 10000 },
    revoke: { method: 'POST', limit: 100, globalLimit: 3000 },
} as const;

type Endpoint = keyof typeof endpoints;

const responseHeaders = {
    'Cache-Control': 'no-store',
    Pragma: 'no-cache',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
};

class OAuthRequestError extends Error {
    readonly code: string;
    readonly status: number;

    constructor(code: string, message: string, status = 400) {
        super(message);
        this.code = code;
        this.status = status;
    }
}

function invalidRequest(message: string): never {
    throw new OAuthRequestError('invalid_request', message);
}

function jsonResponse(data: unknown, status = 200) {
    return Response.json(data, { headers: responseHeaders, status });
}

function isAllowedRedirect(value: string) {
    if (/[\s\\#]/u.test(value)) return false;
    const url = URL.parse(value);
    const authority = /^[a-z]+:\/\/([^/?]+)/u.exec(value)?.[1];
    return Boolean(
        url &&
            authority &&
            !authority.includes('@') &&
            !url.hostname.includes('*') &&
            (url.protocol === 'https:' || LOOPBACK.test(value)) &&
            !RESPONSE_PARAMETERS.some((name) => url.searchParams.has(name)),
    );
}

function redirectMatches(registered: string, requested: string) {
    if (registered === requested) return true;
    if (!LOOPBACK.test(registered) || !LOOPBACK.test(requested)) return false;
    // RFC 8252 allows a variable port on loopback. Compare all other parts verbatim.
    return (
        registered.replace(LOOPBACK, '$1') === requested.replace(LOOPBACK, '$1')
    );
}

function parseScopes(value: string | null): McpScope[] {
    const scopes = new Set((value ?? '').split(' ').filter(Boolean));
    scopes.delete('offline_access');
    if (
        [...scopes].some(
            (scope) => scope !== MCP_READ_SCOPE && scope !== MCP_WRITE_SCOPE,
        )
    ) {
        throw new OAuthRequestError(
            'invalid_scope',
            'This scope is not supported.',
        );
    }
    return scopes.has(MCP_WRITE_SCOPE)
        ? [MCP_READ_SCOPE, MCP_WRITE_SCOPE]
        : [MCP_READ_SCOPE];
}

function requireResource(params: URLSearchParams, canonicalResource: string) {
    const resource = params.get('resource');
    if (resource !== null && resource !== canonicalResource) {
        throw new OAuthRequestError(
            'invalid_target',
            'The resource must be the Numera MCP URL.',
        );
    }
    return canonicalResource;
}

function uniqueParameters(params: URLSearchParams) {
    const keys = new Set<string>();
    for (const key of params.keys()) {
        if (keys.has(key))
            invalidRequest('Parameters must be supplied at most once.');
        keys.add(key);
    }
    return params;
}

async function readBody(request: Request, mediaType: string) {
    if (
        request.headers
            .get('content-type')
            ?.split(';')[0]
            .trim()
            .toLowerCase() !== mediaType
    ) {
        throw new OAuthRequestError(
            'invalid_request',
            `Use ${mediaType}.`,
            415,
        );
    }
    const body = request.body;
    if (!body) return invalidRequest('A request body is required.');
    if (Number(request.headers.get('content-length')) > MAX_BODY_BYTES) {
        throw new OAuthRequestError(
            'invalid_request',
            'Request body is too large.',
            413,
        );
    }

    const reader = body.getReader();
    const decoder = new TextDecoder('utf-8', { fatal: true });
    let bytes = 0;
    let result = '';
    try {
        while (true) {
            const chunk = await reader.read();
            if (chunk.done) return result + decoder.decode();
            bytes += chunk.value.byteLength;
            if (bytes > MAX_BODY_BYTES) {
                await reader.cancel();
                throw new OAuthRequestError(
                    'invalid_request',
                    'Request body is too large.',
                    413,
                );
            }
            result += decoder.decode(chunk.value, { stream: true });
        }
    } catch (error) {
        if (error instanceof OAuthRequestError) throw error;
        return invalidRequest('The request body must be valid UTF-8.');
    } finally {
        reader.releaseLock();
    }
}

const registrationSchema = z.object({
    client_name: z.string().max(512).optional(),
    redirect_uris: z.array(z.string().min(1).max(2048)).min(1).max(10),
    grant_types: z
        .array(z.enum(['authorization_code', 'refresh_token']))
        .optional(),
    response_types: z.array(z.literal('code')).optional(),
    token_endpoint_auth_method: z.literal('none').optional(),
});

async function register(request: Request, resource: string, store: OAuthStore) {
    const body = await readBody(request, 'application/json');
    let parsed: unknown;
    try {
        parsed = JSON.parse(body);
    } catch {
        throw new OAuthRequestError(
            'invalid_client_metadata',
            'Client metadata must be valid JSON.',
        );
    }
    const result = registrationSchema.safeParse(parsed);
    if (!result.success) {
        throw new OAuthRequestError(
            'invalid_client_metadata',
            'Register a public authorization-code client.',
        );
    }
    const redirectUris = [...new Set(result.data.redirect_uris)];
    if (redirectUris.some((uri) => !isAllowedRedirect(uri))) {
        throw new OAuthRequestError(
            'invalid_redirect_uri',
            'Use HTTPS or an HTTP loopback address for the redirect URI.',
        );
    }
    const clientId = `numera_client_${randomBytes(24).toString('base64url')}`;
    const name =
        result.data.client_name
            ?.replace(/[\p{Cc}\p{Cf}]/gu, ' ')
            .replace(/\s+/gu, ' ')
            .trim()
            .slice(0, 60)
            .trim() || 'MCP client';
    await store.createClient({ clientId, name, redirectUris }, resource);
    return jsonResponse(
        {
            client_id: clientId,
            client_id_issued_at: Math.floor(Date.now() / 1000),
            client_name: name,
            redirect_uris: redirectUris,
            grant_types: ['authorization_code', 'refresh_token'],
            response_types: ['code'],
            token_endpoint_auth_method: 'none',
        },
        201,
    );
}

async function requireClient(
    params: URLSearchParams,
    resource: string,
    store: OAuthStore,
) {
    const id = params.get('client_id');
    const client =
        id && CLIENT_ID.test(id) ? await store.getClient(id, resource) : null;
    if (!client)
        throw new OAuthRequestError(
            'invalid_client',
            'Register a public client before making this request.',
        );
    return client;
}

async function authorize(
    request: Request,
    issuer: string,
    resource: string,
    store: OAuthStore,
) {
    const url = new URL(request.url);
    if (url.search.length > MAX_BODY_BYTES)
        invalidRequest('The authorization request is too large.');
    const params = uniqueParameters(url.searchParams);
    requireResource(params, resource);
    const client = await requireClient(params, resource, store);
    const redirectUri = params.get('redirect_uri');
    if (
        !redirectUri ||
        redirectUri.length > 2048 ||
        !isAllowedRedirect(redirectUri) ||
        !client.redirectUris.some((uri) => redirectMatches(uri, redirectUri))
    ) {
        return invalidRequest('Use a registered redirect URI.');
    }
    if (params.get('response_type') !== 'code') {
        throw new OAuthRequestError(
            'unsupported_response_type',
            'Use response_type=code.',
        );
    }
    const state = params.get('state');
    if (
        state !== null &&
        (!state || state.length > 1024 || /[\p{Cc}\p{Cf}]/u.test(state))
    ) {
        return invalidRequest('The state parameter is invalid.');
    }
    const codeChallenge = params.get('code_challenge');
    if (
        !codeChallenge ||
        !PKCE_CHALLENGE.test(codeChallenge) ||
        params.get('code_challenge_method') !== 'S256'
    ) {
        return invalidRequest('Use an S256 PKCE code challenge.');
    }
    if (params.get('prompt')?.split(' ').includes('none')) {
        throw new OAuthRequestError(
            'interaction_required',
            'Numera approval is required.',
        );
    }
    const id = await store.storeAuthorization({
        clientId: client.clientId,
        name: client.name,
        redirectUri,
        resource,
        scopes: parseScopes(params.get('scope')),
        state,
        codeChallenge,
    });
    const consent = new URL('/mcp/authorize', issuer);
    consent.searchParams.set('request', id);
    return new Response(null, {
        status: 303,
        headers: { ...responseHeaders, Location: consent.href },
    });
}

async function tokenParameters(request: Request) {
    const params = uniqueParameters(
        new URLSearchParams(
            await readBody(request, 'application/x-www-form-urlencoded'),
        ),
    );
    if (params.has('client_secret') || request.headers.has('authorization')) {
        throw new OAuthRequestError(
            'invalid_client',
            'Use the public client ID without a secret.',
        );
    }
    return params;
}

function requireParameter(
    params: URLSearchParams,
    name: string,
    maxLength: number,
) {
    const value = params.get(name);
    if (!value || value.length > maxLength)
        return invalidRequest(`Supply a valid ${name}.`);
    return value;
}

async function token(request: Request, resource: string, store: OAuthStore) {
    const params = await tokenParameters(request);
    requireResource(params, resource);
    const { clientId } = await requireClient(params, resource, store);
    const grantType = params.get('grant_type');
    let result: OAuthTokens | null;
    if (grantType === 'authorization_code') {
        const code = requireParameter(params, 'code', 256);
        const redirectUri = requireParameter(params, 'redirect_uri', 2048);
        const verifier = params.get('code_verifier');
        if (!verifier || !PKCE_VERIFIER.test(verifier))
            return invalidRequest('Supply a valid PKCE verifier.');
        const codeChallenge = createHash('sha256')
            .update(verifier)
            .digest('base64url');
        result = await store.exchangeAuthorizationCode({
            code,
            clientId,
            redirectUri,
            resource,
            codeChallenge,
        });
    } else if (grantType === 'refresh_token') {
        const refreshToken = requireParameter(params, 'refresh_token', 256);
        const scope = params.get('scope');
        result = await store.refreshAccessToken({
            refreshToken,
            clientId,
            resource,
            scopes: scope === null ? undefined : parseScopes(scope),
        });
    } else {
        throw new OAuthRequestError(
            'unsupported_grant_type',
            'Use authorization_code or refresh_token.',
        );
    }
    if (!result)
        throw new OAuthRequestError(
            'invalid_grant',
            'The authorization grant is invalid or expired.',
        );
    return jsonResponse({
        access_token: result.accessToken,
        refresh_token: result.refreshToken,
        expires_in: result.expiresIn,
        token_type: 'Bearer',
        scope: result.scopes.join(' '),
    });
}

async function revoke(request: Request, resource: string, store: OAuthStore) {
    const params = await tokenParameters(request);
    requireResource(params, resource);
    const { clientId } = await requireClient(params, resource, store);
    const value = requireParameter(params, 'token', 256);
    await store.revokeToken({ token: value, clientId, resource });
    return new Response(null, { headers: responseHeaders, status: 200 });
}

function isOAuthEndpoint(value: string): value is Endpoint {
    return Object.hasOwn(endpoints, value);
}

export async function handleMcpOAuthEndpoint(
    request: Request,
    endpoint: string,
    store: OAuthStore,
) {
    const config = getMcpOAuthConfig(request);
    if (!config || !isOAuthEndpoint(endpoint))
        return new Response(null, { status: 404 });
    const { method, limit, globalLimit } = endpoints[endpoint];
    if (request.method !== method)
        return new Response(null, {
            status: 405,
            headers: { ...responseHeaders, Allow: method },
        });

    try {
        const ip =
            request.headers.get('x-vercel-forwarded-for') ??
            request.headers.get('x-forwarded-for') ??
            'unknown';
        const caller = createHash('sha256')
            .update(ip.split(',')[0].trim())
            .digest('base64url');
        const key = `${config.resource}:${endpoint}`;
        if (
            !(await store.limitOAuthRequest(`${key}:${caller}`, limit)) ||
            !(await store.limitOAuthRequest(`${key}:global`, globalLimit))
        ) {
            return Response.json(
                {
                    error: 'temporarily_unavailable',
                    error_description:
                        'Too many OAuth requests. Try again later.',
                },
                {
                    status: 429,
                    headers: {
                        ...responseHeaders,
                        'Retry-After': String(
                            3600 - (Math.floor(Date.now() / 1000) % 3600),
                        ),
                    },
                },
            );
        }

        switch (endpoint) {
            case 'register':
                return await register(request, config.resource, store);
            case 'authorize':
                return await authorize(
                    request,
                    config.issuer,
                    config.resource,
                    store,
                );
            case 'token':
                return await token(request, config.resource, store);
            case 'revoke':
                return await revoke(request, config.resource, store);
        }
    } catch (error) {
        if (error instanceof OAuthRequestError) {
            return jsonResponse(
                { error: error.code, error_description: error.message },
                error.status,
            );
        }
        console.error(`Numera MCP OAuth ${endpoint} failed.`);
        return jsonResponse(
            {
                error: 'server_error',
                error_description: 'The OAuth request could not be completed.',
            },
            500,
        );
    }
}
