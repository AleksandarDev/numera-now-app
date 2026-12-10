import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { createJsonErrorToolResult } from './context.ts';
import type { McpFinanceCall } from './finance-tool-types.ts';

const reportAnnotations = {
    readOnlyHint: true,
    destructiveHint: false,
};

export function registerReportMcpReadTools(
    server: McpServer,
    call: McpFinanceCall,
) {
    server.registerTool(
        'numera_get_income_statement',
        {
            title: 'Get Income Statement',
            description:
                'Get income, expenses and net income for a date range. The default range is the current year through today.',
            inputSchema: z.object({
                from: z.iso.date().optional(),
                to: z.iso.date().optional(),
            }),
            annotations: reportAnnotations,
        },
        async ({ from, to }) => {
            if (from && to && from > to) {
                return createJsonErrorToolResult({
                    status: 400,
                    error: 'The start date must be on or before the end date.',
                });
            }
            return call({
                method: 'GET',
                path: '/reports/income-statement',
                query: { from, to },
            });
        },
    );

    server.registerTool(
        'numera_get_balance_sheet',
        {
            title: 'Get Balance Sheet',
            description:
                'Get assets, liabilities, and equity as of a date. Defaults to today.',
            inputSchema: z.object({ asOf: z.iso.date().optional() }),
            annotations: reportAnnotations,
        },
        async ({ asOf }) =>
            call({
                method: 'GET',
                path: '/reports/balance-sheet',
                query: { asOf },
            }),
    );
}
