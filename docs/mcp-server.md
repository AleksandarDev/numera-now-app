# Numera MCP Server

Numera exposes an MCP server at `/api/mcp` for authenticated clients that need to query or operate in-app finance data.

## Transport

- Protocol: MCP Streamable HTTP
- Endpoint: `/api/mcp`
- Runtime: Next.js route handler on the Node.js runtime
- Session mode: stateless
- Response mode: JSON responses

The server uses `@modelcontextprotocol/sdk` and `WebStandardStreamableHTTPServerTransport`. Stateless JSON responses are intentional so the endpoint works predictably on Vercel serverless instances without relying on in-memory MCP session state.

## Authentication

Numera uses Clerk for browser sign-in. An OAuth connection can access data only
for the Numera account that authorized it. Access tokens are bound to this MCP
endpoint and expire after one hour. MCP clients can renew them with rotating
refresh tokens or revoke a grant through the advertised revocation endpoint.

### Connect Codex

Add `https://app.numera.now/api/mcp` as a Streamable HTTP server in Codex
settings, then choose **Authenticate**. In the browser, sign in to Numera and
review the requested access. To connect from the CLI:

```sh
codex mcp add numera --url https://app.numera.now/api/mcp
```

Run `codex mcp login numera` if sign-in does not start automatically.

The default grant is `numera:read`. To authorize changes as well, request both
scopes and approve the new consent screen:

```sh
codex mcp login numera --scopes numera:read,numera:write
```

Once connected, `numera_whoami` confirms the active Numera identity. Existing
clients may also send a valid Clerk session token as a bearer credential.
Numera's external ingestion API keys are scoped to that API.

### OAuth discovery

Unauthenticated MCP calls return a JSON-RPC 401 with a bearer challenge. The
challenge points to `/.well-known/oauth-protected-resource/api/mcp`, which
identifies Numera's authorization server. Its metadata at
`/.well-known/oauth-authorization-server` advertises authorization-code flow
with S256 PKCE, dynamic public-client registration, refresh, and revocation.

The deployed production resource is `https://app.numera.now/api/mcp`. Vercel
previews use their deployment URL. Set `MCP_RESOURCE_URL` to the canonical
endpoint URL when testing a built app on loopback or deploying to another
origin. OAuth state uses the existing writable Upstash Redis configuration
(`KV_REST_API_URL` and `KV_REST_API_TOKEN`, or the corresponding
`UPSTASH_REDIS_REST_*` variables).

## Read Tools

Read tools are scoped to the authenticated user and use shared finance entity services:

- `numera_whoami`
- `numera_list_transactions`
- `numera_get_transaction`
- `numera_list_customers`
- `numera_get_customer`
- `numera_list_customer_ibans`
- `numera_list_accounts`
- `numera_get_account`
- `numera_list_tags`
- `numera_get_tag`
- `numera_list_documents`
- `numera_get_document`
- `numera_list_audit_events`

List tools support bounded `limit` and `offset` arguments where applicable. Deleted records are excluded by default and require explicit `deleted: "include"` or `deleted: "only"` arguments on supported tools.

Document list tools do not include download URLs by default. This avoids leaking short-lived blob URLs into LLM context unless a future tool intentionally exposes that workflow.

## Mutation Tools

Mutation tools are also scoped to the authenticated user and use shared lifecycle
services. OAuth clients see them only after the user grants `numera:write`:

- `numera_delete_transaction`
- `numera_restore_transaction`
- `numera_purge_transaction`
- `numera_delete_customer`
- `numera_restore_customer`
- `numera_delete_document`
- `numera_restore_document`
- `numera_purge_document`

Soft-delete and restore tools write audit events with MCP source metadata. Purge tools are permanent and require `confirm: true`; callers should prefer soft delete unless the user explicitly asks for permanent deletion.

## Maintainer Guardrails

- Add new MCP tools through `lib/mcp/*-tools.ts`.
- Put business logic in `lib/services/*` first, then call it from MCP tools and API routes.
- Do not query Drizzle directly from a tool handler unless the same behavior has first been extracted into a shared service.
- Keep every tool user-scoped by passing `context.userId` into services.
- Return structured JSON-safe data through `createJsonToolResult` or `createJsonErrorToolResult`.
- Mark mutating tools with `readOnlyHint: false` and `destructiveHint: true`.
- Require explicit confirmation for permanent or non-recoverable operations.
- Preserve audit events for every mutation and include source metadata that identifies MCP.

## Verification

Expected local checks for MCP changes:

- `./node_modules/.bin/biome check --write ...`
- `node --experimental-strip-types --test tests/mcp-server.test.mjs`
- `./node_modules/.bin/tsc --noEmit --pretty false`

When schema or lifecycle services change, also run the relevant lifecycle tests for transactions, documents, customers, and audit behavior.
