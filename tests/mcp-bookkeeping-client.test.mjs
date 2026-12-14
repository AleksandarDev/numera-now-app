import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bookkeepingSession } from '../scripts/bookkeeping-mcp.mjs';

function fixture() {
    const calls = [];
    const catalog = async () => ({
        numera_whoami: { annotations: { readOnlyHint: true } },
        numera_list_customers: { annotations: { readOnlyHint: true } },
        numera_bulk_update_customers: { annotations: { readOnlyHint: false } },
    });
    const call = async (tool, args) => {
        calls.push({ tool, args });
        if (tool === 'numera_whoami')
            return {
                source: 'mcp',
                userId: 'fixture',
                accountLabel: 'ACME',
                scopes: ['numera:read', 'numera:manage'],
            };
        return { result: calls.length };
    };
    return { catalog, call, calls };
}

test('bookkeeping client checks identity before use and requires the expected account for writes', async () => {
    const adapter = fixture();
    await assert.rejects(
        bookkeepingSession({ ...adapter, expectedUser: 'other' }),
        /mismatch/,
    );
    const session = await bookkeepingSession(adapter);
    assert.equal(session.identity.accountLabel, 'ACME');
    const change = {
        tool: 'numera_bulk_update_customers',
        arguments: { preview: false },
    };
    await assert.rejects(session.run(change), /expect-user/);
    await assert.rejects(
        session.run({ tool: 'numera_unknown' }),
        /unavailable/,
    );
    await assert.rejects(
        session.run({ tool: 'stripe_api_write' }),
        /unavailable/,
    );
    assert.ok(adapter.calls.every((row) => row.tool === 'numera_whoami'));
    const checked = await bookkeepingSession({
        ...adapter,
        expectedUser: 'fixture',
    });
    await checked.run(change);
    assert.equal(adapter.calls.at(-1).tool, change.tool);
});

test('one task reuses Stripe discovery only for the same account, mode, operation and arguments', async () => {
    const adapter = fixture();
    const session = await bookkeepingSession(adapter);
    const args = {
        stripe_context: 'account',
        livemode: false,
        resource: 'fee tax invoices',
        intent: 'list',
    };
    const search = (extra) =>
        session.run({
            tool: 'stripe_api_search',
            arguments: { ...args, ...extra },
        });
    const first = await search({});
    assert.deepEqual(await search({}), first);
    assert.notDeepEqual(await search({ livemode: true }), first);
    assert.notDeepEqual(await search({ stripe_context: 'second' }), first);
    assert.notDeepEqual(await search({ intent: 'retrieve' }), first);
    const list = () => session.run({ tool: 'numera_list_customers' });
    assert.notDeepEqual(await list(), await list());
    assert.notDeepEqual(
        await (await bookkeepingSession(adapter)).run({
            tool: 'stripe_api_search',
            arguments: args,
        }),
        first,
    );
});
test('Codex fallback checks the project origin, uses one ephemeral thread and caches only discovery', async () => {
    const { codexSession } = await import('../scripts/bookkeeping-mcp.mjs');
    const rpcCalls = [];
    const rpc = async (method, params) => {
        rpcCalls.push({ method, params });
        if (method === 'thread/start') return { thread: { id: 'fixture' } };
        if (method === 'mcpServerStatus/list')
            return {
                data: [
                    {
                        name: params.serverName,
                        httpOrigin: 'https://app.numera.now',
                        authStatus: 'oAuth',
                        tools:
                            params.serverName === 'codex_apps'
                                ? { 'stripe.stripe_api_search': {} }
                                : await fixture().catalog(),
                    },
                ],
            };
        if (method === 'mcpServer/tool/call') {
            assert.equal(params.threadId, 'fixture');
            if (params.tool === 'numera_whoami')
                return {
                    structuredContent: { userId: 'fixture', source: 'mcp' },
                };
            return { content: [{ type: 'text', text: '{"found":true}' }] };
        }
    };
    const options = {
        server: 'numera_example',
        cwd: '/project',
        expectedUser: 'fixture',
        origin: 'https://app.numera.now',
    };
    const session = await codexSession(rpc, options);
    const request = {
        tool: 'stripe_api_search',
        arguments: {
            stripe_context: 'account',
            livemode: true,
            resource: 'fee tax invoices',
            intent: 'list',
        },
    };
    const results = await Promise.all([
        session.run(request),
        session.run(request),
    ]);
    assert.deepEqual(results, [{ found: true }, { found: true }]);
    assert.deepEqual(
        rpcCalls
            .filter((r) => r.method === 'thread/start')
            .map((r) => r.params),
        [{ ephemeral: true, cwd: '/project' }],
    );
    assert.equal(
        rpcCalls.filter((r) => r.params.tool === 'stripe.stripe_api_search')
            .length,
        1,
    );
    await assert.rejects(
        codexSession(rpc, { ...options, origin: 'https://wrong.test' }),
        /origin/,
    );
});
