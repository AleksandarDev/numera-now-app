import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { BookkeepingServices } from '../services/bookkeeping-contracts.ts';
import { registerBookkeepingTools } from './bookkeeping-tools.ts';

import {
    createJsonToolResult,
    MCP_SOURCE,
    type NumeraMcpContext,
} from './context.ts';
import {
    registerDocumentMcpMetadataTools,
    registerDocumentMcpReadTools,
    registerDocumentMcpWriteTools,
} from './document-tools.ts';
import { canUseMcpScope } from './finance-tool-dispatcher.ts';
import type { McpFinanceCall } from './finance-tool-types.ts';
import {
    type McpMutationServices,
    registerMutationMcpTools,
} from './mutation-tools.ts';
import {
    MCP_FILE_READ_SCOPE,
    MCP_MANAGE_SCOPE,
    MCP_WRITE_SCOPE,
} from './oauth.ts';
import { type McpReadServices, registerReadMcpTools } from './read-tools.ts';
import { registerRecordMcpWriteTools } from './record-tools.ts';
import { registerReportMcpReadTools } from './report-tools.ts';
import {
    registerTransactionMcpReadTools,
    registerTransactionMcpWriteTools,
} from './transaction-tools.ts';

export const NUMERA_MCP_SERVER_NAME = 'numera-now';
export const NUMERA_MCP_SERVER_VERSION = '0.2.0';

export type NumeraMcpServerOptions = {
    readServices?: McpReadServices;
    bookkeeping?: BookkeepingServices;
    mutationServices?: McpMutationServices;
    callFinance?: McpFinanceCall;
};

export const registerBaseMcpTools = (
    server: McpServer,
    context: NumeraMcpContext,
    services?: McpReadServices,
) => {
    server.registerTool(
        'numera_whoami',
        {
            title: 'Current Numera User',
            description:
                'Check user ID, own firm label and granted scopes before writing.',
            inputSchema: z.strictObject({}),
            outputSchema: z.object({
                userId: z.string(),
                source: z.literal(MCP_SOURCE),
                scopes: z.array(z.string()),
                accountLabel: z.string(),
            }),
            annotations: {
                readOnlyHint: true,
                destructiveHint: false,
            },
        },
        async () =>
            createJsonToolResult({
                userId: context.userId,
                source: context.source,
                scopes: context.authInfo.scopes,
                accountLabel:
                    (await services?.getAccountLabel?.(context.userId)) ??
                    context.userId,
            }),
    );
};

export const createNumeraMcpServer = (
    context: NumeraMcpContext,
    options: NumeraMcpServerOptions = {},
) => {
    const server = new McpServer({
        name: NUMERA_MCP_SERVER_NAME,
        version: NUMERA_MCP_SERVER_VERSION,
    });

    registerBaseMcpTools(server, context, options.readServices);
    if (options.readServices) {
        registerReadMcpTools(server, context, options.readServices);
    }
    if (options.mutationServices && canUseMcpScope(context, MCP_WRITE_SCOPE)) {
        registerMutationMcpTools(server, context, options.mutationServices);
    }

    if (options.bookkeeping)
        registerBookkeepingTools(server, context, options.bookkeeping);
    const call = options.callFinance;
    if (call) {
        registerTransactionMcpReadTools(server, call);
        registerReportMcpReadTools(server, call);
        registerDocumentMcpMetadataTools(server, call);
        if (canUseMcpScope(context, MCP_FILE_READ_SCOPE)) {
            registerDocumentMcpReadTools(server, call);
        }
        if (canUseMcpScope(context, MCP_MANAGE_SCOPE)) {
            registerTransactionMcpWriteTools(server, call);
            registerRecordMcpWriteTools(server, call);
            registerDocumentMcpWriteTools(server, call);
        }
    }

    return server;
};
