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

Numera grants read access by default. To enable additional workflows, request
the scopes you need and approve them in the browser:

| Scope | Tools |
|---|---|
| `numera:read` | Read records and document metadata, inspect split groups and reconciliation status, and generate reports |
| `numera:manage` | Create and edit records, import, split and reconcile transactions, and upload or attach documents |
| `numera:files:read` | Download the contents of individual documents |
| `numera:write` | Delete, restore and permanently delete supported records |

For all MCP tools, request all four scopes:

```sh
codex mcp login numera --scopes numera:read,numera:manage,numera:files:read,numera:write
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
- `numera_list_document_types`
- `numera_list_audit_events`
- `numera_get_split_group`
- `numera_get_transaction_status_history`
- `numera_check_transaction_reconciliation`
- `numera_get_income_statement`
- `numera_get_balance_sheet`

List tools support bounded `limit` and `offset` arguments where applicable. Deleted records are excluded by default and require explicit `deleted: "include"` or `deleted: "only"` arguments on supported tools.

To fetch a single file, authorize `numera:files:read` and call
`numera_get_document_download_url` with its document ID. Fetch the file with
the returned five-minute URL. Treat that URL as a temporary credential.

## Create and edit tools

These workflows require `numera:manage`.

- Transactions use `numera_create_transaction`, `numera_update_transaction`,
  `numera_import_transactions`, `numera_create_split_transaction`, and
  `numera_split_transaction`.
- Use `numera_reconcile_transaction`, `numera_unreconcile_transaction`,
  or `numera_uncomplete_transaction` for the supported status changes.
- Accounts, customers and tags each have `numera_create_*` and
  `numera_update_*` tools. Updates only change supplied fields.
- Documents use `numera_link_document`, `numera_unlink_document`, and
  `numera_update_document_type`.

Transaction imports accept either CSV text (with `date` and `amount` columns
and decimal currency amounts) or normalized rows (with integer milliunits).
Optional default account IDs can apply to imported rows. Use integer milliunits
for structured transaction and split amounts.

### Upload a document

Use `numera_list_document_types` to see the categories available in your account.
If the list is empty, create a category in Numera's Document Types settings.

1. Call `numera_prepare_document_upload` with the file name, MIME type and size
   in bytes. Include a document type or an existing transaction ID if needed.
   The limit is 10 MiB per file. Supported formats include PDF, images, Word,
   Excel, CSV and XML.
2. Send the original file bytes with an HTTP PUT to `uploadUrl` using the
   returned `requiredHeaders` before the URL expires. The client reads the file
   from its own filesystem.
3. Call `numera_complete_document_upload` with the returned `uploadId`.
   Numera checks the uploaded blob before saving the document and its optional
   transaction link. You can retry completion with the same ID for up to
   30 minutes from preparation.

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
- Mark write tools with `readOnlyHint: false`. Use `destructiveHint: true`
  for operations that can overwrite or remove existing data.
- Require explicit confirmation for permanent or non-recoverable operations.
- Preserve audit events for every mutation and include source metadata that identifies MCP.

## Verification

Expected local checks for MCP changes:

- `./node_modules/.bin/biome check --write ...`
- `node --experimental-strip-types --test tests/mcp-server.test.mjs`
- `./node_modules/.bin/tsc --noEmit --pretty false`

When schema or lifecycle services change, also run the relevant lifecycle tests for transactions, documents, customers, and audit behavior.
