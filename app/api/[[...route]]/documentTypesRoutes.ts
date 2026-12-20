import { zValidator } from '@hono/zod-validator';
import { and, count, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import { db } from '@/db/drizzle';
import {
    documents,
    documentTypes,
    insertDocumentTypeSchema,
} from '@/db/schema';
import { writeAuditEvent } from '@/lib/audit';
import {
    clerkMiddleware,
    getAuth,
    getFinanceRouteSource,
    getMcpFinanceActor,
} from '@/lib/finance-route-auth';
import { createDocumentType } from '@/lib/services/document-types';

const writeDocumentTypeAuditEvent = async ({
    action,
    userId,
    before,
    after,
    source,
}: {
    action: 'create' | 'update' | 'delete';
    userId: string;
    before?: typeof documentTypes.$inferSelect | null;
    after?: typeof documentTypes.$inferSelect | null;
    source: string;
}) => {
    const resource = after ?? before;
    if (!resource) return;

    await writeAuditEvent(db, {
        userId,
        actorUserId: userId,
        actorType: 'user',
        action,
        resourceType: 'document_type',
        resourceId: resource.id,
        resourceLabel: resource.name,
        before: before ?? null,
        after: after ?? null,
        sourceMetadata: { source },
    });
};

const app = new Hono()
    // Get all document types for user
    .get('/', clerkMiddleware(), async (ctx) => {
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

    // Create a new document type
    .post(
        '/',
        clerkMiddleware(),
        zValidator(
            'json',
            insertDocumentTypeSchema
                .omit({ id: true, userId: true, createdAt: true })
                .extend({
                    name: z.string().min(1, 'Name is required'),
                    description: z.string().optional(),
                    isRequired: z.boolean().default(false),
                }),
        ),
        async (ctx) => {
            const auth = getAuth(ctx);
            const values = ctx.req.valid('json');

            if (!auth?.userId) {
                return ctx.json({ error: 'Unauthorized.' }, 401);
            }

            try {
                const result = await createDocumentType(
                    auth.userId,
                    values,
                    getFinanceRouteSource(ctx, 'document_types_create'),
                );
                if (!result.created && !getMcpFinanceActor(ctx)) {
                    return ctx.json(
                        {
                            error: 'Document type with this name already exists.',
                        },
                        400,
                    );
                }
                return ctx.json(result, result.created ? 201 : 200);
            } catch (error) {
                console.error('Error creating document type:', error);
                return ctx.json(
                    { error: 'Failed to create document type' },
                    500,
                );
            }
        },
    )

    // Update a document type
    .patch(
        '/:id',
        clerkMiddleware(),
        zValidator(
            'json',
            z.object({
                name: z.string().min(1).optional(),
                description: z.string().optional(),
                isRequired: z.boolean().optional(),
            }),
        ),
        async (ctx) => {
            const auth = getAuth(ctx);
            const { id } = ctx.req.param();
            const values = ctx.req.valid('json');

            if (!auth?.userId) {
                return ctx.json({ error: 'Unauthorized.' }, 401);
            }

            try {
                const [before] = await db
                    .select()
                    .from(documentTypes)
                    .where(
                        and(
                            eq(documentTypes.id, id),
                            eq(documentTypes.userId, auth.userId),
                        ),
                    );

                if (!before) {
                    return ctx.json({ error: 'Document type not found.' }, 404);
                }

                const [data] = await db
                    .update(documentTypes)
                    .set(values)
                    .where(
                        and(
                            eq(documentTypes.id, id),
                            eq(documentTypes.userId, auth.userId),
                        ),
                    )
                    .returning();

                await writeDocumentTypeAuditEvent({
                    action: 'update',
                    userId: auth.userId,
                    before,
                    after: data,
                    source: 'document_types_update',
                });

                return ctx.json({ data });
            } catch (error) {
                console.error('Error updating document type:', error);
                return ctx.json(
                    { error: 'Failed to update document type' },
                    500,
                );
            }
        },
    )

    // Delete a document type
    .delete('/:id', clerkMiddleware(), async (ctx) => {
        const auth = getAuth(ctx);
        const { id } = ctx.req.param();

        if (!auth?.userId) {
            return ctx.json({ error: 'Unauthorized.' }, 401);
        }

        try {
            const [before] = await db
                .select()
                .from(documentTypes)
                .where(
                    and(
                        eq(documentTypes.id, id),
                        eq(documentTypes.userId, auth.userId),
                    ),
                );

            if (!before) {
                return ctx.json({ error: 'Document type not found.' }, 404);
            }

            // Documents keep their type, including those in the trash.
            const [usage] = await db
                .select({ count: count() })
                .from(documents)
                .where(eq(documents.documentTypeId, id));
            if (usage && usage.count > 0) {
                return ctx.json(
                    {
                        error: `${usage.count} document${usage.count === 1 ? ' uses' : 's use'} this type, including any in the trash. Change their type first.`,
                    },
                    409,
                );
            }

            const [data] = await db
                .delete(documentTypes)
                .where(
                    and(
                        eq(documentTypes.id, id),
                        eq(documentTypes.userId, auth.userId),
                    ),
                )
                .returning();

            await writeDocumentTypeAuditEvent({
                action: 'delete',
                userId: auth.userId,
                before,
                after: null,
                source: 'document_types_delete',
            });

            return ctx.json({ data });
        } catch (error) {
            console.error('Error deleting document type:', error);
            return ctx.json({ error: 'Failed to delete document type' }, 500);
        }
    });

export default app;
