import assert from 'node:assert/strict';
import { test } from 'node:test';
import { handleMcpRequest } from '../lib/mcp/http.ts';
import {
    authorizationServerMetadata,
    getMcpOAuthConfig,
    oauthCallback,
    oauthMetadataResponse,
    protectedResourceMetadata,
} from '../lib/mcp/oauth.ts';

const issuer = 'https://app.numera.now';
const resource = `${issuer}/api/mcp`;
const metadataUrl = `${issuer}/.well-known/oauth-protected-resource/api/mcp`;
const config = { issuer, resource, metadataUrl };

test('MCP challenges use read scope and discover the same resource and issuer', async () => {
    const request = new Request(resource);
    const oauth = getMcpOAuthConfig(request);
    assert.deepEqual(oauth, config);
    const unauthorized = await handleMcpRequest(request, {
        authenticate: async () => null,
        oauth,
    });
    assert.equal(unauthorized.status, 401);
    assert.equal(
        unauthorized.headers.get('WWW-Authenticate'),
        `Bearer resource_metadata="${metadataUrl}", scope="numera:read"`,
    );
    const resourceMetadata = await oauthMetadataResponse(
        new Request(metadataUrl),
        protectedResourceMetadata,
    ).json();
    assert.equal(resourceMetadata.resource, resource);
    assert.deepEqual(resourceMetadata.authorization_servers, [issuer]);
    assert.deepEqual(resourceMetadata.scopes_supported, [
        'numera:read',
        'numera:write',
        'numera:manage',
        'numera:files:read',
    ]);

    const serverMetadata = authorizationServerMetadata(oauth);
    assert.equal(serverMetadata.issuer, issuer);
    assert.equal(
        serverMetadata.registration_endpoint,
        `${resource}/oauth/register`,
    );
    assert.ok(serverMetadata.grant_types_supported.includes('refresh_token'));
    assert.deepEqual(serverMetadata.code_challenge_methods_supported, ['S256']);
    assert.equal(
        serverMetadata.authorization_response_iss_parameter_supported,
        true,
    );
});

test('MCP rejects a foreign Origin before authenticating', async () => {
    const response = await handleMcpRequest(
        new Request(resource, { headers: { Origin: 'https://example.net' } }),
        { authenticate: async () => assert.fail('Unexpected authentication') },
    );
    assert.equal(response.status, 403);
});

test('MCP does not advertise an issuer derived from an arbitrary host', () => {
    assert.equal(
        getMcpOAuthConfig(new Request('https://example.net/api/mcp')),
        null,
    );
});

test('consent callbacks bind the response to the issuer and preserve state', () => {
    const request = {
        redirectUri: 'http://127.0.0.1:8080/callback?test=1',
        resource,
        state: 'codex-state',
    };
    const approved = new URL(oauthCallback(request, 'one-time-code'));
    assert.equal(approved.origin, 'http://127.0.0.1:8080');
    assert.equal(approved.searchParams.get('test'), '1');
    assert.equal(approved.searchParams.get('code'), 'one-time-code');
    assert.equal(approved.searchParams.get('state'), 'codex-state');
    assert.equal(approved.searchParams.get('iss'), issuer);
    const denied = new URL(oauthCallback(request, null));
    assert.equal(denied.searchParams.get('error'), 'access_denied');
    assert.equal(denied.searchParams.has('code'), false);
    assert.equal(denied.searchParams.get('iss'), issuer);
});
