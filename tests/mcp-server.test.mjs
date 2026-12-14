import assert from 'node:assert/strict';
import { test } from 'node:test';

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';

import { MCP_SOURCE } from '../lib/mcp/context.ts';
import {
    createUnauthorizedMcpResponse,
    handleMcpRequest,
} from '../lib/mcp/http.ts';
import { createNumeraMcpServer } from '../lib/mcp/server.ts';

const createTestContext = (scopes = ['numera:user']) => ({
    userId: 'user_test_123',
    source: MCP_SOURCE,
    authInfo: {
        token: 'test-token',
        clientId: 'user_test_123',
        scopes,
        extra: {
            userId: 'user_test_123',
        },
    },
});

const createMockReadServices = () => {
    const calls = [];
    const createService = (name, result) => async (input) => {
        calls.push({ name, input });
        return result;
    };

    return {
        calls,
        services: {
            listTransactions: createService('listTransactions', []),
            getTransaction: createService('getTransaction', null),
            listCustomers: createService('listCustomers', [
                { id: 'customer_1', name: 'ACME' },
            ]),
            getCustomer: createService('getCustomer', null),
            listCustomerIbans: createService('listCustomerIbans', []),
            listAccounts: createService('listAccounts', []),
            getAccount: createService('getAccount', null),
            listTags: createService('listTags', []),
            getTag: createService('getTag', null),
            listDocuments: createService('listDocuments', []),
            getDocument: createService('getDocument', null),
            listAuditEvents: createService('listAuditEvents', []),
        },
    };
};

const createMockMutationServices = () => {
    const calls = [];
    const createService = (name, result) => async (input) => {
        calls.push({ name, input });
        return result;
    };

    return {
        calls,
        services: {
            deleteTransaction: createService('deleteTransaction', {
                ok: true,
                data: [{ id: 'transaction_1', deletedAt: '2026-06-30' }],
            }),
            restoreTransaction: createService('restoreTransaction', {
                ok: true,
                data: [{ id: 'transaction_1', deletedAt: null }],
            }),
            purgeTransaction: createService('purgeTransaction', {
                ok: false,
                status: 400,
                error: 'Permanent purge requires confirm: true.',
            }),
            deleteCustomer: createService('deleteCustomer', {
                ok: true,
                data: { id: 'customer_1', isDeleted: true },
            }),
            restoreCustomer: createService('restoreCustomer', {
                ok: true,
                data: { id: 'customer_1', isDeleted: false },
            }),
            deleteDocument: createService('deleteDocument', {
                ok: true,
                data: { id: 'document_1', isDeleted: true },
            }),
            restoreDocument: createService('restoreDocument', {
                ok: true,
                data: { id: 'document_1', isDeleted: false },
            }),
            purgeDocument: createService('purgeDocument', {
                ok: true,
                data: { id: 'document_1' },
            }),
        },
    };
};

const connectWithScopes = async (testContext, scopes, callFinance) => {
    const mutations = createMockMutationServices();
    const server = createNumeraMcpServer(createTestContext(scopes), {
        readServices: createMockReadServices().services,
        mutationServices: mutations.services,
        callFinance,
    });
    const client = new Client({ name: 'numera-test-client', version: '0.1.0' });
    const [clientTransport, serverTransport] =
        InMemoryTransport.createLinkedPair();

    testContext.after(async () => {
        await client.close();
        await server.close();
    });
    await server.connect(serverTransport);
    await client.connect(clientTransport);

    return { client, mutationCalls: mutations.calls };
};

test('unauthorized MCP response is a JSON-RPC error response', async () => {
    const response = createUnauthorizedMcpResponse();

    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), {
        jsonrpc: '2.0',
        id: null,
        error: {
            code: -32001,
            message: 'Unauthorized.',
        },
    });
});

test('MCP request handler rejects unauthenticated requests before transport handling', async () => {
    const response = await handleMcpRequest(
        new Request('https://app.test/api/mcp'),
        {
            authenticate: async () => null,
        },
    );

    assert.equal(response.status, 401);
});

test('base MCP server registers authenticated whoami tool', async () => {
    const read = createMockReadServices();
    const mutations = createMockMutationServices();
    const server = createNumeraMcpServer(createTestContext(), {
        readServices: read.services,
        mutationServices: mutations.services,
    });
    const client = new Client({
        name: 'numera-test-client',
        version: '0.1.0',
    });
    const [clientTransport, serverTransport] =
        InMemoryTransport.createLinkedPair();

    await server.connect(serverTransport);
    await client.connect(clientTransport);

    try {
        const tools = await client.listTools();
        assert.ok(
            tools.tools.some((tool) => tool.name === 'numera_whoami'),
            'expected numera_whoami to be listed',
        );
        assert.ok(
            tools.tools.some((tool) => tool.name === 'numera_list_customers'),
            'expected numera_list_customers to be listed',
        );
        assert.ok(
            tools.tools.some(
                (tool) => tool.name === 'numera_delete_transaction',
            ),
            'expected numera_delete_transaction to be listed',
        );

        const result = await client.callTool({
            name: 'numera_whoami',
            arguments: {},
        });

        assert.deepEqual(result.structuredContent, {
            userId: 'user_test_123',
            source: MCP_SOURCE,
            scopes: ['numera:user'],
            accountLabel: 'user_test_123',
        });

        const customersResult = await client.callTool({
            name: 'numera_list_customers',
            arguments: {
                search: 'ACME',
                limit: 5,
            },
        });

        assert.deepEqual(customersResult.structuredContent, {
            entity: 'customers',
            data: [
                {
                    id: 'customer_1',
                    name: 'ACME',
                    isComplete: false,
                    missingRequiredFields: [
                        'vatNumber',
                        'address',
                        'contactEmail',
                        'contactTelephone',
                        'country',
                    ],
                    missingOptionalFields: [],
                },
            ],
            hasMore: false,
            nextOffset: null,
        });
        assert.deepEqual(read.calls, [
            {
                name: 'listCustomers',
                input: {
                    userId: 'user_test_123',
                    search: 'ACME',
                    limit: 5,
                    lookahead: true,
                    includeAvatar: false,
                },
            },
        ]);

        const deleteResult = await client.callTool({
            name: 'numera_delete_transaction',
            arguments: {
                id: 'transaction_1',
                reason: 'Duplicate imported transaction',
            },
        });

        assert.deepEqual(deleteResult.structuredContent, {
            entity: 'transaction',
            ok: true,
            data: [{ id: 'transaction_1', deletedAt: '2026-06-30' }],
        });
        assert.deepEqual(mutations.calls[0], {
            name: 'deleteTransaction',
            input: {
                userId: 'user_test_123',
                id: 'transaction_1',
                reason: 'Duplicate imported transaction',
            },
        });

        const purgeResult = await client.callTool({
            name: 'numera_purge_transaction',
            arguments: {
                id: 'transaction_1',
                confirm: true,
            },
        });

        assert.equal(purgeResult.isError, true);
        assert.deepEqual(purgeResult.structuredContent, {
            entity: 'transaction',
            ok: false,
            status: 400,
            error: 'Permanent purge requires confirm: true.',
        });
    } finally {
        await client.close();
        await server.close();
    }
});

test('OAuth read scope cannot discover or call mutation tools', async (t) => {
    const { client, mutationCalls } = await connectWithScopes(t, [
        'numera:read',
    ]);
    const { tools } = await client.listTools();
    assert.ok(tools.some((tool) => tool.name === 'numera_list_customers'));
    assert.ok(tools.every((tool) => tool.annotations?.readOnlyHint === true));

    const result = await client.callTool({
        name: 'numera_delete_transaction',
        arguments: { id: 'transaction_1' },
    });
    assert.equal(result.isError, true);
    assert.match(result.content[0].text, /not found/);
    assert.deepEqual(mutationCalls, []);
});

test('OAuth write scope exposes mutations with the existing purge confirmation', async (t) => {
    const { client, mutationCalls } = await connectWithScopes(t, [
        'numera:read',
        'numera:write',
    ]);
    const { tools } = await client.listTools();
    assert.ok(tools.some((tool) => tool.name === 'numera_delete_transaction'));
    assert.ok(tools.some((tool) => tool.name === 'numera_purge_document'));

    const purge = await client.callTool({
        name: 'numera_purge_document',
        arguments: { id: 'document_1' },
    });
    assert.equal(purge.isError, true);
    assert.deepEqual(mutationCalls, []);

    const result = await client.callTool({
        name: 'numera_delete_transaction',
        arguments: { id: 'transaction_1' },
    });
    assert.equal(result.structuredContent.ok, true);
    assert.deepEqual(mutationCalls, [
        {
            name: 'deleteTransaction',
            input: { userId: 'user_test_123', id: 'transaction_1' },
        },
    ]);
});

test('expanded MCP capabilities get tool discovery only after separate consent', async (t) => {
    const calls = [];
    const callFinance = async (route) => {
        calls.push(route);
        const structuredContent = {
            status: 200,
            data: {
                startDate: '2026-01-01',
                endDate: '2026-12-10',
                incomeAccounts: [],
                expenseAccounts: [],
                totalIncome: 0,
                totalExpenses: 0,
                netIncome: 0,
            },
        };
        return {
            content: [
                { type: 'text', text: JSON.stringify(structuredContent) },
            ],
            structuredContent,
        };
    };
    const { client: existingClient } = await connectWithScopes(
        t,
        ['numera:read', 'numera:write'],
        callFinance,
    );
    const existing = (await existingClient.listTools()).tools.map(
        (tool) => tool.name,
    );
    assert.ok(existing.includes('numera_get_balance_sheet'));
    assert.ok(existing.includes('numera_get_split_group'));
    assert.ok(existing.includes('numera_delete_transaction'));
    assert.ok(!existing.includes('numera_import_transactions'));
    assert.ok(!existing.includes('numera_get_document_download_url'));
    const { client } = await connectWithScopes(
        t,
        ['numera:read', 'numera:manage', 'numera:files:read'],
        callFinance,
    );
    const enabled = (await client.listTools()).tools.map((tool) => tool.name);
    assert.ok(enabled.includes('numera_prepare_document_upload'));
    assert.ok(enabled.includes('numera_get_document_download_url'));
    assert.ok(enabled.includes('numera_import_transactions'));
    assert.ok(!enabled.includes('numera_delete_transaction'));
    const report = await client.callTool({
        name: 'numera_get_income_statement',
        arguments: { from: '2026-01-01', to: '2026-12-10' },
    });
    assert.equal(report.isError, undefined);
    assert.deepEqual(calls, [
        {
            method: 'GET',
            path: '/reports/income-statement',
            query: { from: '2026-01-01', to: '2026-12-10' },
        },
    ]);
});
test('bookkeeping tools respect the independent manage and file-read grants', async (t) => {
    const names = async (scopes) => {
        const server = createNumeraMcpServer(
            createTestContext(['numera:read', ...scopes]),
            {
                bookkeeping: {},
                callFinance: async () => {
                    throw Error('No requests expected');
                },
            },
        );
        const client = new Client({ name: 'discovery', version: '1' });
        const [c, s] = InMemoryTransport.createLinkedPair();
        await server.connect(s);
        await client.connect(c);
        t.after(async () => {
            await client.close();
            await server.close();
        });
        return (await client.listTools()).tools.map((row) => row.name);
    };
    const manage = await names(['numera:manage']);
    const files = await names(['numera:files:read']);
    const lifecycle = await names(['numera:write']);
    for (const name of [
        'numera_bulk_update_customers',
        'numera_bulk_update_document_type',
        'numera_create_document_type',
        'numera_prepare_document_uploads',
        'numera_complete_document_uploads',
    ]) {
        assert.ok(manage.includes(name));
        assert.ok(!files.includes(name));
        assert.ok(!lifecycle.includes(name));
    }
    assert.ok(files.includes('numera_verify_document_hashes'));
    assert.ok(!manage.includes('numera_verify_document_hashes'));
    assert.ok(!lifecycle.includes('numera_verify_document_hashes'));
});
