import assert from 'node:assert/strict';
import { test } from 'node:test';

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

import { createJsonToolResult } from '../lib/mcp/context.ts';
import {
    registerTransactionMcpReadTools,
    registerTransactionMcpWriteTools,
} from '../lib/mcp/transaction-tools.ts';

async function connect(testContext) {
    const calls = [];
    const dispatch = async (call) => {
        calls.push(call);
        return createJsonToolResult({ ok: true });
    };
    const server = new McpServer({ name: 'transactions', version: '1' });
    registerTransactionMcpReadTools(server, dispatch);
    registerTransactionMcpWriteTools(server, dispatch);
    const client = new Client({ name: 'test', version: '1' });
    const [clientTransport, serverTransport] =
        InMemoryTransport.createLinkedPair();

    await server.connect(serverTransport);
    await client.connect(clientTransport);
    testContext.after(async () => {
        await client.close();
        await server.close();
    });
    const callTool = (name, args) => client.callTool({ name, arguments: args });
    return { calls, callTool };
}

test('transaction edits are sparse and reconciliation uses the guarded status patch', async (t) => {
    const { callTool, calls } = await connect(t);
    await callTool('numera_update_transaction', {
        id: 'transaction_test',
        tagIds: [],
        notes: 'Updated',
    });
    await callTool('numera_reconcile_transaction', { id: 'transaction_test' });
    assert.deepEqual(calls, [
        {
            method: 'PATCH',
            path: '/transactions/transaction_test',
            body: { tagIds: [], notes: 'Updated' },
        },
        {
            method: 'PATCH',
            path: '/transactions/transaction_test',
            body: { status: 'reconciled' },
        },
    ]);
});

test('CSV import normalizes decimal amounts and quoted fields before writing', async (t) => {
    const { callTool, calls } = await connect(t);
    const result = await callTool('numera_import_transactions', {
        csv: 'date,amount,payee\n2026-03-01,10.125,"Partner, LLC"\n2026-03-02,-5.34,Vendor',
        defaultAccountId: 'account_test',
    });
    assert.notEqual(result.isError, true);
    assert.deepEqual(
        calls.map(({ method, path, body }) => ({
            method,
            path,
            body: JSON.parse(JSON.stringify(body)),
        })),
        [
            {
                method: 'POST',
                path: '/transactions/bulk-create',
                body: [
                    {
                        date: '2026-03-01',
                        amount: 10125,
                        payee: 'Partner, LLC',
                        accountId: 'account_test',
                        status: 'draft',
                    },
                    {
                        date: '2026-03-02',
                        amount: -5340,
                        payee: 'Vendor',
                        accountId: 'account_test',
                        status: 'draft',
                    },
                ],
            },
        ],
    );
});

test('CSV import validates every row before dispatch and paths reject slash IDs', async (t) => {
    const { callTool, calls } = await connect(t);
    const result = await callTool('numera_import_transactions', {
        csv: 'date,amount\n2026-03-01,1.00\n2026-03-30,bad',
    });
    assert.equal(result.isError, true);
    assert.match(result.content[0].text, /Invalid data row 2/);
    const badId = await callTool('numera_split_transaction', {
        id: 'another/path',
        splits: [
            { amount: 500, accountId: 'account_test' },
            { amount: 500, accountId: 'account_test' },
        ],
    }).catch((error) => ({ isError: true, error }));
    assert.equal(badId.isError, true);
    assert.deepEqual(calls, []);
});
