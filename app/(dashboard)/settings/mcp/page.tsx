import { headers } from 'next/headers';
import { McpSettings } from '@/features/settings/components/mcp-settings';
import { SettingsSection } from '@/features/settings/components/settings-section';
import { getMcpOAuthConfig, MCP_RESOURCE_PATH } from '@/lib/mcp/oauth';

const loopbackHost = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

/** The MCP endpoint as clients should see it from where this page is served. */
async function getMcpEndpoint() {
    const requestHeaders = await headers();
    const host =
        requestHeaders.get('x-forwarded-host') ?? requestHeaders.get('host');
    if (!host) return MCP_RESOURCE_PATH;
    const protocol =
        requestHeaders.get('x-forwarded-proto')?.split(',')[0] ??
        (loopbackHost.test(host) ? 'http' : 'https');
    const here = `${protocol}://${host}${MCP_RESOURCE_PATH}`;
    // Same rules as the endpoint itself, MCP_RESOURCE_URL included.
    return getMcpOAuthConfig(new Request(here))?.resource ?? here;
}

export default async function McpSettingsPage() {
    return (
        <SettingsSection slug="mcp">
            <McpSettings endpoint={await getMcpEndpoint()} />
        </SettingsSection>
    );
}
