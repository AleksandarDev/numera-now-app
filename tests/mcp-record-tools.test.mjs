import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import {
    createAccountPayload,
    createTagPayload,
    updateAccountPayload,
    updateCustomerPayload,
    updateTagPayload,
} from '../lib/finance-record-schemas.ts';
import { createJsonToolResult } from '../lib/mcp/context.ts';
import { registerRecordMcpWriteTools } from '../lib/mcp/record-tools.ts';

const connectRecordTools = async (testContext) => {
    const calls = [];
    const server = new McpServer({
        name: 'numera-record-tools',
        version: '1.0.0',
    });
    const client = new Client({
        name: 'numera-record-test',
        version: '1.0.0',
    });
    registerRecordMcpWriteTools(server, async (request) => {
        calls.push(request);
        return createJsonToolResult({ ok: true });
    });

    const [clientTransport, serverTransport] =
        InMemoryTransport.createLinkedPair();
    testContext.after(async () => {
        await client.close();
        await server.close();
    });
    await server.connect(serverTransport);
    await client.connect(clientTransport);

    return { client, calls };
};

test('record MCP tools dispatch creation and explicit partial edits', async (t) => {
    const { client, calls } = await connectRecordTools(t);

    const requests = [
        {
            name: 'numera_create_account',
            arguments: {
                name: 'Bank',
                accountType: 'debit',
                accountClass: 'asset',
                openingBalance: 250000,
            },
            expected: {
                method: 'POST',
                path: '/accounts',
                body: {
                    name: 'Bank',
                    accountType: 'debit',
                    accountClass: 'asset',
                    openingBalance: 250000,
                },
            },
        },
        {
            name: 'numera_update_account',
            arguments: { id: 'account_123', changes: { name: 'Savings' } },
            expected: {
                method: 'PATCH',
                path: '/accounts/account_123',
                body: { name: 'Savings' },
            },
        },
        {
            name: 'numera_create_customer',
            arguments: { name: 'Acme', friendlyName: 'Acme HR', country: 'HR' },
            expected: {
                method: 'POST',
                path: '/customers',
                body: {
                    name: 'Acme',
                    friendlyName: 'Acme HR',
                    country: 'HR',
                },
            },
        },
        {
            name: 'numera_update_customer',
            arguments: { id: 'customer_123', changes: { website: null } },
            expected: {
                method: 'PATCH',
                path: '/customers/customer_123',
                body: { website: null },
            },
        },
        {
            name: 'numera_create_tag',
            arguments: { name: 'Imported', tagType: 'source' },
            expected: {
                method: 'POST',
                path: '/tags',
                body: { name: 'Imported', tagType: 'source' },
            },
        },
        {
            name: 'numera_update_tag',
            arguments: { id: 'tag_123', changes: { name: 'Travel' } },
            expected: {
                method: 'PATCH',
                path: '/tags/tag_123',
                body: { name: 'Travel' },
            },
        },
    ];

    for (const { expected, ...request } of requests) {
        const result = await client.callTool(request);
        assert.equal(result.structuredContent?.ok, true);
        assert.deepEqual(calls.at(-1), expected);
    }

    assert.equal(calls.length, 6);
});

test('record MCP tools reject owner and lifecycle fields and empty edits', async (t) => {
    const { client, calls } = await connectRecordTools(t);

    for (const request of [
        {
            name: 'numera_create_account',
            arguments: { name: 'Bank', userId: 'other-user' },
        },
        {
            name: 'numera_update_account',
            arguments: {
                id: 'account_123',
                changes: { systemRole: 'retained_earnings' },
            },
        },
        {
            name: 'numera_update_customer',
            arguments: {
                id: 'customer_123',
                changes: { name: 'Acme', isDeleted: true },
            },
        },
        {
            name: 'numera_update_tag',
            arguments: { id: 'tag_123', changes: {} },
        },
    ]) {
        const result = await client.callTool(request);
        assert.equal(result.isError, true);
    }
    assert.deepEqual(calls, []);
});

test('shared record payloads keep creation defaults out of partial edits', () => {
    assert.deepEqual(createAccountPayload.parse({ name: 'Bank' }), {
        name: 'Bank',
        accountType: 'neutral',
        openingBalance: 0,
    });
    assert.deepEqual(createTagPayload.parse({ name: 'Tag' }), {
        name: 'Tag',
        tagType: 'general',
    });
    assert.deepEqual(updateAccountPayload.parse({ code: null }), {
        code: null,
    });
    assert.deepEqual(updateTagPayload.parse({ color: null }), { color: null });
    assert.deepEqual(updateCustomerPayload.parse({ contactTelephone: '123' }), {
        contactTelephone: '123',
    });
});
