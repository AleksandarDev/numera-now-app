import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';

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
export const NUMERA_MCP_SERVER_VERSION = '0.1.0';

export type NumeraMcpServerOptions = {
    readServices?: McpReadServices;
    mutationServices?: McpMutationServices;
    callFinance?: McpFinanceCall;
};

export const registerBaseMcpTools = (
    server: McpServer,
    context: NumeraMcpContext,
) => {
    server.registerTool(
        'numera_whoami',
        {
            title: 'Current Numera User',
            description:
                'Return the authenticated Numera user scope for this MCP session.',
            inputSchema: z.object({}),
            outputSchema: z.object({
                userId: z.string(),
                source: z.literal(MCP_SOURCE),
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

    registerBaseMcpTools(server, context);
    if (options.readServices) {
        registerReadMcpTools(server, context, options.readServices);
    }
    if (options.mutationServices && canUseMcpScope(context, MCP_WRITE_SCOPE)) {
        registerMutationMcpTools(server, context, options.mutationServices);
    }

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
