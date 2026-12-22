/**
 * Audit events written in the same SQL statement as the change they
 * describe, so neither can be saved without the other.
 */

import { sql } from 'drizzle-orm';
import { type AuditEventInput, buildAuditEventValues } from './audit-core.ts';

/** Audit events as rows for `jsonb_to_recordset`, with a time to sort by. */
export const toAuditRows = (events: AuditEventInput[], createdAt: Date) =>
    JSON.stringify(
        events.map((event) => {
            const values = buildAuditEventValues(event);
            return {
                id: values.id,
                action: values.action,
                resource_type: values.resourceType,
                resource_id: values.resourceId,
                resource_label: values.resourceLabel,
                before: values.before,
                after: values.after,
                field_delta: values.fieldDelta,
                source_metadata: values.sourceMetadata,
                request_id: values.requestId,
                created_at: createdAt.toISOString(),
            };
        }),
    );

/** Logs the events whose record is in `written`, a CTE with an `id`. */
export const insertAuditRows = (userId: string, rows: string) => sql`
    INSERT INTO audit_events (id, user_id, actor_user_id, actor_type, action,
        resource_type, resource_id, resource_label, "before", "after",
        field_delta, source_metadata, request_id, created_at)
    SELECT event.id, ${userId}, ${userId}, 'user', event.action,
        event.resource_type, event.resource_id, event.resource_label,
        event."before", event."after", event.field_delta,
        event.source_metadata, event.request_id, event.created_at
    FROM jsonb_to_recordset(${rows}::jsonb) AS event (
        id text, action text, resource_type text, resource_id text,
        resource_label text, "before" jsonb, "after" jsonb, field_delta jsonb,
        source_metadata jsonb, request_id text, created_at timestamp
    )
    JOIN written ON written.id = event.resource_id`;
