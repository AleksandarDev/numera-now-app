import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';

import { handleMcpOAuthEndpoint } from '../lib/mcp/oauth-endpoints.ts';

const origin = 'https://app.numera.now';
const resource = `${origin}/api/mcp`;
const callback = 'http://127.0.0.1:23456/callback?test=1';
const verifier = 'x'.repeat(43);
const challenge = createHash('sha256').update(verifier).digest('base64url');

function fixture() {
    const clients = new Map();
    const calls = [];
    const tokens = {
        accessToken: 'access-token',
        refreshToken: 'refresh-token',
        expiresIn: 3600,
        scopes: ['numera:read'],
    };
    const store = {
        async createClient(client, target) {
            assert.equal(target, resource);
            clients.set(client.clientId, client);
        },
        async getClient(clientId, target) {
            assert.equal(target, resource);
            return clients.get(clientId) ?? null;
        },
        async storeAuthorization(authorization) {
            calls.push(['authorize', authorization]);
            return 'request-id';
        },
        async exchangeAuthorizationCode(input) {
            calls.push(['exchange', input]);
            return input.codeChallenge === challenge ? tokens : null;
        },
        async refreshAccessToken(input) {
            calls.push(['refresh', input]);
            return { ...tokens, accessToken: 'new-access-token' };
        },
        async revokeToken(input) {
            calls.push(['revoke', input]);
        },
        async limitOAuthRequest() {
            return true;
        },
    };

    const request = (endpoint, init = {}, query) =>
        handleMcpOAuthEndpoint(
            new Request(
                `${resource}/oauth/${endpoint}${query ? `?${query}` : ''}`,
                init,
            ),
            endpoint,
            store,
        );

    const register = (overrides = {}) =>
        request('register', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                client_name: 'Codex',
                redirect_uris: ['http://127.0.0.1/callback?test=1'],
                grant_types: ['authorization_code', 'refresh_token'],
                response_types: ['code'],
                token_endpoint_auth_method: 'none',
                ...overrides,
            }),
        });

    const form = (endpoint, input) =>
        request(endpoint, { method: 'POST', body: new URLSearchParams(input) });

    return { calls, form, register, request, store };
}

test('public registration and authorization support a loopback port chosen by the client', async () => {
    const { calls, register, request } = fixture();
    const registration = await register({ client_name: '  Codex\u202e ' });
    assert.equal(registration.status, 201);
    assert.equal(registration.headers.get('cache-control'), 'no-store');
    const client = await registration.json();
    assert.match(client.client_id, /^numera_client_[\w-]{32}$/);
    assert.equal(client.client_name, 'Codex');
    assert.equal(client.token_endpoint_auth_method, 'none');
    assert.equal(client.client_secret, undefined);

    const params = new URLSearchParams({
        client_id: client.client_id,
        redirect_uri: callback,
        response_type: 'code',
        code_challenge_method: 'S256',
        code_challenge: challenge,
        state: 'request-state',
        resource,
        scope: 'offline_access numera:files:read numera:manage',
    });
    const authorization = await request('authorize', {}, params);
    assert.equal(authorization.status, 303);
    assert.equal(
        authorization.headers.get('location'),
        `${origin}/mcp/authorize?request=request-id`,
    );
    assert.deepEqual(calls, [
        [
            'authorize',
            {
                clientId: client.client_id,
                name: 'Codex',
                redirectUri: callback,
                resource,
                scopes: ['numera:read', 'numera:manage', 'numera:files:read'],
                state: 'request-state',
                codeChallenge: challenge,
            },
        ],
    ]);

    for (const [key, value] of [
        ['redirect_uri', 'https://unregistered.example/callback'],
        ['redirect_uri', 'http://127.0.0.1:23456/other/../callback?test=1'],
        ['redirect_uri', 'http://localhost:23456/callback?test=1'],
        ['redirect_uri', 'http://127.0.0.1:23456/callback?test=0'],
        ['code_challenge_method', 'plain'],
        ['resource', 'https://other.example/api/mcp'],
        ['scope', 'numera:user'],
    ]) {
        const invalid = new URLSearchParams(params);
        invalid.set(key, value);
        const rejection = await request('authorize', {}, invalid);
        assert.equal(rejection.status, 400, `${key}=${value}`);
        assert.equal(rejection.headers.get('location'), null);
    }
    params.append('state', 'duplicate-state');
    assert.equal((await request('authorize', {}, params)).status, 400);
    assert.equal(calls.length, 1);
});

test('token exchange hashes the verifier and refresh and revoke are bound to the client and resource', async () => {
    const { calls, form, register } = fixture();
    const { client_id: clientId } = await (await register()).json();
    const params = {
        client_id: clientId,
        redirect_uri: callback,
        grant_type: 'authorization_code',
        code: 'code',
        code_verifier: verifier,
    };
    const exchange = await form('token', params);
    assert.equal(exchange.status, 200);
    assert.deepEqual(await exchange.json(), {
        access_token: 'access-token',
        refresh_token: 'refresh-token',
        expires_in: 3600,
        token_type: 'Bearer',
        scope: 'numera:read',
    });
    assert.deepEqual(calls.shift(), [
        'exchange',
        {
            code: 'code',
            clientId,
            redirectUri: callback,
            resource,
            codeChallenge: challenge,
        },
    ]);
    const wrongVerifier = await form('token', {
        ...params,
        code_verifier: 'y'.repeat(43),
    });
    assert.equal(wrongVerifier.status, 400);
    assert.equal((await wrongVerifier.json()).error, 'invalid_grant');
    assert.equal(calls.shift()[0], 'exchange');

    const refresh = await form('token', {
        client_id: clientId,
        grant_type: 'refresh_token',
        refresh_token: 'refresh-token',
    });
    assert.equal((await refresh.json()).access_token, 'new-access-token');
    assert.deepEqual(calls.shift(), [
        'refresh',
        {
            clientId,
            resource,
            refreshToken: 'refresh-token',
            scopes: undefined,
        },
    ]);

    const revoked = await form('revoke', {
        client_id: clientId,
        token: 'refresh-token',
    });
    assert.equal(revoked.status, 200);
    assert.deepEqual(calls.shift(), [
        'revoke',
        { clientId, resource, token: 'refresh-token' },
    ]);
});

test('rejects invalid client callback schemes, oversized bodies, and rate-limited requests', async () => {
    const { register, request, store } = fixture();
    const badRegistration = await register({
        redirect_uris: ['http://external.example/callback'],
    });
    assert.equal(badRegistration.status, 400);
    assert.equal((await badRegistration.json()).error, 'invalid_redirect_uri');

    const oversized = await request('register', {
        method: 'POST',
        body: JSON.stringify({ client_name: 'x'.repeat(17_000) }),
        headers: { 'Content-Type': 'application/json' },
    });
    assert.equal(oversized.status, 413);
    assert.equal((await oversized.json()).error, 'invalid_request');

    store.limitOAuthRequest = async () => false;
    const limited = await register();
    assert.equal(limited.status, 429);
    assert.ok(Number(limited.headers.get('retry-after')) > 0);
});
