import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';

export type McpFinanceRoute = {
    method: 'GET' | 'POST' | 'PATCH';
    path: string;
    query?: Record<string, string | undefined>;
    body?: unknown;
};

export type McpFinanceCall = (
    request: McpFinanceRoute,
) => Promise<CallToolResult>;

export const mcpRouteId = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
