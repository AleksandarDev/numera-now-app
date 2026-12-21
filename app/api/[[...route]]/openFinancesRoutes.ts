import { clerkMiddleware, getAuth } from '@hono/clerk-auth';
import { zValidator } from '@hono/zod-validator';
import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import { db } from '@/db/drizzle';
import { openFinancesSettings } from '@/db/schema';
import { getOpenFinancesPayload } from '@/lib/services/open-finances';

const app = new Hono()
    // Get open finances settings
    .get('/', clerkMiddleware(), async (ctx) => {
        const auth = getAuth(ctx);

        if (!auth?.userId) {
            return ctx.json({ error: 'Unauthorized.' }, 401);
        }

        const [data] = await db
            .select()
            .from(openFinancesSettings)
            .where(eq(openFinancesSettings.userId, auth.userId));

        return ctx.json({ data: data ?? null });
    })
    // Update open finances settings
    .patch(
        '/',
        clerkMiddleware(),
        zValidator(
            'json',
            z.object({
                isEnabled: z.boolean().optional(),
                exposedMetrics: z.string().optional(),
                pageTitle: z.string().nullable().optional(),
                pageDescription: z.string().nullable().optional(),
                allowEmbedding: z.boolean().optional(),
            }),
        ),
        async (ctx) => {
            const auth = getAuth(ctx);
            const values = ctx.req.valid('json');

            if (!auth?.userId) {
                return ctx.json({ error: 'Unauthorized.' }, 401);
            }

            // Update values with timestamp
            const parsedValues = {
                ...values,
                updatedAt: new Date(),
            };

            // Try to update first
            const [data] = await db
                .update(openFinancesSettings)
                .set(parsedValues)
                .where(eq(openFinancesSettings.userId, auth.userId))
                .returning();

            // If no rows were updated, insert a new record
            if (!data) {
                const [newData] = await db
                    .insert(openFinancesSettings)
                    .values({
                        userId: auth.userId,
                        ...parsedValues,
                    })
                    .returning();
                return ctx.json({ data: newData });
            }

            return ctx.json({ data });
        },
    )
    // The public page's data for the signed-in owner, including metrics
    // that aren't shared, even while the page is off. Feeds the settings
    // preview.
    .get('/preview', clerkMiddleware(), async (ctx) => {
        const auth = getAuth(ctx);

        if (!auth?.userId) {
            return ctx.json({ error: 'Unauthorized.' }, 401);
        }

        const data = await getOpenFinancesPayload(auth.userId, {
            preview: true,
        });
        if (!data) {
            return ctx.json({ error: 'Preview not available.' }, 404);
        }

        return ctx.json({ data });
    })
    // Public endpoint - Get public financial data (no authentication required)
    .get('/public/:userId', async (ctx) => {
        const userId = ctx.req.param('userId');

        if (!userId) {
            return ctx.json({ error: 'User ID is required.' }, 400);
        }

        // Only the shared metrics, and only while the page is on
        const data = await getOpenFinancesPayload(userId);
        if (!data) {
            return ctx.json(
                { error: 'Open finances not enabled for this user.' },
                404,
            );
        }

        return ctx.json({ data });
    });

export default app;
