import { clerkMiddleware, getAuth } from '@hono/clerk-auth';
import { zValidator } from '@hono/zod-validator';
import { createId } from '@paralleldrive/cuid2';
import {
    and,
    desc,
    eq,
    gte,
    inArray,
    isNotNull,
    isNull,
    lte,
    or,
} from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import { db } from '@/db/drizzle';
import {
    accountingPeriods,
    accounts,
    insertAccountingPeriodSchema,
    settings,
    transactions,
} from '@/db/schema';
import { buildClosingEntries, summarizeClosing } from '@/lib/year-closing';

const toDay = (date: Date) => date.toISOString().slice(0, 10);

/** Every account a transaction names, on either side or as a single entry. */
const namesAccount = or(
    eq(transactions.accountId, accounts.id),
    eq(transactions.creditAccountId, accounts.id),
    eq(transactions.debitAccountId, accounts.id),
);

/**
 * Everything a period's closing is based on: the profit and loss and retained
 * earnings accounts, checked to be the user's, and the income and expenses to
 * close. The preview and the closing entries both start here.
 */
const loadClosing = async ({
    userId,
    startDate,
    endDate,
    profitAndLossAccountId,
    retainedEarningsAccountId,
}: {
    userId: string;
    startDate: Date;
    endDate: Date;
    profitAndLossAccountId: string;
    retainedEarningsAccountId?: string;
}) => {
    const targets = await db
        .select({ id: accounts.id, name: accounts.name, code: accounts.code })
        .from(accounts)
        .where(
            and(
                eq(accounts.userId, userId),
                inArray(
                    accounts.id,
                    [profitAndLossAccountId, retainedEarningsAccountId].filter(
                        (id) => id !== undefined,
                    ),
                ),
            ),
        );
    const profitAndLossAccount = targets.find(
        ({ id }) => id === profitAndLossAccountId,
    );
    if (!profitAndLossAccount) {
        return {
            error: 'Profit and loss account not found.',
            status: 404 as const,
        };
    }
    const retainedEarningsAccount =
        targets.find(({ id }) => id === retainedEarningsAccountId) ?? null;
    if (retainedEarningsAccountId && !retainedEarningsAccount) {
        return {
            error: 'Retained earnings account not found.',
            status: 404 as const,
        };
    }

    // Closing again would add a second set of entries. They count whatever
    // their date or status, through the period they belong to. When that
    // period was deleted, only their date is left to go by.
    const [closed] = await db
        .select({ id: transactions.id })
        .from(transactions)
        .innerJoin(accounts, namesAccount)
        .leftJoin(
            accountingPeriods,
            eq(accountingPeriods.id, transactions.closingPeriodId),
        )
        .where(
            and(
                eq(accounts.userId, userId),
                isNotNull(transactions.closingPeriodId),
                isNull(transactions.deletedAt),
                or(
                    and(
                        lte(accountingPeriods.startDate, endDate),
                        gte(accountingPeriods.endDate, startDate),
                    ),
                    and(
                        isNull(accountingPeriods.id),
                        gte(transactions.date, startDate),
                        lte(transactions.date, endDate),
                    ),
                ),
            ),
        )
        .limit(1);
    if (closed) {
        return {
            error: 'This period already has closing entries. Delete its "Year closing" transactions before closing it again.',
            status: 409 as const,
        };
    }

    const rows = await db
        .select({
            transactionId: transactions.id,
            status: transactions.status,
            amount: transactions.amount,
            singleAccountId: transactions.accountId,
            creditAccountId: transactions.creditAccountId,
            debitAccountId: transactions.debitAccountId,
            accountId: accounts.id,
            accountName: accounts.name,
            accountCode: accounts.code,
            accountClass: accounts.accountClass,
            accountType: accounts.accountType,
        })
        .from(transactions)
        .innerJoin(accounts, namesAccount)
        .where(
            and(
                eq(accounts.userId, userId),
                inArray(accounts.accountClass, ['income', 'expense']),
                or(
                    isNull(transactions.splitType),
                    eq(transactions.splitType, 'child'),
                ),
                isNull(transactions.deletedAt),
                // Another period's closing entries can be dated in this one.
                isNull(transactions.closingPeriodId),
                gte(transactions.date, startDate),
                lte(transactions.date, endDate),
            ),
        );

    return {
        profitAndLossAccount,
        retainedEarningsAccount,
        summary: summarizeClosing(rows),
    };
};

const app = new Hono()
    .get('/', clerkMiddleware(), async (ctx) => {
        const auth = getAuth(ctx);

        if (!auth?.userId) {
            return ctx.json({ error: 'Unauthorized.' }, 401);
        }

        const data = await db
            .select()
            .from(accountingPeriods)
            .where(eq(accountingPeriods.userId, auth.userId))
            .orderBy(desc(accountingPeriods.startDate));

        return ctx.json({ data });
    })
    .get(
        '/:id',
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

            if (!auth?.userId) {
                return ctx.json({ error: 'Unauthorized.' }, 401);
            }

            const [data] = await db
                .select()
                .from(accountingPeriods)
                .where(
                    and(
                        eq(accountingPeriods.id, id),
                        eq(accountingPeriods.userId, auth.userId),
                    ),
                );

            if (!data) {
                return ctx.json({ error: 'Period not found.' }, 404);
            }

            return ctx.json({ data });
        },
    )
    .post(
        '/',
        clerkMiddleware(),
        zValidator(
            'json',
            insertAccountingPeriodSchema.omit({ id: true, userId: true }),
        ),
        async (ctx) => {
            const auth = getAuth(ctx);
            const values = ctx.req.valid('json');

            if (!auth?.userId) {
                return ctx.json({ error: 'Unauthorized.' }, 401);
            }

            // Check for overlapping periods
            const overlappingPeriods = await db
                .select()
                .from(accountingPeriods)
                .where(
                    and(
                        eq(accountingPeriods.userId, auth.userId),
                        or(
                            // New period starts during an existing period
                            and(
                                lte(
                                    accountingPeriods.startDate,
                                    values.startDate,
                                ),
                                gte(
                                    accountingPeriods.endDate,
                                    values.startDate,
                                ),
                            ),
                            // New period ends during an existing period
                            and(
                                lte(
                                    accountingPeriods.startDate,
                                    values.endDate,
                                ),
                                gte(accountingPeriods.endDate, values.endDate),
                            ),
                            // New period completely encompasses an existing period
                            and(
                                gte(
                                    accountingPeriods.startDate,
                                    values.startDate,
                                ),
                                lte(accountingPeriods.endDate, values.endDate),
                            ),
                        ),
                    ),
                );

            if (overlappingPeriods.length > 0) {
                return ctx.json(
                    {
                        error: 'This period overlaps with an existing accounting period.',
                        overlappingPeriods,
                    },
                    400,
                );
            }

            const [data] = await db
                .insert(accountingPeriods)
                .values({
                    id: createId(),
                    ...values,
                    userId: auth.userId,
                })
                .returning();

            return ctx.json({ data });
        },
    )
    .patch(
        '/:id/close',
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
                notes: z.string().optional(),
            }),
        ),
        async (ctx) => {
            const auth = getAuth(ctx);
            const { id } = ctx.req.valid('param');
            const { notes } = ctx.req.valid('json');

            if (!auth?.userId) {
                return ctx.json({ error: 'Unauthorized.' }, 401);
            }

            // Get the period
            const [period] = await db
                .select()
                .from(accountingPeriods)
                .where(
                    and(
                        eq(accountingPeriods.id, id),
                        eq(accountingPeriods.userId, auth.userId),
                    ),
                );

            if (!period) {
                return ctx.json({ error: 'Period not found.' }, 404);
            }

            if (period.status === 'closed') {
                return ctx.json({ error: 'Period is already closed.' }, 400);
            }

            // Close the period
            const [data] = await db
                .update(accountingPeriods)
                .set({
                    status: 'closed',
                    closedAt: new Date(),
                    closedBy: auth.userId,
                    notes: notes || period.notes,
                })
                .where(eq(accountingPeriods.id, id))
                .returning();

            return ctx.json({ data });
        },
    )
    .patch(
        '/:id/reopen',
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

            if (!auth?.userId) {
                return ctx.json({ error: 'Unauthorized.' }, 401);
            }

            // Get the period
            const [period] = await db
                .select()
                .from(accountingPeriods)
                .where(
                    and(
                        eq(accountingPeriods.id, id),
                        eq(accountingPeriods.userId, auth.userId),
                    ),
                );

            if (!period) {
                return ctx.json({ error: 'Period not found.' }, 404);
            }

            if (period.status === 'open') {
                return ctx.json({ error: 'Period is already open.' }, 400);
            }

            // Reopen the period
            const [data] = await db
                .update(accountingPeriods)
                .set({
                    status: 'open',
                    closedAt: null,
                    closedBy: null,
                })
                .where(eq(accountingPeriods.id, id))
                .returning();

            return ctx.json({ data });
        },
    )
    .delete(
        '/:id',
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

            if (!auth?.userId) {
                return ctx.json({ error: 'Unauthorized.' }, 401);
            }

            const [data] = await db
                .delete(accountingPeriods)
                .where(
                    and(
                        eq(accountingPeriods.id, id),
                        eq(accountingPeriods.userId, auth.userId),
                    ),
                )
                .returning();

            if (!data) {
                return ctx.json({ error: 'Period not found.' }, 404);
            }

            return ctx.json({ data });
        },
    )
    .post(
        '/preview-closing',
        clerkMiddleware(),
        zValidator(
            'json',
            z.object({
                startDate: z.coerce.date(),
                endDate: z.coerce.date(),
                profitAndLossAccountId: z.string(),
                retainedEarningsAccountId: z.string().optional(),
            }),
        ),
        async (ctx) => {
            const auth = getAuth(ctx);
            const {
                startDate,
                endDate,
                profitAndLossAccountId,
                retainedEarningsAccountId,
            } = ctx.req.valid('json');

            if (!auth?.userId) {
                return ctx.json({ error: 'Unauthorized.' }, 401);
            }

            const closing = await loadClosing({
                userId: auth.userId,
                startDate,
                endDate,
                profitAndLossAccountId,
                retainedEarningsAccountId,
            });
            if ('error' in closing) {
                return ctx.json({ error: closing.error }, closing.status);
            }

            return ctx.json({
                data: {
                    ...closing.summary,
                    profitAndLossAccount: closing.profitAndLossAccount,
                    retainedEarningsAccount: closing.retainedEarningsAccount,
                },
            });
        },
    )
    .post(
        '/create-closing-entries',
        clerkMiddleware(),
        zValidator(
            'json',
            z.object({
                periodId: z.string(),
                profitAndLossAccountId: z.string(),
                retainedEarningsAccountId: z.string().optional(),
                closingDate: z.coerce.date(),
                transactionStatus: z
                    .enum(['draft', 'pending', 'completed', 'reconciled'])
                    .default('completed'),
            }),
        ),
        async (ctx) => {
            const auth = getAuth(ctx);
            const {
                periodId,
                profitAndLossAccountId,
                retainedEarningsAccountId,
                closingDate,
                transactionStatus,
            } = ctx.req.valid('json');

            if (!auth?.userId) {
                return ctx.json({ error: 'Unauthorized.' }, 401);
            }

            // Get the period
            const [period] = await db
                .select()
                .from(accountingPeriods)
                .where(
                    and(
                        eq(accountingPeriods.id, periodId),
                        eq(accountingPeriods.userId, auth.userId),
                    ),
                );

            if (!period) {
                return ctx.json({ error: 'Period not found.' }, 404);
            }

            const closing = await loadClosing({
                userId: auth.userId,
                startDate: period.startDate,
                endDate: period.endDate,
                profitAndLossAccountId,
                retainedEarningsAccountId,
            });
            if ('error' in closing) {
                return ctx.json({ error: closing.error }, closing.status);
            }

            const [userSettings] = await db
                .select({ doubleEntryMode: settings.doubleEntryMode })
                .from(settings)
                .where(eq(settings.userId, auth.userId));

            const entries = buildClosingEntries(closing.summary, {
                doubleEntryMode: userSettings?.doubleEntryMode ?? false,
                profitAndLossAccountId,
                retainedEarningsAccountId,
            });
            if (entries.length === 0) {
                return ctx.json({ data: [] });
            }

            const days = `${toDay(period.startDate)} to ${toDay(period.endDate)}`;
            const notes = {
                account: `Closing entry for period ${days}`,
                'net-result': `Net result for period ${days}`,
                'retained-earnings': `Transfer net result to retained earnings for period ${days}`,
            };
            const splitGroupId = createId();
            const statusChangedAt = new Date();

            // One statement, so either every entry is written or none is.
            // The production driver (neon-http) has no `db.transaction`.
            const data = await db
                .insert(transactions)
                .values(
                    entries.map(({ kind, ...entry }) => ({
                        ...entry,
                        id: createId(),
                        notes: notes[kind],
                        date: closingDate,
                        status: transactionStatus,
                        statusChangedAt,
                        statusChangedBy: auth.userId,
                        splitGroupId,
                        splitType: 'child',
                        closingPeriodId: periodId,
                    })),
                )
                .returning();

            return ctx.json({ data });
        },
    );

export default app;
