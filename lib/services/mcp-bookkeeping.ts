import { and, eq, exists, inArray, type SQL, sql } from 'drizzle-orm';
import { db } from '@/db/drizzle';
import { customers, documents, documentTypes } from '@/db/schema';
import { type AuditEventInput, buildAuditEventValues } from '@/lib/audit';
import {
    inspectMcpDocumentUpload,
    isMcpDocumentPath,
} from '@/lib/azure-storage';
import {
    missingRequiredFields,
    optionalProfileFields,
    requiredProfileFields,
} from '@/lib/customer-profile';
import {
    type BatchRow,
    type BookkeepingServices,
    mapBatch,
} from './bookkeeping-contracts.ts';
import { prepareCustomerWriteValues } from './customer-profile.ts';
import { listDocuments } from './finance-entities.ts';
import { MCP_DOCUMENT_MAX_BYTES } from './mcp-document-upload.ts';

// Neon HTTP cannot open interactive transactions. An optimistic update and its
// audit event must commit together, with no event when the precondition fails.
async function auditedUpdate(statement: SQL, input: AuditEventInput) {
    const event = buildAuditEventValues(input);
    const result = await db.execute(sql`
        WITH changed AS (${statement})
        INSERT INTO audit_events (id,user_id,actor_user_id,actor_type,action,resource_type,
            resource_id,resource_label,"before","after",field_delta,source_metadata)
        SELECT ${event.id},${event.userId},${event.actorUserId},${event.actorType},${event.action},
            ${event.resourceType},id,${event.resourceLabel},${JSON.stringify(event.before)}::jsonb,
            ${JSON.stringify(event.after)}::jsonb,${JSON.stringify(event.fieldDelta)}::jsonb,
            ${JSON.stringify(event.sourceMetadata)}::jsonb FROM changed RETURNING id
    `);
    return result.rows.length === 1;
}

async function attempt(
    id: string,
    fn: () => Promise<BatchRow>,
): Promise<BatchRow> {
    try {
        return await fn();
    } catch {
        return {
            id,
            status: 'error',
            error: 'Check the current record before retrying.',
        };
    }
}

const profileFields = [
    ...requiredProfileFields,
    ...optionalProfileFields,
] as const;
const fillCustomers: BookkeepingServices['fillCustomers'] = async (
    userId,
    { items, preview },
) => {
    const current = await db
        .select()
        .from(customers)
        .where(
            and(
                eq(customers.userId, userId),
                eq(customers.isDeleted, false),
                inArray(
                    customers.id,
                    items.map((i) => i.id),
                ),
            ),
        );
    const byId = new Map(current.map((row) => [row.id, row]));
    return mapBatch(items, async ({ id, changes, evidence, legalEntities }) =>
        attempt(id, async () => {
            const before = byId.get(id);
            if (!before) return { id, status: 'not_found' };
            const gaps = missingRequiredFields(before);
            if (
                new Set(legalEntities?.map((name) => name.toLowerCase())).size >
                1
            ) {
                return {
                    id,
                    status: 'review',
                    reason: 'Multiple legal entities',
                    missingRequiredFields: gaps,
                };
            }
            const checked = await prepareCustomerWriteValues(
                changes,
                before,
                true,
            );
            if (!checked.ok)
                return {
                    id,
                    status: 'invalid',
                    error: checked.error,
                    missingRequiredFields: gaps,
                };
            const fields = profileFields.filter(
                (key) =>
                    changes[key] !== undefined &&
                    before[key] !== checked.values[key],
            );
            const conflicts = fields.filter((key) => Boolean(before[key]));
            if (conflicts.length)
                return {
                    id,
                    status: 'conflict',
                    conflicts,
                    missingRequiredFields: gaps,
                };
            if (!fields.length)
                return { id, status: 'unchanged', missingRequiredFields: gaps };
            const patch = Object.fromEntries(
                fields.map((key) => [key, checked.values[key]]),
            );
            const remaining = missingRequiredFields({ ...before, ...patch });
            const receipt = {
                id,
                fields,
                changes: patch,
                missingRequiredFields: remaining,
            };
            if (preview) return { ...receipt, status: 'preview' };
            const prepared = await prepareCustomerWriteValues(patch, before);
            if (!prepared.ok)
                return { id, status: 'invalid', error: prepared.error };
            const values = {
                ...prepared.values,
                isComplete: remaining.length === 0,
            };
            const statement = db
                .update(customers)
                .set(values)
                .where(
                    and(
                        eq(customers.id, id),
                        eq(customers.userId, userId),
                        eq(customers.isDeleted, false),
                        ...profileFields.map(
                            (key) =>
                                sql`${customers[key]} IS NOT DISTINCT FROM ${before[key]}`,
                        ),
                        eq(customers.isOwnFirm, before.isOwnFirm),
                        eq(customers.isComplete, before.isComplete),
                        fields.includes('website')
                            ? sql`${customers.avatarImage} IS NOT DISTINCT FROM ${before.avatarImage}`
                            : undefined,
                    ),
                )
                .returning({ id: customers.id });
            const saved = await auditedUpdate(statement.getSQL(), {
                userId,
                actorUserId: userId,
                actorType: 'user',
                action: 'update',
                resourceType: 'customer',
                resourceId: id,
                resourceLabel: before.name,
                before,
                after: { ...before, ...values },
                sourceMetadata: { source: 'mcp', evidence, legalEntities },
            });
            return saved
                ? { ...receipt, status: 'changed' }
                : {
                      id,
                      status: 'conflict',
                      reason: 'Profile changed during update',
                  };
        }),
    );
};

const reclassifyDocuments: BookkeepingServices['reclassifyDocuments'] = async (
    userId,
    { documentTypeId, items, preview },
) => {
    const typeQuery = db
        .select({ id: documentTypes.id })
        .from(documentTypes)
        .where(
            and(
                eq(documentTypes.userId, userId),
                eq(documentTypes.id, documentTypeId),
            ),
        );
    if (!(await typeQuery).length)
        return items.map((item) => ({
            id: item.documentId,
            status: 'not_found',
            reason: 'Document type unavailable',
        }));
    const current = await listDocuments({
        userId,
        documentIds: items.map((i) => i.documentId),
        includeDownloadUrl: false,
    });
    const byId = new Map(current.map((row) => [row.id, row]));
    return mapBatch(
        items,
        async ({
            documentId: id,
            expectedDocumentTypeId,
            expectedTransactionIds,
        }) =>
            attempt(id, async () => {
                const doc = byId.get(id);
                if (!doc) return { id, status: 'not_found' };
                const ids = [...expectedTransactionIds].sort();
                if (
                    ids.length !== doc.transactionIds.length ||
                    ids.some((tx) => !doc.transactionIds.includes(tx))
                ) {
                    return {
                        id,
                        status: 'conflict',
                        reason: 'Transaction links changed',
                    };
                }
                if (doc.documentTypeId === documentTypeId)
                    return { id, status: 'unchanged', documentTypeId };
                if (doc.documentTypeId !== expectedDocumentTypeId)
                    return {
                        id,
                        status: 'conflict',
                        reason: 'Document type changed',
                    };
                const receipt = {
                    id,
                    previousDocumentTypeId: doc.documentTypeId,
                    documentTypeId,
                    transactionIds: ids,
                };
                if (preview) return { ...receipt, status: 'preview' };
                // Check the physical link set again in the write statement, including
                // legacy primary links and links omitted from the visible projection.
                const statement = db
                    .update(documents)
                    .set({ documentTypeId })
                    .where(
                        and(
                            eq(documents.id, id),
                            eq(documents.uploadedBy, userId),
                            eq(documents.isDeleted, false),
                            eq(
                                documents.documentTypeId,
                                expectedDocumentTypeId,
                            ),
                            exists(typeQuery),
                            sql`ARRAY(
                                SELECT transaction_id FROM document_transaction_links WHERE document_id = ${id}
                                UNION SELECT ${documents.transactionId} WHERE ${documents.transactionId} IS NOT NULL
                                ORDER BY 1
                            ) = ARRAY(SELECT jsonb_array_elements_text(${JSON.stringify(ids)}::jsonb) ORDER BY 1)`,
                        ),
                    )
                    .returning({ id: documents.id });
                const saved = await auditedUpdate(statement.getSQL(), {
                    userId,
                    actorUserId: userId,
                    actorType: 'user',
                    action: 'update',
                    resourceType: 'document',
                    resourceId: id,
                    resourceLabel: doc.fileName,
                    before: { documentTypeId: doc.documentTypeId },
                    after: { documentTypeId },
                    sourceMetadata: { source: 'mcp', transactionIds: ids },
                });
                return saved
                    ? { ...receipt, status: 'changed' }
                    : {
                          id,
                          status: 'conflict',
                          reason: 'Document or links changed',
                      };
            }),
    );
};

const verifyDocuments: BookkeepingServices['verifyDocuments'] = async (
    userId,
    { documentIds },
) => {
    const rows = await db
        .select()
        .from(documents)
        .where(
            and(
                eq(documents.uploadedBy, userId),
                eq(documents.isDeleted, false),
                inArray(documents.id, documentIds),
            ),
        );
    const byId = new Map(rows.map((row) => [row.id, row]));
    return mapBatch(documentIds, async (id) =>
        attempt(id, async () => {
            const row = byId.get(id);
            if (!row || !isMcpDocumentPath(row.storagePath, userId))
                return { id, status: 'not_found' };
            if (row.fileSize < 1 || row.fileSize > MCP_DOCUMENT_MAX_BYTES)
                return {
                    id,
                    status: 'invalid',
                    reason: 'Outside the supported size range',
                };
            const blob = await inspectMcpDocumentUpload(
                row.storagePath,
                row,
                row,
            );
            if (blob.status === 'missing' || blob.status === 'mismatch')
                return { id, status: 'conflict', reason: blob.status };
            return {
                id,
                status:
                    row.sha256 && row.sha256 !== blob.sha256
                        ? 'conflict'
                        : 'verified',
                sha256: blob.sha256,
                blobEtag: blob.blobEtag,
            };
        }),
    );
};
export const bookkeepingServices: BookkeepingServices = {
    fillCustomers,
    reclassifyDocuments,
    verifyDocuments,
};
