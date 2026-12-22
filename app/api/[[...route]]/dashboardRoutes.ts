import { clerkMiddleware, getAuth } from '@hono/clerk-auth';
import { zValidator } from '@hono/zod-validator';
import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';

import { db } from '@/db/drizzle';
import { dashboardLayouts } from '@/db/schema';
import { migrateLegacyWidgets } from '@/lib/widgets/migrate-legacy';
import type { WidgetConfig } from '@/lib/widgets/types';

// Widget configuration schemas. Keys a widget no longer has (the old
// `refreshRate`, and `dataSource` on Trend and Breakdown) are dropped on save.
const baseWidgetConfigSchema = z.object({
    id: z.string(),
    title: z.string().optional(),
    colSpan: z.number().min(1).max(4).optional(),
});

const financialSummaryWidgetConfigSchema = baseWidgetConfigSchema.extend({
    type: z.literal('financial-summary'),
    // `balance` is the old Balance card. A tab still on the old version can
    // save it; it's accepted, and converted when the layout is next read.
    summaryType: z.enum(['cash', 'income', 'expenses', 'net', 'balance']),
    accountId: z.string().optional(),
});

const graphWidgetConfigSchema = baseWidgetConfigSchema.extend({
    type: z.literal('graph'),
    chartType: z.enum(['area', 'bar', 'line']),
    accumulation: z.enum(['none', 'week', 'month']).optional(),
});

const chartWidgetConfigSchema = baseWidgetConfigSchema.extend({
    type: z.literal('chart'),
    chartType: z.enum(['pie', 'radar', 'radial']),
});

const monthlyCashflowWidgetConfigSchema = baseWidgetConfigSchema.extend({
    type: z.literal('monthly-cashflow'),
});

const needsAttentionWidgetConfigSchema = baseWidgetConfigSchema.extend({
    type: z.literal('needs-attention'),
});

const recentActivityWidgetConfigSchema = baseWidgetConfigSchema.extend({
    type: z.literal('recent-activity'),
});

const widgetConfigSchema = z.discriminatedUnion('type', [
    financialSummaryWidgetConfigSchema,
    graphWidgetConfigSchema,
    chartWidgetConfigSchema,
    monthlyCashflowWidgetConfigSchema,
    needsAttentionWidgetConfigSchema,
    recentActivityWidgetConfigSchema,
]);

const app = new Hono()
    .get('/', clerkMiddleware(), async (ctx) => {
        const auth = getAuth(ctx);

        if (!auth?.userId) {
            return ctx.json({ error: 'Unauthorized.' }, 401);
        }

        const [data] = await db
            .select()
            .from(dashboardLayouts)
            .where(eq(dashboardLayouts.userId, auth.userId));

        if (!data) {
            // Return default layout if none exists
            return ctx.json({
                data: {
                    userId: auth.userId,
                    widgets: [],
                },
            });
        }

        let saved: unknown;
        try {
            saved = JSON.parse(data.widgetsConfig || '[]');
        } catch {
            saved = 'unreadable';
        }

        // Layouts saved before the widget redesign can still hold the
        // legacy widgets; rewrite them once, here, and save the result.
        const { widgets, changed } = migrateLegacyWidgets(saved);
        if (changed) {
            await db
                .update(dashboardLayouts)
                .set({
                    widgetsConfig: JSON.stringify(widgets),
                    updatedAt: new Date(),
                })
                .where(eq(dashboardLayouts.userId, auth.userId));
        }

        return ctx.json({
            data: {
                userId: data.userId,
                // Saved by PATCH, which validates each widget.
                widgets: widgets as unknown as WidgetConfig[],
            },
        });
    })
    .patch(
        '/',
        clerkMiddleware(),
        zValidator(
            'json',
            z.object({
                widgets: z.array(widgetConfigSchema),
            }),
        ),
        async (ctx) => {
            const auth = getAuth(ctx);
            const values = ctx.req.valid('json');

            if (!auth?.userId) {
                return ctx.json({ error: 'Unauthorized.' }, 401);
            }

            const widgetsConfig = JSON.stringify(values.widgets);

            const [existingLayout] = await db
                .select()
                .from(dashboardLayouts)
                .where(eq(dashboardLayouts.userId, auth.userId));

            let data: typeof existingLayout;

            if (existingLayout) {
                [data] = await db
                    .update(dashboardLayouts)
                    .set({
                        widgetsConfig,
                        updatedAt: new Date(),
                    })
                    .where(eq(dashboardLayouts.userId, auth.userId))
                    .returning();
            } else {
                [data] = await db
                    .insert(dashboardLayouts)
                    .values({
                        userId: auth.userId,
                        widgetsConfig,
                        updatedAt: new Date(),
                    })
                    .returning();
            }

            const parsed = {
                userId: data.userId,
                widgets: JSON.parse(data.widgetsConfig || '[]'),
            };

            return ctx.json({ data: parsed });
        },
    );

export default app;
