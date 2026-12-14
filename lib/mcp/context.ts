import type { AuthInfo } from '@modelcontextprotocol/sdk/server/auth/types.js';

export const MCP_SOURCE = 'mcp';

export type NumeraMcpContext = {
    userId: string;
    authInfo: AuthInfo;
    source: typeof MCP_SOURCE;
};

export type JsonToolResultData = Record<string, unknown>;

export const createJsonToolResult = (data: JsonToolResultData) => {
    // Keep the text fallback byte-for-byte identical to the structured result.
    const text = JSON.stringify(data);
    const jsonSafeData = JSON.parse(text) as JsonToolResultData;

    return {
        content: [
            {
                type: 'text' as const,
                text,
            },
        ],
        structuredContent: jsonSafeData,
    };
};

export const createJsonErrorToolResult = (data: JsonToolResultData) => ({
    ...createJsonToolResult(data),
    isError: true,
});
