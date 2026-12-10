import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Hono } from 'hono';
import {
    getAuth,
    getFinanceRouteSource,
    getMcpFinanceActor,
} from '../lib/finance-route-auth.ts';
import { createMcpFinanceCall } from '../lib/mcp/finance-tool-dispatcher.ts';

const createContext = (userId, scopes = ['numera:read']) => ({
    userId,
    source: 'mcp',
    authInfo: { token: 'test-token', clientId: 'test-client', scopes },
});

test('expanded operations require the scope they requested at consent', async () => {
    const calls = [];
    const dispatch = async (request) => {
        calls.push(request);
        return Response.json({ data: { id: 'resource' } });
    };
    const read = createMcpFinanceCall(createContext('user'), dispatch);
    const existingWrite = createMcpFinanceCall(
        createContext('user', ['numera:read', 'numera:write']),
        dispatch,
    );
    const manage = createMcpFinanceCall(
        createContext('user', ['numera:read', 'numera:manage']),
        dispatch,
    );
    const files = createMcpFinanceCall(
        createContext('user', ['numera:read', 'numera:files:read']),
        dispatch,
    );

    assert.equal(
        (await read({ method: 'GET', path: '/reports/balance-sheet' })).isError,
        undefined,
    );
    const edit = { method: 'PATCH', path: '/transactions/record', body: {} };
    assert.equal((await read(edit)).isError, true);
    assert.equal((await existingWrite(edit)).isError, true);
    assert.equal((await manage(edit)).isError, undefined);
    const download = { method: 'GET', path: '/documents/file/download-url' };
    assert.equal((await manage(download)).isError, true);
    assert.equal((await files(download)).isError, undefined);
    assert.equal(
        (await manage({ method: 'POST', path: '/settings/api-keys' })).isError,
        true,
    );
    assert.equal(
        (await manage({ method: 'PATCH', path: '/transactions/../settings' }))
            .isError,
        true,
    );
    assert.deepEqual(
        calls.map((request) => new URL(request.url).pathname),
        [
            '/api/reports/balance-sheet',
            '/api/transactions/record',
            '/api/documents/file/download-url',
        ],
    );
});

test('finance route identity is bound to the exact internal request', async () => {
    const app = new Hono();
    app.get('/api/reports/balance-sheet', async (ctx) => {
        if (!getMcpFinanceActor(ctx)) return ctx.json({ error: 'Denied' }, 401);
        await Promise.resolve();
        return ctx.json({
            userId: getAuth(ctx).userId,
            source: getFinanceRouteSource(ctx, 'public'),
            asOf: ctx.req.query('asOf'),
        });
    });
    const forged = await app.request('/api/reports/balance-sheet', {
        headers: { 'x-mcp-user-id': 'victim' },
    });
    assert.equal(forged.status, 401);

    const calls = ['one', 'two'].map((id) =>
        createMcpFinanceCall(createContext(id), (request) =>
            app.fetch(request),
        ),
    );
    const results = await Promise.all(
        calls.map((call) =>
            call({
                method: 'GET',
                path: '/reports/balance-sheet',
                query: { asOf: '2026-01-31' },
            }),
        ),
    );
    assert.deepEqual(
        results.map((result) => result.structuredContent),
        [
            { asOf: '2026-01-31', source: 'mcp', status: 200, userId: 'one' },
            { asOf: '2026-01-31', source: 'mcp', status: 200, userId: 'two' },
        ],
    );
});
