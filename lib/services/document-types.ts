import { createId } from '@paralleldrive/cuid2';
import { sql } from 'drizzle-orm';
import { db } from '@/db/drizzle';
import type { documentTypes } from '@/db/schema';
import { buildAuditEventValues } from '@/lib/audit';

// Use the same transaction-scoped lock convention as the own-firm update.
// A separate statement after the lock sees the winner of a concurrent retry.
export async function createDocumentType(
    userId: string,
    values: { name: string; description?: string },
    source: string,
) {
    const row = {
        id: createId(),
        userId,
        name: values.name,
        description: values.description ?? null,
    };
    const event = buildAuditEventValues({
        userId,
        actorUserId: userId,
        actorType: 'user',
        action: 'create',
        resourceType: 'document_type',
        resourceId: row.id,
        resourceLabel: row.name,
        after: row,
        sourceMetadata: { source },
    });
    const [, result] = await db.batch([
        db.execute(
            sql`SELECT pg_advisory_xact_lock(hashtext('numera.document-types'),hashtext(${userId}))`,
        ),
        db.execute<typeof documentTypes.$inferSelect>(sql`
            WITH existing AS (
                SELECT * FROM document_types WHERE user_id = ${userId} AND name = ${row.name}
                ORDER BY created_at, id LIMIT 1
            ), created AS (
                INSERT INTO document_types (id,user_id,name,description)
                SELECT ${row.id},${userId},${row.name},${row.description}
                WHERE NOT EXISTS (SELECT 1 FROM existing)
                RETURNING *
            ), logged AS (
                INSERT INTO audit_events (id,user_id,actor_user_id,actor_type,action,resource_type,
                    resource_id,resource_label,"after",field_delta,source_metadata)
                SELECT ${event.id},user_id,user_id,'user','create','document_type',
                    id,name,${JSON.stringify(event.after)}::jsonb,${JSON.stringify(event.fieldDelta)}::jsonb,
                    ${JSON.stringify(event.sourceMetadata)}::jsonb FROM created
            )
            SELECT id,name,description,user_id AS "userId",created_at AS "createdAt" FROM created
            UNION ALL
            SELECT id,name,description,user_id AS "userId",created_at AS "createdAt" FROM existing
        `),
    ]);
    const data = result.rows[0];
    if (!data) throw Error('Document type unavailable.');
    return { data, created: data.id === row.id };
}
