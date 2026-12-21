import { zValidator } from '@hono/zod-validator';
import { createId } from '@paralleldrive/cuid2';
import {
    aliasedTable,
    and,
    asc,
    eq,
    inArray,
    isNull,
    or,
    sql,
} from 'drizzle-orm';
import { type Context, Hono } from 'hono';
import { z } from 'zod';
import { db } from '@/db/drizzle';
import {
    accounts,
    documents,
    documentTransactionLinks,
    documentTypes,
    transactions,
} from '@/db/schema';
import { buildAuditEventValues, writeAuditEvent } from '@/lib/audit';
import {
    deleteDocument,
    generateDownloadUrl,
    generateMcpDocumentDownloadUrl,
    generateMcpDocumentUploadUrl,
    generateStandaloneUploadUrl,
    generateUploadUrl,
    inspectMcpDocumentUpload,
    isMcpDocumentPath,
    verifyStoragePathOwnership,
} from '@/lib/azure-storage';
import {
    categorizeDocument,
    fallbackDocumentType,
} from '@/lib/document-categorization';
import { isAiExtractionConfigured } from '@/lib/document-extraction';
import {
    cleanManualFields,
    type DocumentFields,
    hasAnyField,
} from '@/lib/document-fields';
import {
    createDocumentRestorePatch,
    createDocumentSoftDeletePatch,
    DOCUMENT_SOFT_DELETE_BLOB_POLICY,
} from '@/lib/document-lifecycle';
import {
    clerkMiddleware,
    getAuth,
    getFinanceRouteSource,
    getMcpFinanceActor,
} from '@/lib/finance-route-auth';
import {
    countUnattachedDocuments,
    extractAndSaveDocumentFields,
    isAiExtractionEnabled,
    shouldExtractOnUpload,
    suggestDocumentTransactions,
} from '@/lib/services/document-inbox';
import { listDocuments } from '@/lib/services/finance-entities';
import {
    createMcpDocumentUpload,
    getMcpDocumentStoragePath,
    isMcpUploadExtensionValid,
    matchesMcpUploadFormat,
    mcpDocumentUploadSchema,
    readMcpDocumentUpload,
} from '@/lib/services/mcp-document-upload';
import { reserveUpload } from '@/lib/services/mcp-upload-reservations';

const getAuthorizedTransaction = async (
    transactionId: string,
    userId: string,
    requireAllAccountsOwned = false,
) => {
    const creditAccounts = aliasedTable(accounts, 'creditAccounts');
    const debitAccounts = aliasedTable(accounts, 'debitAccounts');

    const [transaction] = await db
        .select({
            id: transactions.id,
            splitGroupId: transactions.splitGroupId,
        })
        .from(transactions)
        .leftJoin(accounts, eq(transactions.accountId, accounts.id))
        .leftJoin(
            creditAccounts,
            eq(transactions.creditAccountId, creditAccounts.id),
        )
        .leftJoin(
            debitAccounts,
            eq(transactions.debitAccountId, debitAccounts.id),
        )
        .where(
            and(
                eq(transactions.id, transactionId),
                or(
                    eq(accounts.userId, userId),
                    eq(creditAccounts.userId, userId),
                    eq(debitAccounts.userId, userId),
                    and(
                        isNull(transactions.accountId),
                        isNull(transactions.creditAccountId),
                        isNull(transactions.debitAccountId),
                        eq(transactions.statusChangedBy, userId),
                    ),
                ),
                requireAllAccountsOwned
                    ? and(
                          or(
                              isNull(transactions.accountId),
                              eq(accounts.userId, userId),
                          ),
                          or(
                              isNull(transactions.creditAccountId),
                              eq(creditAccounts.userId, userId),
                          ),
                          or(
                              isNull(transactions.debitAccountId),
                              eq(debitAccounts.userId, userId),
                          ),
                      )
                    : undefined,
                isNull(transactions.deletedAt),
            ),
        );

    return transaction;
};

const getDocumentTransactionIds = async (
    transaction: NonNullable<
        Awaited<ReturnType<typeof getAuthorizedTransaction>>
    >,
    userId: string,
) => {
    if (!transaction.splitGroupId) {
        return [transaction.id];
    }

    const creditAccounts = aliasedTable(accounts, 'documentCreditAccounts');
    const debitAccounts = aliasedTable(accounts, 'documentDebitAccounts');

    const splitGroupMembers = await db
        .select({ id: transactions.id })
        .from(transactions)
        .leftJoin(accounts, eq(transactions.accountId, accounts.id))
        .leftJoin(
            creditAccounts,
            eq(transactions.creditAccountId, creditAccounts.id),
        )
        .leftJoin(
            debitAccounts,
            eq(transactions.debitAccountId, debitAccounts.id),
        )
        .where(
            and(
                eq(transactions.splitGroupId, transaction.splitGroupId),
                or(
                    eq(accounts.userId, userId),
                    eq(creditAccounts.userId, userId),
                    eq(debitAccounts.userId, userId),
                    and(
                        isNull(transactions.accountId),
                        isNull(transactions.creditAccountId),
                        isNull(transactions.debitAccountId),
                        eq(transactions.statusChangedBy, userId),
                    ),
                ),
                isNull(transactions.deletedAt),
            ),
        );

    return splitGroupMembers.length > 0
        ? splitGroupMembers.map((member) => member.id)
        : [transaction.id];
};

const createDocumentTransactionLink = async ({
    documentId,
    transactionId,
}: {
    documentId: string;
    transactionId: string;
}) => {
    await db
        .insert(documentTransactionLinks)
        .values({
            id: createId(),
            documentId,
            transactionId,
        })
        .onConflictDoNothing({
            target: [
                documentTransactionLinks.documentId,
                documentTransactionLinks.transactionId,
            ],
        });
};

const getDocumentPrimaryTransactionId = async (documentId: string) => {
    const [link] = await db
        .select({ transactionId: documentTransactionLinks.transactionId })
        .from(documentTransactionLinks)
        .where(eq(documentTransactionLinks.documentId, documentId))
        .limit(1);

    return link?.transactionId ?? null;
};

/** What a document says; every field can be cleared with null. */
const documentFieldsSchema = z.object({
    documentDate: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .nullable()
        .optional(),
    // Miliunits.
    amount: z.number().int().nullable().optional(),
    currency: z.string().max(10).nullable().optional(),
    issuerName: z.string().max(500).nullable().optional(),
    issuerVatNumber: z.string().max(100).nullable().optional(),
    issuerIban: z.string().max(64).nullable().optional(),
    invoiceNumber: z.string().max(200).nullable().optional(),
});

/** Cleaned fields as column values: the date becomes a UTC midnight. */
const toFieldColumns = (fields: Partial<DocumentFields>) => {
    const { documentDate, ...rest } = fields;
    return {
        ...rest,
        ...(documentDate !== undefined
            ? {
                  documentDate: documentDate
                      ? new Date(`${documentDate}T00:00:00.000Z`)
                      : null,
              }
            : {}),
    };
};

/**
 * Fields read from an e-invoice's XML, saved with source `xml`, or nothing
 * when none were sent.
 */
const invoiceFieldColumns = (
    input: z.infer<typeof documentFieldsSchema> | undefined,
) => {
    if (!input) return {};
    const fields = cleanManualFields(input);
    if (!hasAnyField(fields)) return {};
    return {
        ...toFieldColumns(fields),
        extractionSource: 'xml' as const,
        extractedAt: new Date(),
    };
};

/**
 * After the response is sent, reads a new upload with the Claude API when
 * the user turned that on. Failures are saved on the document.
 */
const extractAfterUpload = async (
    document: typeof documents.$inferSelect,
    userId: string,
) => {
    if (!isAiExtractionConfigured() || !shouldExtractOnUpload(document)) {
        return;
    }
    // Loaded here because `next/server` resolves only inside Next, and the
    // tests load these routes in plain Node.
    const { after } = await import('next/server');
    after(async () => {
        try {
            if (!(await isAiExtractionEnabled(userId))) return;
            await extractAndSaveDocumentFields({
                document,
                userId,
                source: 'documents_upload_extract',
            });
        } catch (error) {
            console.error('Error reading uploaded document:', error);
        }
    });
};

const documentLifecycleSchema = z.object({
    reason: z.string().max(500).optional(),
});

const documentPurgeSchema = documentLifecycleSchema.extend({
    confirm: z.literal(true),
});

const readJsonPayload = async (ctx: Context) => {
    const contentType = ctx.req.header('content-type') ?? '';
    if (!contentType.includes('application/json')) {
        return {};
    }

    try {
        return await ctx.req.json();
    } catch {
        return {};
    }
};

const readLifecycleReason = async (ctx: Context) => {
    const parsed = documentLifecycleSchema.safeParse(
        await readJsonPayload(ctx),
    );
    return parsed.success ? (parsed.data.reason ?? null) : null;
};

const readPurgePayload = async (ctx: Context) =>
    documentPurgeSchema.safeParse(await readJsonPayload(ctx));

const parseDeletedMode = (ctx: Context) => {
    const parsed = z
        .enum(['include', 'only'])
        .optional()
        .safeParse(ctx.req.query('deleted'));
    return parsed.success ? parsed.data : undefined;
};

const documentDeletedFilter = (deleted?: 'include' | 'only') => {
    if (deleted === 'include') {
        return undefined;
    }

    if (deleted === 'only') {
        return eq(documents.isDeleted, true);
    }

    return eq(documents.isDeleted, false);
};

const getAuthorizedDocument = async ({
    id,
    userId,
    deleted,
    requireUploader = false,
}: {
    id: string;
    userId: string;
    deleted?: 'include' | 'only';
    requireUploader?: boolean;
}) => {
    const [doc] = await db
        .select()
        .from(documents)
        .where(and(eq(documents.id, id), documentDeletedFilter(deleted)));

    if (!doc) {
        return null;
    }

    if (doc.uploadedBy === userId) {
        return doc;
    }

    if (requireUploader) return null;

    if (doc.transactionId) {
        const transaction = await getAuthorizedTransaction(
            doc.transactionId,
            userId,
        );
        return transaction ? doc : null;
    }

    const linkedTransactions = await db
        .select({ transactionId: documentTransactionLinks.transactionId })
        .from(documentTransactionLinks)
        .where(eq(documentTransactionLinks.documentId, doc.id));

    for (const linkedTransaction of linkedTransactions) {
        const transaction = await getAuthorizedTransaction(
            linkedTransaction.transactionId,
            userId,
        );
        if (transaction) {
            return doc;
        }
    }

    return null;
};

const writeDocumentAuditEvent = async ({
    action,
    userId,
    before,
    after,
    reason,
    source,
}: {
    action:
        | 'create'
        | 'update'
        | 'delete'
        | 'restore'
        | 'purge'
        | 'link'
        | 'unlink';
    userId: string;
    before?: typeof documents.$inferSelect | null;
    after?: typeof documents.$inferSelect | null;
    reason?: string | null;
    source: string;
}) => {
    const resource = after ?? before;
    if (!resource) return;

    await writeAuditEvent(db, {
        userId,
        actorUserId: userId,
        actorType: 'user',
        action,
        resourceType: 'document',
        resourceId: resource.id,
        resourceLabel: resource.fileName,
        before: before ?? null,
        after: after ?? null,
        sourceMetadata: {
            source,
            reason: reason ?? null,
            blobPolicy: DOCUMENT_SOFT_DELETE_BLOB_POLICY,
        },
    });
};

/**
 * Auto-categorize a document if documentTypeId is not provided.
 *
 * Analyzes the filename to detect common document patterns in Croatian and English,
 * then matches against the user's existing document types to auto-assign a category.
 *
 * @param documentTypeId - Optional document type ID. If provided, returns as-is.
 * @param fileName - The filename to analyze for categorization (e.g., "racun_2024.pdf")
 * @param userId - The user ID for fetching their document types
 * @returns The documentTypeId (either provided or auto-assigned)
 * @throws Object with error message and optional suggestion if categorization fails
 *
 * @example
 * // Returns existing documentTypeId if provided
 * await getOrAutoCategorizeDocumentType("existing-id", "file.pdf", "user123")
 * // Returns: "existing-id"
 *
 * @example
 * // Auto-categorizes based on filename
 * await getOrAutoCategorizeDocumentType(undefined, "racun_2024.pdf", "user123")
 * // Returns: "invoice-doc-type-id" (if user has an Invoice type)
 */
const getOrAutoCategorizeDocumentType = async (
    documentTypeId: string | undefined,
    fileName: string,
    userId: string,
): Promise<string> => {
    if (documentTypeId) {
        return documentTypeId;
    }

    // Fetch user's document types for categorization
    const userDocTypes = await db
        .select()
        .from(documentTypes)
        .where(eq(documentTypes.userId, userId));

    const categorization = categorizeDocument(fileName, userDocTypes);

    if (categorization.documentTypeId) {
        return categorization.documentTypeId;
    }

    // No match found - throw error object with suggestion
    throw {
        error: 'Document type is required. Could not auto-categorize document.',
        suggestion: categorization.suggestedTypeName,
    };
};

const isOwnedDocumentType = async (id: string, userId: string) => {
    const [documentType] = await db
        .select({ id: documentTypes.id })
        .from(documentTypes)
        .where(and(eq(documentTypes.id, id), eq(documentTypes.userId, userId)));
    return !!documentType;
};

const saveMcpDocument = async (
    intent: NonNullable<ReturnType<typeof readMcpDocumentUpload>>,
    storagePath: string,
    verified: { sha256: string; blobEtag: string },
) => {
    const newDocument = {
        sha256: verified.sha256,
        blobEtag: verified.blobEtag,
        id: intent.id,
        transactionId: intent.transactionId,
        documentTypeId: intent.documentTypeId,
        fileName: intent.fileName,
        fileSize: intent.fileSize,
        mimeType: intent.mimeType,
        storagePath,
        uploadedBy: intent.userId,
    };
    const event = buildAuditEventValues({
        userId: intent.userId,
        actorUserId: intent.userId,
        actorType: 'user',
        action: 'create',
        resourceType: 'document',
        resourceId: intent.id,
        resourceLabel: intent.fileName,
        after: newDocument,
        sourceMetadata: { source: 'mcp' },
    });

    // Neon HTTP does not support interactive transactions. Keep the document,
    // optional link and audit event in one statement, including on concurrent retries.
    const inserted = await db.execute(sql`
        WITH new_document AS (
            INSERT INTO documents (
                id, transaction_id, document_type_id, file_name, file_size, mime_type,
                storage_path, uploaded_by, sha256, blob_etag
            ) SELECT
                ${newDocument.id}, ${newDocument.transactionId}, ${newDocument.documentTypeId},
                ${newDocument.fileName}, ${newDocument.fileSize}, ${newDocument.mimeType},
                ${newDocument.storagePath}, ${newDocument.uploadedBy}, ${verified.sha256}, ${verified.blobEtag}
            WHERE NOT EXISTS (SELECT 1 FROM mcp_upload_requests WHERE id = ${intent.id} AND completed_at IS NOT NULL)
            ON CONFLICT (id) DO NOTHING
            RETURNING id, transaction_id
        ), finished_request AS (
            UPDATE mcp_upload_requests SET completed_at=now()
            WHERE id IN (SELECT id FROM new_document) AND user_id=${intent.userId}
        ), new_link AS (
            INSERT INTO document_transaction_links (id, document_id, transaction_id)
            SELECT ${createId()}, id, transaction_id FROM new_document WHERE transaction_id IS NOT NULL
        ), new_audit_event AS (
            INSERT INTO audit_events (
                id, user_id, actor_user_id, actor_type, action, resource_type,
                resource_id, resource_label, "after", field_delta, source_metadata
            )
            SELECT ${event.id}, ${event.userId}, ${event.actorUserId}, ${event.actorType},
                ${event.action}, ${event.resourceType}, id, ${event.resourceLabel},
                ${JSON.stringify(event.after)}::jsonb, ${JSON.stringify(event.fieldDelta)}::jsonb,
                ${JSON.stringify(event.sourceMetadata)}::jsonb
            FROM new_document
        )
        SELECT id FROM new_document
    `);
    const data = await getAuthorizedDocument({
        id: intent.id,
        userId: intent.userId,
        deleted: 'include',
        requireUploader: true,
    });
    return { data, created: inserted.rows.length > 0 };
};

const app = new Hono()
    .post('/mcp-uploads', async (ctx) => {
        const actor = getMcpFinanceActor(ctx);
        if (!actor) return ctx.notFound();
        const parsed = mcpDocumentUploadSchema.safeParse(
            await readJsonPayload(ctx),
        );
        if (!parsed.success) {
            return ctx.json({ error: 'Invalid document upload details.' }, 422);
        }
        const input = parsed.data;
        if (!isMcpUploadExtensionValid(input)) {
            return ctx.json(
                { error: 'The file extension must match the MIME type.' },
                422,
            );
        }
        if (
            input.transactionId &&
            !(await getAuthorizedTransaction(
                input.transactionId,
                actor.userId,
                true,
            ))
        ) {
            return ctx.json({ error: 'Transaction not found.' }, 404);
        }

        let documentTypeId: string;
        try {
            documentTypeId = await getOrAutoCategorizeDocumentType(
                input.documentTypeId,
                input.fileName,
                actor.userId,
            );
        } catch (error) {
            if (error instanceof Error) {
                return ctx.json(
                    { error: 'Could not load document types.' },
                    500,
                );
            }
            return ctx.json(
                {
                    error: 'Choose a type from numera_list_document_types. Use numera_create_document_type when authorized to add a type.',
                },
                400,
            );
        }
        if (!(await isOwnedDocumentType(documentTypeId, actor.userId))) {
            return ctx.json({ error: 'Document type not found.' }, 404);
        }

        try {
            const reservation = await reserveUpload(
                actor.userId,
                input,
                documentTypeId,
            );
            if (!reservation)
                return ctx.json(
                    {
                        error: 'Retry key already used with different metadata.',
                    },
                    409,
                );
            if (reservation.completed) {
                const existing = await getAuthorizedDocument({
                    id: reservation.id,
                    userId: actor.userId,
                    requireUploader: true,
                });
                if (!existing)
                    return ctx.json(
                        { error: 'This upload has been removed.' },
                        409,
                    );
                return ctx.json({
                    data: {
                        completed: true,
                        documentId: existing.id,
                        sha256: existing.sha256,
                        blobEtag: existing.blobEtag,
                    },
                });
            }
            const { idempotencyKey: _key, ...file } = input;
            const { uploadExpiresAt, uploadId, storagePath } =
                createMcpDocumentUpload({
                    ...file,
                    id: reservation.id,
                    userId: actor.userId,
                    transactionId: input.transactionId ?? null,
                    documentTypeId,
                });
            return ctx.json(
                {
                    data: {
                        uploadId,
                        uploadUrl: generateMcpDocumentUploadUrl(
                            storagePath,
                            uploadExpiresAt,
                        ),
                        expiresAt: uploadExpiresAt.toISOString(),
                        method: 'PUT',
                        requiredHeaders: {
                            'Content-Type': input.mimeType,
                            'If-None-Match': '*',
                            'x-ms-blob-type': 'BlockBlob',
                        },
                    },
                },
                201,
            );
        } catch {
            return ctx.json(
                { error: 'Failed to prepare the document upload.' },
                500,
            );
        }
    })
    .post('/mcp-uploads/complete', async (ctx) => {
        const actor = getMcpFinanceActor(ctx);
        if (!actor) return ctx.notFound();
        const parsed = z
            .object({ uploadId: z.string().min(1).max(4096) })
            .safeParse(await readJsonPayload(ctx));
        const intent = parsed.success
            ? readMcpDocumentUpload(parsed.data.uploadId, actor.userId)
            : null;
        if (!intent)
            return ctx.json(
                { error: 'Upload link is invalid or expired.' },
                400,
            );

        const existing = await getAuthorizedDocument({
            id: intent.id,
            userId: actor.userId,
            deleted: 'include',
            requireUploader: true,
        });
        if (existing)
            return existing.isDeleted
                ? ctx.json({ error: 'This upload has been removed.' }, 409)
                : ctx.json({ data: existing });
        if (
            intent.transactionId &&
            !(await getAuthorizedTransaction(
                intent.transactionId,
                actor.userId,
                true,
            ))
        ) {
            return ctx.json({ error: 'Transaction not found.' }, 404);
        }
        if (!(await isOwnedDocumentType(intent.documentTypeId, actor.userId))) {
            return ctx.json({ error: 'Document type not found.' }, 404);
        }

        try {
            const storagePath = getMcpDocumentStoragePath(intent);
            const blob = await inspectMcpDocumentUpload(storagePath, intent);
            if (blob.status === 'missing') {
                return ctx.json(
                    {
                        error: 'Upload the file to the signed URL before completing.',
                    },
                    409,
                );
            }
            if (
                blob.status === 'uploaded' &&
                intent.sha256 &&
                blob.sha256 !== intent.sha256
            ) {
                return ctx.json(
                    {
                        error: 'Uploaded SHA-256 does not match the expected file.',
                    },
                    422,
                );
            }
            if (
                blob.status !== 'uploaded' ||
                !matchesMcpUploadFormat(blob.header, intent.mimeType)
            ) {
                return ctx.json(
                    {
                        error: 'Uploaded file type or size differs from the declared file.',
                    },
                    422,
                );
            }
            const { data, created } = await saveMcpDocument(
                intent,
                storagePath,
                blob,
            );
            if (!data)
                return ctx.json(
                    { error: 'Failed to register the document.' },
                    500,
                );
            return ctx.json({ data }, created ? 201 : 200);
        } catch {
            return ctx.json(
                {
                    error: 'Failed to verify or register the document upload.',
                },
                500,
            );
        }
    })
    // Get all documents (with filters)
    .get(
        '/',
        clerkMiddleware(),
        zValidator(
            'query',
            z.object({
                documentTypeId: z.string().optional(),
                from: z.string().optional(),
                to: z.string().optional(),
                unattached: z.string().optional(),
                deleted: z.enum(['include', 'only']).optional(),
                // Documents attached to this customer's transactions,
                // including those on the rest of a split.
                payeeCustomerId: z.string().min(1).optional(),
            }),
        ),
        async (ctx) => {
            const auth = getAuth(ctx);
            const {
                documentTypeId,
                from,
                to,
                unattached,
                deleted,
                payeeCustomerId,
            } = ctx.req.valid('query');

            if (!auth?.userId) {
                return ctx.json({ error: 'Unauthorized.' }, 401);
            }

            const documentsWithUrls = await listDocuments({
                userId: auth.userId,
                documentTypeId,
                from,
                to,
                unattached: unattached === 'true',
                deleted,
                payeeCustomerId,
                includeSplitGroup: Boolean(payeeCustomerId),
                // The period means the date on the document, when known.
                filterByDocumentDate: true,
            });

            return ctx.json({ data: documentsWithUrls });
        },
    )
    // How many documents aren't attached to any transaction (nav badge)
    .get('/unattached-count', clerkMiddleware(), async (ctx) => {
        const auth = getAuth(ctx);

        if (!auth?.userId) {
            return ctx.json({ error: 'Unauthorized.' }, 401);
        }

        const data = await countUnattachedDocuments(auth.userId);
        return ctx.json({ data });
    })
    // Get all documents for a transaction
    .get('/transaction/:transactionId', clerkMiddleware(), async (ctx) => {
        const auth = getAuth(ctx);
        const { transactionId } = ctx.req.param();
        const deleted = parseDeletedMode(ctx);

        if (!auth?.userId) {
            return ctx.json({ error: 'Unauthorized.' }, 401);
        }

        // Verify transaction belongs to user
        const transaction = await getAuthorizedTransaction(
            transactionId,
            auth.userId,
        );

        if (!transaction) {
            return ctx.json({ error: 'Transaction not found.' }, 404);
        }

        const documentTransactionIds = await getDocumentTransactionIds(
            transaction,
            auth.userId,
        );
        const legacyDocuments = await db
            .select({
                id: documents.id,
                fileName: documents.fileName,
                fileSize: documents.fileSize,
                mimeType: documents.mimeType,
                documentTypeId: documents.documentTypeId,
                documentTypeName: documentTypes.name,
                uploadedBy: documents.uploadedBy,
                uploadedAt: documents.uploadedAt,
                storagePath: documents.storagePath,
                isDeleted: documents.isDeleted,
                deletedAt: documents.deletedAt,
                deletedBy: documents.deletedBy,
                deleteReason: documents.deleteReason,
                restoredAt: documents.restoredAt,
                restoredBy: documents.restoredBy,
                restoreReason: documents.restoreReason,
            })
            .from(documents)
            .leftJoin(
                documentTypes,
                eq(documents.documentTypeId, documentTypes.id),
            )
            .where(
                and(
                    inArray(documents.transactionId, documentTransactionIds),
                    documentDeletedFilter(deleted),
                ),
            );
        const linkedDocuments = await db
            .select({
                id: documents.id,
                fileName: documents.fileName,
                fileSize: documents.fileSize,
                mimeType: documents.mimeType,
                documentTypeId: documents.documentTypeId,
                documentTypeName: documentTypes.name,
                uploadedBy: documents.uploadedBy,
                uploadedAt: documents.uploadedAt,
                storagePath: documents.storagePath,
                isDeleted: documents.isDeleted,
                deletedAt: documents.deletedAt,
                deletedBy: documents.deletedBy,
                deleteReason: documents.deleteReason,
                restoredAt: documents.restoredAt,
                restoredBy: documents.restoredBy,
                restoreReason: documents.restoreReason,
            })
            .from(documentTransactionLinks)
            .innerJoin(
                documents,
                eq(documentTransactionLinks.documentId, documents.id),
            )
            .leftJoin(
                documentTypes,
                eq(documents.documentTypeId, documentTypes.id),
            )
            .where(
                and(
                    inArray(
                        documentTransactionLinks.transactionId,
                        documentTransactionIds,
                    ),
                    documentDeletedFilter(deleted),
                ),
            );

        // Generate download URLs
        const documentsById = new Map<
            string,
            (typeof legacyDocuments | typeof linkedDocuments)[number]
        >();
        for (const doc of [...legacyDocuments, ...linkedDocuments]) {
            documentsById.set(doc.id, doc);
        }

        const documentsWithUrls = [...documentsById.values()].map((doc) => ({
            ...doc,
            downloadUrl: generateDownloadUrl(doc.storagePath),
        }));

        return ctx.json({ data: documentsWithUrls });
    })

    // Get document types
    .get('/types', clerkMiddleware(), async (ctx) => {
        const auth = getAuth(ctx);

        if (!auth?.userId) {
            return ctx.json({ error: 'Unauthorized.' }, 401);
        }

        const data = await db
            .select()
            .from(documentTypes)
            .where(eq(documentTypes.userId, auth.userId));

        return ctx.json({ data });
    })

    // Get upload SAS URL for direct client upload
    .post(
        '/generate-upload-url',
        clerkMiddleware(),
        zValidator(
            'json',
            z.object({
                transactionId: z.string(),
                fileName: z.string(),
            }),
        ),
        async (ctx) => {
            const auth = getAuth(ctx);
            const { transactionId, fileName } = ctx.req.valid('json');

            if (!auth?.userId) {
                return ctx.json({ error: 'Unauthorized.' }, 401);
            }

            // Verify transaction belongs to user
            const transaction = await getAuthorizedTransaction(
                transactionId,
                auth.userId,
            );

            if (!transaction) {
                return ctx.json({ error: 'Transaction not found.' }, 404);
            }

            try {
                const uploadUrl = generateUploadUrl(
                    auth.userId,
                    transactionId,
                    fileName,
                    30, // 30 minutes expiration
                );

                return ctx.json({
                    data: {
                        uploadUrl,
                        expiresIn: 30,
                    },
                });
            } catch (error) {
                console.error('Error generating upload URL:', error);
                return ctx.json(
                    { error: 'Failed to generate upload URL' },
                    500,
                );
            }
        },
    )

    // Save document metadata (after upload)
    .post(
        '/',
        clerkMiddleware(),
        zValidator(
            'json',
            z.object({
                transactionId: z.string(),
                documentTypeId: z.string().optional(),
                fileName: z.string(),
                fileSize: z.number(),
                mimeType: z.string(),
                storagePath: z.string(),
                // From the e-invoice XML the file came with, if any.
                invoiceFields: documentFieldsSchema.optional(),
            }),
        ),
        async (ctx) => {
            const auth = getAuth(ctx);
            let {
                transactionId,
                documentTypeId,
                fileName,
                fileSize,
                mimeType,
                storagePath,
                invoiceFields,
            } = ctx.req.valid('json');

            if (!auth?.userId) {
                return ctx.json({ error: 'Unauthorized.' }, 401);
            }

            // Verify transaction belongs to user
            const transaction = await getAuthorizedTransaction(
                transactionId,
                auth.userId,
            );

            if (!transaction) {
                return ctx.json({ error: 'Transaction not found.' }, 404);
            }

            // Auto-categorize if documentTypeId not provided
            try {
                documentTypeId = await getOrAutoCategorizeDocumentType(
                    documentTypeId,
                    fileName,
                    auth.userId,
                );
            } catch (err: unknown) {
                return ctx.json(err as Record<string, unknown>, 400);
            }

            // Verify document type belongs to user
            const [docType] = await db
                .select()
                .from(documentTypes)
                .where(
                    and(
                        eq(documentTypes.id, documentTypeId),
                        eq(documentTypes.userId, auth.userId),
                    ),
                );

            if (!docType) {
                return ctx.json({ error: 'Document type not found.' }, 404);
            }

            // Verify storage path ownership
            if (!verifyStoragePathOwnership(storagePath, auth.userId)) {
                return ctx.json({ error: 'Invalid storage path.' }, 400);
            }

            try {
                const [data] = await db
                    .insert(documents)
                    .values({
                        id: createId(),
                        transactionId,
                        documentTypeId,
                        fileName,
                        fileSize,
                        mimeType,
                        storagePath,
                        uploadedBy: auth.userId,
                        ...invoiceFieldColumns(invoiceFields),
                    })
                    .returning();

                await createDocumentTransactionLink({
                    documentId: data.id,
                    transactionId,
                });

                await writeDocumentAuditEvent({
                    action: 'create',
                    userId: auth.userId,
                    after: data,
                    source: 'documents_upload',
                });

                await extractAfterUpload(data, auth.userId);

                return ctx.json({ data }, 201);
            } catch (error) {
                console.error('Error saving document metadata:', error);
                return ctx.json({ error: 'Failed to save document' }, 500);
            }
        },
    )

    // Get download URL for a document
    .get('/:id/download-url', clerkMiddleware(), async (ctx) => {
        const auth = getAuth(ctx);
        const mcpActor = getMcpFinanceActor(ctx);
        const { id } = ctx.req.param();
        const deleted = parseDeletedMode(ctx);

        if (!auth?.userId) {
            return ctx.json({ error: 'Unauthorized.' }, 401);
        }

        try {
            const doc = await getAuthorizedDocument({
                id,
                userId: auth.userId,
                deleted: mcpActor ? undefined : deleted,
                requireUploader: !!mcpActor,
            });

            if (
                !doc ||
                (mcpActor && !isMcpDocumentPath(doc.storagePath, auth.userId))
            ) {
                return ctx.json({ error: 'Document not found.' }, 404);
            }

            const downloadUrl = mcpActor
                ? generateMcpDocumentDownloadUrl(doc.storagePath)
                : generateDownloadUrl(doc.storagePath);

            return ctx.json({
                data: {
                    downloadUrl,
                    fileName: doc.fileName,
                    ...(mcpActor
                        ? { mimeType: doc.mimeType, expiresInSeconds: 300 }
                        : {}),
                },
            });
        } catch (error) {
            console.error('Error generating download URL:', error);
            return ctx.json({ error: 'Failed to generate download URL' }, 500);
        }
    })

    // Transactions this document most likely belongs to, with the reasons
    .get('/:id/suggestions', clerkMiddleware(), async (ctx) => {
        const auth = getAuth(ctx);
        const { id } = ctx.req.param();

        if (!auth?.userId) {
            return ctx.json({ error: 'Unauthorized.' }, 401);
        }

        try {
            const doc = await getAuthorizedDocument({
                id,
                userId: auth.userId,
                requireUploader: true,
            });

            if (!doc) {
                return ctx.json({ error: 'Document not found.' }, 404);
            }

            const data = await suggestDocumentTransactions({
                userId: auth.userId,
                document: doc,
            });
            return ctx.json({ data });
        } catch (error) {
            console.error('Error suggesting transactions:', error);
            return ctx.json({ error: 'Failed to suggest transactions' }, 500);
        }
    })

    // Read a document's fields with the Claude API (costs money per call)
    .post('/:id/extract', clerkMiddleware(), async (ctx) => {
        const auth = getAuth(ctx);
        const { id } = ctx.req.param();

        if (!auth?.userId) {
            return ctx.json({ error: 'Unauthorized.' }, 401);
        }
        // Not offered to MCP clients: each reading costs money.
        if (getMcpFinanceActor(ctx)) {
            return ctx.json({ error: 'Not found.' }, 404);
        }

        if (!(await isAiExtractionEnabled(auth.userId))) {
            return ctx.json(
                {
                    error: 'Turn on “Read documents with AI” in Settings → Document types first.',
                },
                400,
            );
        }

        const doc = await getAuthorizedDocument({
            id,
            userId: auth.userId,
            requireUploader: true,
        });

        if (!doc) {
            return ctx.json({ error: 'Document not found.' }, 404);
        }
        // Settings promises e-invoices are never sent: their XML has it all.
        if (doc.extractionSource === 'xml') {
            return ctx.json(
                { error: 'This document was read from its e-invoice.' },
                400,
            );
        }

        const result = await extractAndSaveDocumentFields({
            document: doc,
            userId: auth.userId,
            source: 'documents_extract',
        });

        if (!result.ok) {
            return ctx.json({ error: result.error }, 422);
        }
        return ctx.json({ data: result.document });
    })

    // Update document metadata: its type, or the fields it carries
    .patch(
        '/:id',
        clerkMiddleware(),
        zValidator(
            'json',
            documentFieldsSchema.extend({
                documentTypeId: z.string().optional(),
            }),
        ),
        async (ctx) => {
            const auth = getAuth(ctx);
            const { id } = ctx.req.param();
            const { documentTypeId, ...fieldInput } = ctx.req.valid('json');
            const fields = cleanManualFields(fieldInput);
            const changesFields = Object.keys(fields).length > 0;

            if (!auth?.userId) {
                return ctx.json({ error: 'Unauthorized.' }, 401);
            }

            try {
                const doc = await getAuthorizedDocument({
                    id,
                    userId: auth.userId,
                    requireUploader: !!getMcpFinanceActor(ctx),
                });

                if (!doc) {
                    return ctx.json({ error: 'Document not found.' }, 404);
                }

                // If updating document type, verify it belongs to user
                if (documentTypeId) {
                    const [docType] = await db
                        .select()
                        .from(documentTypes)
                        .where(
                            and(
                                eq(documentTypes.id, documentTypeId),
                                eq(documentTypes.userId, auth.userId),
                            ),
                        );

                    if (!docType) {
                        return ctx.json(
                            { error: 'Document type not found.' },
                            404,
                        );
                    }
                }

                const updateData: Partial<typeof documents.$inferInsert> = {};
                if (documentTypeId) updateData.documentTypeId = documentTypeId;
                if (changesFields) {
                    Object.assign(updateData, toFieldColumns(fields), {
                        extractionSource: 'manual',
                        extractedAt: new Date(),
                        extractionError: null,
                    });
                }
                if (Object.keys(updateData).length === 0) {
                    return ctx.json({ data: doc });
                }

                const [updatedDoc] = await db
                    .update(documents)
                    .set(updateData)
                    .where(eq(documents.id, id))
                    .returning();

                await writeDocumentAuditEvent({
                    action: 'update',
                    userId: auth.userId,
                    before: doc,
                    after: updatedDoc,
                    source: getFinanceRouteSource(ctx, 'documents_update'),
                });

                return ctx.json({ data: updatedDoc });
            } catch (error) {
                console.error('Error updating document:', error);
                return ctx.json({ error: 'Failed to update document' }, 500);
            }
        },
    )

    // Delete a document
    .delete('/:id', clerkMiddleware(), async (ctx) => {
        const auth = getAuth(ctx);
        const { id } = ctx.req.param();

        if (!auth?.userId) {
            return ctx.json({ error: 'Unauthorized.' }, 401);
        }

        try {
            const doc = await getAuthorizedDocument({
                id,
                userId: auth.userId,
            });

            if (!doc) {
                return ctx.json({ error: 'Document not found.' }, 404);
            }

            const reason = await readLifecycleReason(ctx);

            // Soft delete the document (retain blob to avoid inconsistency)
            const [updatedDoc] = await db
                .update(documents)
                .set(
                    createDocumentSoftDeletePatch({
                        userId: auth.userId,
                        reason,
                    }),
                )
                .where(eq(documents.id, id))
                .returning();

            await writeDocumentAuditEvent({
                action: 'delete',
                userId: auth.userId,
                before: doc,
                after: updatedDoc,
                reason,
                source: 'documents_delete',
            });

            return ctx.json({ data: updatedDoc });
        } catch (error) {
            console.error('Error deleting document:', error);
            return ctx.json({ error: 'Failed to delete document' }, 500);
        }
    })

    // Restore a deleted document
    .post('/:id/restore', clerkMiddleware(), async (ctx) => {
        const auth = getAuth(ctx);
        const { id } = ctx.req.param();

        if (!auth?.userId) {
            return ctx.json({ error: 'Unauthorized.' }, 401);
        }

        try {
            const doc = await getAuthorizedDocument({
                id,
                userId: auth.userId,
                deleted: 'only',
            });

            if (!doc) {
                return ctx.json({ error: 'Document not found.' }, 404);
            }

            const reason = await readLifecycleReason(ctx);
            const [updatedDoc] = await db
                .update(documents)
                .set(
                    createDocumentRestorePatch({
                        userId: auth.userId,
                        reason,
                    }),
                )
                .where(eq(documents.id, id))
                .returning();

            await writeDocumentAuditEvent({
                action: 'restore',
                userId: auth.userId,
                before: doc,
                after: updatedDoc,
                reason,
                source: 'documents_restore',
            });

            return ctx.json({ data: updatedDoc });
        } catch (error) {
            console.error('Error restoring document:', error);
            return ctx.json({ error: 'Failed to restore document' }, 500);
        }
    })

    // Permanently purge a deleted document and its blob
    .post('/:id/purge', clerkMiddleware(), async (ctx) => {
        const auth = getAuth(ctx);
        const { id } = ctx.req.param();

        if (!auth?.userId) {
            return ctx.json({ error: 'Unauthorized.' }, 401);
        }

        try {
            const parsedPayload = await readPurgePayload(ctx);
            if (!parsedPayload.success) {
                return ctx.json(
                    { error: 'Permanent purge requires confirm: true.' },
                    400,
                );
            }

            const doc = await getAuthorizedDocument({
                id,
                userId: auth.userId,
                deleted: 'only',
            });

            if (!doc) {
                return ctx.json({ error: 'Document not found.' }, 404);
            }

            await deleteDocument(doc.storagePath);

            const [purgedDoc] = await db
                .delete(documents)
                .where(eq(documents.id, id))
                .returning();

            await writeDocumentAuditEvent({
                action: 'purge',
                userId: auth.userId,
                before: doc,
                after: null,
                reason: parsedPayload.data.reason ?? null,
                source: 'documents_purge',
            });

            return ctx.json({ data: purgedDoc });
        } catch (error) {
            console.error('Error purging document:', error);
            return ctx.json({ error: 'Failed to purge document' }, 500);
        }
    })

    // Generate upload URL for standalone document (no transaction)
    .post(
        '/generate-standalone-upload-url',
        clerkMiddleware(),
        zValidator(
            'json',
            z.object({
                fileName: z.string(),
            }),
        ),
        async (ctx) => {
            const auth = getAuth(ctx);
            const { fileName } = ctx.req.valid('json');

            if (!auth?.userId) {
                return ctx.json({ error: 'Unauthorized.' }, 401);
            }

            try {
                const { uploadUrl, storagePath } = generateStandaloneUploadUrl(
                    auth.userId,
                    fileName,
                    30, // 30 minutes expiration
                );

                return ctx.json({
                    data: {
                        uploadUrl,
                        storagePath,
                        expiresIn: 30,
                    },
                });
            } catch (error) {
                console.error('Error generating standalone upload URL:', error);
                return ctx.json(
                    { error: 'Failed to generate upload URL' },
                    500,
                );
            }
        },
    )

    // Save standalone document metadata (no transaction)
    .post(
        '/standalone',
        clerkMiddleware(),
        zValidator(
            'json',
            z.object({
                documentTypeId: z.string().optional(),
                fileName: z.string(),
                fileSize: z.number(),
                mimeType: z.string(),
                storagePath: z.string(),
            }),
        ),
        async (ctx) => {
            const auth = getAuth(ctx);
            let { documentTypeId, fileName, fileSize, mimeType, storagePath } =
                ctx.req.valid('json');

            if (!auth?.userId) {
                return ctx.json({ error: 'Unauthorized.' }, 401);
            }

            // Pick a type by filename when none was sent. The inbox lets
            // the user change it, so an unknown name gets a fallback type.
            try {
                documentTypeId = await getOrAutoCategorizeDocumentType(
                    documentTypeId,
                    fileName,
                    auth.userId,
                );
            } catch (err: unknown) {
                if (err instanceof Error) {
                    return ctx.json(
                        { error: 'Could not load document types.' },
                        500,
                    );
                }
                const fallback = fallbackDocumentType(
                    await db
                        .select()
                        .from(documentTypes)
                        .where(eq(documentTypes.userId, auth.userId))
                        .orderBy(asc(documentTypes.createdAt)),
                );
                if (!fallback) {
                    return ctx.json(
                        {
                            error: 'Add a document type in Settings → Document types first.',
                        },
                        400,
                    );
                }
                documentTypeId = fallback.id;
            }

            // Verify document type belongs to user
            const [docType] = await db
                .select()
                .from(documentTypes)
                .where(
                    and(
                        eq(documentTypes.id, documentTypeId),
                        eq(documentTypes.userId, auth.userId),
                    ),
                );

            if (!docType) {
                return ctx.json({ error: 'Document type not found.' }, 404);
            }

            // Verify storage path ownership
            if (!verifyStoragePathOwnership(storagePath, auth.userId)) {
                return ctx.json({ error: 'Invalid storage path.' }, 400);
            }

            try {
                const [data] = await db
                    .insert(documents)
                    .values({
                        id: createId(),
                        transactionId: null,
                        documentTypeId,
                        fileName,
                        fileSize,
                        mimeType,
                        storagePath,
                        uploadedBy: auth.userId,
                    })
                    .returning();

                await writeDocumentAuditEvent({
                    action: 'create',
                    userId: auth.userId,
                    after: data,
                    source: 'documents_standalone_upload',
                });

                await extractAfterUpload(data, auth.userId);

                return ctx.json({ data }, 201);
            } catch (error) {
                console.error(
                    'Error saving standalone document metadata:',
                    error,
                );
                return ctx.json({ error: 'Failed to save document' }, 500);
            }
        },
    )

    // Link a document to a transaction
    .post(
        '/:id/link',
        clerkMiddleware(),
        zValidator(
            'param',
            z.object({
                id: z.string(),
            }),
        ),
        zValidator(
            'json',
            z.object({
                transactionId: z.string(),
            }),
        ),
        async (ctx) => {
            const auth = getAuth(ctx);
            const { id } = ctx.req.valid('param');
            const { transactionId } = ctx.req.valid('json');
            const fromMcp = !!getMcpFinanceActor(ctx);

            if (!auth?.userId) {
                return ctx.json({ error: 'Unauthorized.' }, 401);
            }

            try {
                // Verify document exists and belongs to user
                const doc = await getAuthorizedDocument({
                    id,
                    userId: auth.userId,
                    requireUploader: fromMcp,
                });

                if (!doc) {
                    return ctx.json({ error: 'Document not found.' }, 404);
                }

                // Verify transaction belongs to user
                const transaction = await getAuthorizedTransaction(
                    transactionId,
                    auth.userId,
                    fromMcp,
                );

                if (!transaction) {
                    return ctx.json({ error: 'Transaction not found.' }, 404);
                }

                await createDocumentTransactionLink({
                    documentId: id,
                    transactionId,
                });

                const [updatedDoc] = doc.transactionId
                    ? [doc]
                    : await db
                          .update(documents)
                          .set({ transactionId })
                          .where(eq(documents.id, id))
                          .returning();

                await writeDocumentAuditEvent({
                    action: 'link',
                    userId: auth.userId,
                    before: doc,
                    after: updatedDoc,
                    source: getFinanceRouteSource(ctx, 'documents_link'),
                });

                return ctx.json({ data: updatedDoc });
            } catch (error) {
                console.error('Error linking document:', error);
                return ctx.json({ error: 'Failed to link document' }, 500);
            }
        },
    )

    // Unlink a document from its transaction
    .post(
        '/:id/unlink',
        clerkMiddleware(),
        zValidator(
            'param',
            z.object({
                id: z.string(),
            }),
        ),
        async (ctx) => {
            const auth = getAuth(ctx);
            const { id } = ctx.req.valid('param');
            const fromMcp = !!getMcpFinanceActor(ctx);

            if (!auth?.userId) {
                return ctx.json({ error: 'Unauthorized.' }, 401);
            }

            try {
                const doc = await getAuthorizedDocument({
                    id,
                    userId: auth.userId,
                    requireUploader: fromMcp,
                });

                if (!doc) {
                    return ctx.json({ error: 'Document not found.' }, 404);
                }

                const links = await db
                    .select()
                    .from(documentTransactionLinks)
                    .where(eq(documentTransactionLinks.documentId, id));

                if (!doc.transactionId && links.length === 0) {
                    return ctx.json(
                        { error: 'Document is not attached to a transaction.' },
                        400,
                    );
                }

                const payload = z
                    .object({ transactionId: z.string().optional() })
                    .safeParse(await readJsonPayload(ctx));
                const transactionId = payload.success
                    ? payload.data.transactionId
                    : undefined;
                if (fromMcp && !transactionId) {
                    return ctx.json(
                        { error: 'Choose a transaction to detach.' },
                        400,
                    );
                }

                if (transactionId) {
                    const transaction = await getAuthorizedTransaction(
                        transactionId,
                        auth.userId,
                        fromMcp,
                    );

                    if (!transaction) {
                        return ctx.json(
                            { error: 'Transaction not found.' },
                            404,
                        );
                    }

                    await db
                        .delete(documentTransactionLinks)
                        .where(
                            and(
                                eq(documentTransactionLinks.documentId, id),
                                eq(
                                    documentTransactionLinks.transactionId,
                                    transactionId,
                                ),
                            ),
                        );
                } else {
                    await db
                        .delete(documentTransactionLinks)
                        .where(eq(documentTransactionLinks.documentId, id));
                }

                const nextPrimaryTransactionId = transactionId
                    ? await getDocumentPrimaryTransactionId(id)
                    : null;
                const [updatedDoc] = await db
                    .update(documents)
                    .set({
                        transactionId:
                            !transactionId ||
                            doc.transactionId === transactionId
                                ? nextPrimaryTransactionId
                                : doc.transactionId,
                    })
                    .where(eq(documents.id, id))
                    .returning();

                await writeDocumentAuditEvent({
                    action: 'unlink',
                    userId: auth.userId,
                    before: doc,
                    after: updatedDoc,
                    source: getFinanceRouteSource(ctx, 'documents_unlink'),
                });

                return ctx.json({ data: updatedDoc });
            } catch (error) {
                console.error('Error unlinking document:', error);
                return ctx.json({ error: 'Failed to unlink document' }, 500);
            }
        },
    );

export default app;
