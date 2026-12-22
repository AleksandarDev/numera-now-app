import { clerkMiddleware, getAuth } from '@hono/clerk-auth';
import { zValidator } from '@hono/zod-validator';
import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';

import { db } from '@/db/drizzle';
import { settings } from '@/db/schema';
import { isAiExtractionConfigured } from '@/lib/document-extraction';

const reconciliationConditionsSchema = z.array(
    z.enum(['hasReceipt', 'isReviewed', 'isApproved']),
);

const app = new Hono()
    .get('/', clerkMiddleware(), async (ctx) => {
        const auth = getAuth(ctx);

        if (!auth?.userId) {
            return ctx.json({ error: 'Unauthorized.' }, 401);
        }

        const [data] = await db
            .select()
            .from(settings)
            .where(eq(settings.userId, auth.userId));

        if (!data) {
            return ctx.json({
                data: {
                    userId: auth.userId,
                    doubleEntryMode: false,
                    autoDraftToPending: false,
                    reconciliationConditions: [],
                    minRequiredDocuments: 0,
                    requiredDocumentTypeIds: [],
                    defaultCustomerCountry: null,
                    aiDocumentExtraction: false,
                    // Whether ANTHROPIC_API_KEY is set; the switch is
                    // hidden without it.
                    aiDocumentExtractionAvailable: isAiExtractionConfigured(),
                    bookkeepingModeConfirmedAt: null,
                    onboardingDismissedAt: null,
                },
            });
        }

        const parsed = {
            ...data,
            aiDocumentExtraction: data.aiDocumentExtraction === true,
            aiDocumentExtractionAvailable: isAiExtractionConfigured(),
            reconciliationConditions: JSON.parse(
                data.reconciliationConditions || '[]',
            ),
            requiredDocumentTypeIds: JSON.parse(
                data.requiredDocumentTypeIds || '[]',
            ),
        };

        return ctx.json({ data: parsed });
    })
    .patch(
        '/',
        clerkMiddleware(),
        zValidator(
            'json',
            z.object({
                doubleEntryMode: z.boolean().optional(),
                autoDraftToPending: z.boolean().optional(),
                reconciliationConditions:
                    reconciliationConditionsSchema.optional(),
                minRequiredDocuments: z.number().int().min(0).optional(),
                requiredDocumentTypeIds: z.array(z.string()).optional(),
                defaultCustomerCountry: z.string().nullable().optional(),
                // Turning this on agrees to send document contents to
                // Anthropic.
                aiDocumentExtraction: z.boolean().optional(),
                // Hides the setup checklist, or brings it back.
                onboardingDismissed: z.boolean().optional(),
            }),
        ),
        async (ctx) => {
            const auth = getAuth(ctx);
            const values = ctx.req.valid('json');

            if (!auth?.userId) {
                return ctx.json({ error: 'Unauthorized.' }, 401);
            }

            if (values.aiDocumentExtraction && !isAiExtractionConfigured()) {
                return ctx.json(
                    {
                        error: 'AI reading needs ANTHROPIC_API_KEY on the server.',
                    },
                    400,
                );
            }

            const updateValues: {
                doubleEntryMode?: boolean;
                autoDraftToPending?: boolean;
                reconciliationConditions?: string;
                minRequiredDocuments?: number;
                requiredDocumentTypeIds?: string;
                defaultCustomerCountry?: string | null;
                aiDocumentExtraction?: boolean;
                bookkeepingModeConfirmedAt?: Date;
                onboardingDismissedAt?: Date | null;
            } = {};

            if (values.doubleEntryMode !== undefined) {
                updateValues.doubleEntryMode = values.doubleEntryMode;
                // Sending the mode is choosing it, also when it stays the same.
                updateValues.bookkeepingModeConfirmedAt = new Date();
            }

            if (values.onboardingDismissed !== undefined) {
                updateValues.onboardingDismissedAt = values.onboardingDismissed
                    ? new Date()
                    : null;
            }

            if (values.autoDraftToPending !== undefined) {
                updateValues.autoDraftToPending = values.autoDraftToPending;
            }

            if (values.reconciliationConditions !== undefined) {
                updateValues.reconciliationConditions = JSON.stringify(
                    values.reconciliationConditions,
                );
            }

            if (values.minRequiredDocuments !== undefined) {
                updateValues.minRequiredDocuments = values.minRequiredDocuments;
            }

            if (values.requiredDocumentTypeIds !== undefined) {
                updateValues.requiredDocumentTypeIds = JSON.stringify(
                    values.requiredDocumentTypeIds,
                );
            }

            if (values.defaultCustomerCountry !== undefined) {
                updateValues.defaultCustomerCountry =
                    values.defaultCustomerCountry;
            }

            if (values.aiDocumentExtraction !== undefined) {
                updateValues.aiDocumentExtraction = values.aiDocumentExtraction;
            }

            const [existingSettings] = await db
                .select()
                .from(settings)
                .where(eq(settings.userId, auth.userId));

            let data: typeof existingSettings;

            if (existingSettings) {
                [data] = await db
                    .update(settings)
                    .set(updateValues)
                    .where(eq(settings.userId, auth.userId))
                    .returning();
            } else {
                [data] = await db
                    .insert(settings)
                    .values({
                        userId: auth.userId,
                        doubleEntryMode: values.doubleEntryMode || false,
                        autoDraftToPending: values.autoDraftToPending || false,
                        reconciliationConditions:
                            values.reconciliationConditions !== undefined
                                ? JSON.stringify(
                                      values.reconciliationConditions,
                                  )
                                : '[]',
                        minRequiredDocuments: values.minRequiredDocuments ?? 0,
                        requiredDocumentTypeIds:
                            values.requiredDocumentTypeIds !== undefined
                                ? JSON.stringify(values.requiredDocumentTypeIds)
                                : '[]',
                        defaultCustomerCountry:
                            values.defaultCustomerCountry ?? null,
                        aiDocumentExtraction:
                            values.aiDocumentExtraction ?? false,
                        bookkeepingModeConfirmedAt:
                            updateValues.bookkeepingModeConfirmedAt ?? null,
                        onboardingDismissedAt:
                            updateValues.onboardingDismissedAt ?? null,
                    })
                    .returning();
            }

            const parsed = {
                ...data,
                aiDocumentExtraction: data.aiDocumentExtraction === true,
                aiDocumentExtractionAvailable: isAiExtractionConfigured(),
                reconciliationConditions: JSON.parse(
                    data.reconciliationConditions || '[]',
                ),
                requiredDocumentTypeIds: JSON.parse(
                    data.requiredDocumentTypeIds || '[]',
                ),
            };

            return ctx.json({ data: parsed });
        },
    );

export default app;
