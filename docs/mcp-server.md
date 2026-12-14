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
| `numera:manage` | Create and edit records, import, split and reconcile transactions, create document types, classify documents and upload or attach files |
| `numera:files:read` | Download individual documents or verify file hashes |
| `numera:write` | Delete, restore and permanently delete supported records |

For customer enrichment, document classification and file verification, use
`numera:read,numera:manage,numera:files:read`. Add lifecycle access only for
deletes, restores or purges. To request all four scopes, run the following.

```sh
codex mcp login numera --scopes numera:read,numera:manage,numera:files:read,numera:write
```

Once connected, `numera_whoami` returns the user ID, own firm label (or user ID
if unset), source and granted scopes. Check the user ID before writing. Existing
clients may also send a valid Clerk session token as a bearer credential.
Numera's external ingestion API keys are scoped to that API.

### Reuse one client for a bookkeeping task

Prefer the connected tools. If tools are missing from the session, check the
server name in the **bookkeeping project's** directory. A checkout of the app
can have a different Codex configuration. Use the fallback from this repository
with the directory and server name that already have the OAuth grant.

```sh
node scripts/bookkeeping-mcp.mjs --workspace "$BOOKKEEPING_DIR" --server numera --check
```

This checks the expected origin (default `https://app.numera.now`), login, catalog
and identity via one ephemeral Codex app-server thread. For a different deployment
supply `--origin` explicitly. Omit `--check` to keep that thread open and read one
JSON request per line on stdin. The first stdout line contains the identity and
tool names. Later lines contain tool results. Mutations require
`--expect-user "$VERIFIED_USER_ID"`. Keep output private, especially upload and
download credentials. The helper uses the Codex CLI's experimental app-server
protocol and never reads credentials from disk itself.

```json
{"tool":"numera_list_customers","arguments":{"incompleteOnly":true,"optionalFields":["website"]}}
```

Native clients can import `bookkeepingSession({ catalog, call, expectedUser })`
from the same script. Pass an async tool catalog keyed by name, and a call
adapter returning structured results and throwing on errors. The task caches
successful `stripe_api_search` and `stripe_api_details` requests by operation,
account, mode and arguments. Record reads are always fresh. If the connector
does not expose Stripe's own fee invoice settings or regeneration operations,
use the authenticated Stripe Dashboard for those actions when authorized.

### OAuth discovery

Unauthenticated MCP calls return a JSON-RPC 401 with a bearer challenge. The
challenge points to `/.well-known/oauth-protected-resource/api/mcp`, which
identifies Numera's authorization server. Its metadata at
`/.well-known/oauth-authorization-server` advertises authorization-code flow
with S256 PKCE, dynamic public-client registration, refresh, and revocation.

The deployed production resource is `https://app.numera.now/api/mcp`. Vercel
previews use their deployment URL. Set `MCP_RESOURCE_URL` to the canonical
endpoint URL when testing a built app on loopback or deploying to another
origin. For a local production build, use `localhost` consistently for the
Next.js hostname, resource URL and client requests. OAuth state uses the
existing writable Upstash Redis configuration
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

Entity lists default to 50 records with a maximum of 100. Follow `nextOffset`
until it is null, keeping all other filters unchanged. Each call uses a fresh
snapshot. Recheck target IDs before editing if other writers are active.
Unknown filters and invalid dates are rejected. Deleted records require
`deleted: "include"` or `deleted: "only"` on supported tools. Lifecycle details
are opt-in via `includeLifecycle` where available.

- Transactions default to January 1 UTC of the current year through now.
  Specify inclusive UTC dates with `from` and `to` for historical lists.
  ID lookups cover all years. Amounts are integer milliunits.
- Documents filter by **upload time** and audit events by creation time.
  Date-only bounds include the whole UTC day. ISO timestamps with a zone
  specify instants. Both lists default to all dates.
- Filter documents by `transactionId` or `transactionIds`, `payeeCustomerId`,
  `documentId` or `documentIds`, `documentTypeId`, `sha256`, `unattached`
  or a literal case-insensitive `fileName` substring. ID arrays accept 1–100
  entries. Use one ID form per resource. Combine payee and transaction filters
  to match the same transaction. Use `includeSplitGroup: true` to match
  through a split group. `transactionId` is the primary link, `transactionIds`
  contains direct links, and `inheritedTransactionIds` lists other split members.
  List and single reads omit storage paths and download credentials.
- `numera_list_customers` accepts `incompleteOnly`. Both profile reads
  derive `isComplete` and `missingRequiredFields` from current values, and
  report selected gaps in
  `missingOptionalFields` when `optionalFields` contains `website` or
  `friendlyName`. Set `includeAvatar: true` only when image data is needed.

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

### Fill missing fields and reclassify documents

Both bulk edit tools default to `preview: true` and accept 1–50 unique records.
Review the results and resubmit with `preview: false` to apply eligible changes.
Each update and its audit event commit together. Responses preserve input
order. Handle each row's status independently and re-read conflicts before
retrying. A conflict skips the whole record, including otherwise blank fields.

`numera_bulk_update_customers` accepts nonempty profile values and fills only
blanks. Pass evidence references per field, without secrets or signed URLs.
List any competing issuers under `legalEntities`. More than one distinct name
returns `review` and prevents the update. The caller supplies the evidence and
issuer names. Numera does not infer a legal entity from a brand.

```json
{"preview":true,"items":[{"id":"customer_1","changes":{"country":"HR"},"evidence":{"country":"document_1"}}]}
```

`numera_create_document_type` takes `name` and an optional `description`. It
returns the existing exact name for this user on retry and leaves required
document settings unchanged. Use the returned ID at upload time or pass it to
`numera_bulk_update_document_type` with the observed type and direct links.

```json
{"preview":true,"documentTypeId":"credit_note","items":[{"documentId":"document_1","expectedDocumentTypeId":"invoice","expectedTransactionIds":["transaction_1"]}]}
```

Verify changed IDs in one `numera_list_documents` call. No transaction amount,
status or attachment link changes during classification.

### Upload a document

Use `numera_list_document_types` to see the categories available in your account.
If needed, create an authorized category with `numera_create_document_type`.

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

### Upload batches and verify file contents

- `numera_prepare_document_uploads` takes `items` with 1–20 files. Each
  requires a distinct, stable `idempotencyKey`. This key is optional on single
  uploads. Supply `sha256` for an end-to-end content check. Reuse the same
  key and metadata after an uncertain result. Changed metadata returns 409.
  If `completed` is true, use `documentId` and skip the upload.
- PUT each remaining file directly, then call `numera_complete_document_uploads`
  with `items` of the form `{"uploadId":"..."}`. Each batch returns
  `data` with a zero-based `index`, HTTP `status`, and either `data` or
  `error` per item. An earlier successful PUT may make a retry return 412.
  Retry completion with the same ticket and verify the digest.
- Completion computes SHA-256 against a specific Azure ETag. An expected
  digest mismatch returns 422 without registering the file. The signed URL
  permits creation only. Use a fresh key for corrected bytes after a mismatch.
- Document reads expose the stored `sha256` and `blobEtag`. Older files can
  have null values. `numera_verify_document_hashes` takes `documentIds`
  for 1–20 files up to 10 MiB under `numera:files:read`. It checks the current
  ETag, reuses matching verified digests, and hashes older or changed blobs
  on demand without changing records. Download files separately to inspect
  content or independently verify bytes.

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
- `node --experimental-strip-types --test tests/*.test.mjs`
- `./node_modules/.bin/tsc --noEmit --pretty false`

Apply migration `0051_mcp_document_verification` through the usual migration
workflow before running this version against an existing database. The test
suite runs the migration chain in PGlite and mocks Azure file transfers.

When schema or lifecycle services change, also run the relevant lifecycle tests for transactions, documents, customers, and audit behavior.
