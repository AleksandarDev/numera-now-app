import { zValidator } from '@hono/zod-validator';
import { createId } from '@paralleldrive/cuid2';
import {
    aliasedTable,
    and,
    asc,
    eq,
    gte,
    inArray,
    isNull,
    lt,
    or,
    sql,
} from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';

import { db } from '@/db/drizzle';
import {
    accounts,
    customers,
    insertAccountSchema,
    transactions,
} from '@/db/schema';
import {
    createAccountPayload,
    updateAccountPayload,
} from '@/lib/finance-record-schemas';
import { clerkMiddleware, getAuth } from '@/lib/finance-route-auth';
import {
    buildLedger,
    getCounterSide,
    getNormalBalance,
    getOpeningBalance,
} from '@/lib/ledger';
import { addDays, parseDay } from '@/lib/period';
import { createAccountsWithNewCodes } from '@/lib/services/account-templates';
import { getAccount, listAccounts } from '@/lib/services/finance-entities';

const app = new Hono()
    .get(
        '/',
        zValidator(
            'query',
            z.object({
                search: z.string().optional(),
                page: z.string().optional(),
                pageSize: z.string().optional(),
                accountId: z.string().optional(),
                showClosed: z
                    .string()
                    .optional()
                    .transform((val) => val === 'true'),
            }),
        ),
        clerkMiddleware(),
        async (ctx) => {
            const auth = getAuth(ctx);
            const { page, pageSize, accountId, search, showClosed } =
                ctx.req.valid('query');
            if (
                (page && !Number.isInteger(Number(page))) ||
                (pageSize && !Number.isInteger(Number(pageSize)))
            ) {
                return ctx.json({ error: 'Invalid page or pageSize.' }, 400);
            }

            if (!auth?.userId) {
                return ctx.json({ error: 'Unauthorized.' }, 401);
            }

            const dataWithValidation = await listAccounts({
                userId: auth.userId,
                accountId,
                search,
                showClosed,
                offset: page ? Number(page) * Number(pageSize) : 0,
                limit: pageSize ? Number(pageSize) : 10,
                // Pickers and the Accounts page ask for every account at
                // once. A full chart of accounts has well over 100.
                maxLimit: 10_000,
            });

            return ctx.json({ data: dataWithValidation });
        },
    )
    .get(
        '/:id',
        zValidator(
            'param',
            z.object({
                id: z.string().optional(),
            }),
        ),
        clerkMiddleware(),
        async (ctx) => {
            const auth = getAuth(ctx);
            const { id } = ctx.req.valid('param');

            if (!id) {
                return ctx.json({ error: 'Missing id.' }, 400);
            }

            if (!auth?.userId) {
                return ctx.json({ error: 'Unauthorized.' }, 401);
            }

            const data = await getAccount({ userId: auth.userId, id });

            if (!data) {
                return ctx.json({ error: 'Not found.' }, 404);
            }

            return ctx.json({ data });
        },
    )
    .get(
        '/:id/ledger',
        zValidator(
            'param',
            z.object({
                id: z.string(),
            }),
        ),
        zValidator(
            'query',
            z.object({
                from: z.string().optional(),
                to: z.string().optional(),
                search: z.string().optional(),
            }),
        ),
        clerkMiddleware(),
        async (ctx) => {
            const auth = getAuth(ctx);
            const { id } = ctx.req.valid('param');
            const { from, to, search } = ctx.req.valid('query');

            if (!auth?.userId) {
                return ctx.json({ error: 'Unauthorized.' }, 401);
            }

            // Whole days in UTC, like the transactions list: `to` includes
            // its own day.
            const fromDate = from ? parseDay(from) : null;
            const toDate = to ? parseDay(to) : null;
            if ((from && !fromDate) || (to && !toDate)) {
                return ctx.json(
                    { error: 'Invalid from or to; use yyyy-MM-dd.' },
                    400,
                );
            }
            const beforeDate = to ? parseDay(addDays(to, 1)) : null;

            // First verify the account exists and belongs to the user
            const [account] = await db
                .select({
                    id: accounts.id,
                    name: accounts.name,
                    code: accounts.code,
                    accountClass: accounts.accountClass,
                    accountType: accounts.accountType,
                    openingBalance: accounts.openingBalance,
                })
                .from(accounts)
                .where(
                    and(eq(accounts.userId, auth.userId), eq(accounts.id, id)),
                );

            if (!account) {
                return ctx.json({ error: 'Account not found.' }, 404);
            }

            // The account's postings: split children count, their parents
            // don't, and deleted transactions are left out.
            const postsToAccount = and(
                or(
                    eq(transactions.accountId, id),
                    eq(transactions.creditAccountId, id),
                    eq(transactions.debitAccountId, id),
                ),
                or(
                    isNull(transactions.splitType),
                    eq(transactions.splitType, 'child'),
                ),
                isNull(transactions.deletedAt),
            );

            const creditAccounts = aliasedTable(accounts, 'ledgerCredit');
            const debitAccounts = aliasedTable(accounts, 'ledgerDebit');

            const [priorEntries, periodEntries] = await Promise.all([
                // Everything before the period, for the balance carried in.
                fromDate
                    ? db
                          .select({
                              amount: transactions.amount,
                              accountId: transactions.accountId,
                              creditAccountId: transactions.creditAccountId,
                              debitAccountId: transactions.debitAccountId,
                          })
                          .from(transactions)
                          .where(
                              and(
                                  postsToAccount,
                                  lt(transactions.date, fromDate),
                              ),
                          )
                    : Promise.resolve([]),
                db
                    .select({
                        id: transactions.id,
                        date: transactions.date,
                        amount: transactions.amount,
                        payee: transactions.payee,
                        notes: transactions.notes,
                        accountId: transactions.accountId,
                        creditAccountId: transactions.creditAccountId,
                        debitAccountId: transactions.debitAccountId,
                        status: transactions.status,
                        payeeCustomerId: transactions.payeeCustomerId,
                        customerName: customers.name,
                        creditAccountName: creditAccounts.name,
                        creditAccountCode: creditAccounts.code,
                        debitAccountName: debitAccounts.name,
                        debitAccountCode: debitAccounts.code,
                    })
                    .from(transactions)
                    .leftJoin(
                        customers,
                        eq(transactions.payeeCustomerId, customers.id),
                    )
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
                            postsToAccount,
                            fromDate
                                ? gte(transactions.date, fromDate)
                                : undefined,
                            beforeDate
                                ? lt(transactions.date, beforeDate)
                                : undefined,
                        ),
                    )
                    .orderBy(asc(transactions.date), asc(transactions.id)),
            ]);

            const normalBalance = getNormalBalance(account.accountClass);
            const ledger = buildLedger({
                accountId: id,
                normalBalance,
                openingBalance: getOpeningBalance({
                    accountId: id,
                    normalBalance,
                    accountOpeningBalance: account.openingBalance,
                    priorEntries,
                }),
                entries: periodEntries,
            });

            // Search hides entries after the balances are worked out, so
            // the balances stay those of the whole period.
            const needle = search?.trim().toLowerCase();
            const entries = ledger.entries
                .filter(
                    (entry) =>
                        !needle ||
                        [entry.payee, entry.customerName, entry.notes].some(
                            (value) => value?.toLowerCase().includes(needle),
                        ),
                )
                .map(
                    ({
                        creditAccountName,
                        creditAccountCode,
                        debitAccountName,
                        debitAccountCode,
                        ...entry
                    }) => {
                        const side = getCounterSide(entry, id);
                        const counter =
                            side === 'credit'
                                ? {
                                      id: entry.creditAccountId,
                                      name: creditAccountName,
                                      code: creditAccountCode,
                                  }
                                : side === 'debit'
                                  ? {
                                        id: entry.debitAccountId,
                                        name: debitAccountName,
                                        code: debitAccountCode,
                                    }
                                  : null;
                        return {
                            ...entry,
                            counterAccount:
                                counter?.id && counter.name
                                    ? {
                                          id: counter.id,
                                          name: counter.name,
                                          code: counter.code,
                                      }
                                    : null,
                        };
                    },
                );

            return ctx.json({
                data: {
                    account,
                    from: from ?? null,
                    to: to ?? null,
                    openingBalance: ledger.openingBalance,
                    closingBalance: ledger.closingBalance,
                    debit: ledger.debit,
                    credit: ledger.credit,
                    months: ledger.months,
                    entries,
                },
            });
        },
    )
    .get('/balances/open', clerkMiddleware(), async (ctx) => {
        const auth = getAuth(ctx);

        if (!auth?.userId) {
            return ctx.json({ error: 'Unauthorized.' }, 401);
        }

        // Get all open accounts for this user
        const openAccounts = await db
            .select({
                id: accounts.id,
                code: accounts.code,
                isReadOnly: accounts.isReadOnly,
                openingBalance: accounts.openingBalance,
                accountClass: accounts.accountClass,
            })
            .from(accounts)
            .where(
                and(
                    eq(accounts.userId, auth.userId),
                    eq(accounts.isOpen, true),
                ),
            );

        // Get non-read-only account IDs (these have transactions)
        const nonReadOnlyAccountIds = openAccounts
            .filter((a) => !a.isReadOnly)
            .map((a) => a.id);

        // If no non-read-only accounts, skip transaction query
        const transactionTotals: Record<
            string,
            { debitTotal: number; creditTotal: number }
        > = {};

        if (nonReadOnlyAccountIds.length > 0) {
            // Aggregate transaction totals per account using SQL
            // This is much more efficient than fetching all transactions
            const debitTotals = await db
                .select({
                    accountId: transactions.debitAccountId,
                    total: sql<number>`COALESCE(SUM(${transactions.amount}), 0)`.as(
                        'total',
                    ),
                })
                .from(transactions)
                .where(
                    and(
                        inArray(
                            transactions.debitAccountId,
                            nonReadOnlyAccountIds,
                        ),
                        or(
                            isNull(transactions.splitType),
                            eq(transactions.splitType, 'child'),
                        ),
                        isNull(transactions.deletedAt),
                    ),
                )
                .groupBy(transactions.debitAccountId);

            const creditTotals = await db
                .select({
                    accountId: transactions.creditAccountId,
                    total: sql<number>`COALESCE(SUM(${transactions.amount}), 0)`.as(
                        'total',
                    ),
                })
                .from(transactions)
                .where(
                    and(
                        inArray(
                            transactions.creditAccountId,
                            nonReadOnlyAccountIds,
                        ),
                        or(
                            isNull(transactions.splitType),
                            eq(transactions.splitType, 'child'),
                        ),
                        isNull(transactions.deletedAt),
                    ),
                )
                .groupBy(transactions.creditAccountId);

            // Build transaction totals map
            for (const row of debitTotals) {
                if (row.accountId) {
                    if (!transactionTotals[row.accountId]) {
                        transactionTotals[row.accountId] = {
                            debitTotal: 0,
                            creditTotal: 0,
                        };
                    }
                    transactionTotals[row.accountId].debitTotal = Number(
                        row.total,
                    );
                }
            }

            for (const row of creditTotals) {
                if (row.accountId) {
                    if (!transactionTotals[row.accountId]) {
                        transactionTotals[row.accountId] = {
                            debitTotal: 0,
                            creditTotal: 0,
                        };
                    }
                    transactionTotals[row.accountId].creditTotal = Number(
                        row.total,
                    );
                }
            }
        }

        // Calculate balances for non-read-only accounts
        const balances: Record<string, number> = {};

        for (const account of openAccounts) {
            if (account.isReadOnly) continue;

            const totals = transactionTotals[account.id] || {
                debitTotal: 0,
                creditTotal: 0,
            };

            // Calculate balance based on account class
            // Default to debit normal if no class set
            const accountClass = account.accountClass || 'asset';
            const normalBalance =
                accountClass === 'asset' || accountClass === 'expense'
                    ? 'debit'
                    : 'credit';

            if (normalBalance === 'debit') {
                // Debit normal: Opening + Debits - Credits
                balances[account.id] =
                    account.openingBalance +
                    totals.debitTotal -
                    totals.creditTotal;
            } else {
                // Credit normal: Opening + Credits - Debits
                balances[account.id] =
                    account.openingBalance +
                    totals.creditTotal -
                    totals.debitTotal;
            }
        }

        // Calculate balances for read-only accounts (sum of children + own opening balance)
        // Sort by code length descending so we process children before parents
        const readOnlyAccounts = openAccounts
            .filter((a) => a.isReadOnly && a.code)
            .sort((a, b) => (b.code?.length ?? 0) - (a.code?.length ?? 0));

        for (const account of readOnlyAccounts) {
            const parentCode = account.code;
            if (!parentCode) continue;
            let childrenSum = 0;

            // Find only direct children (accounts whose code is exactly one level deeper)
            for (const otherAccount of openAccounts) {
                if (
                    otherAccount.code?.startsWith(parentCode) &&
                    otherAccount.code.length === parentCode.length + 1 &&
                    balances[otherAccount.id] !== undefined
                ) {
                    childrenSum += balances[otherAccount.id];
                }
            }

            // Include the read-only account's own opening balance
            balances[account.id] = childrenSum + account.openingBalance;
        }

        return ctx.json({ data: balances });
    })
    .post(
        '/',
        clerkMiddleware(),
        zValidator('json', createAccountPayload),
        async (ctx) => {
            const auth = getAuth(ctx);
            const values = ctx.req.valid('json');

            if (!auth?.userId) {
                return ctx.json({ error: 'Unauthorized.' }, 401);
            }

            const [data] = await db
                .insert(accounts)
                .values({
                    id: createId(),
                    userId: auth.userId,
                    ...values,
                })
                .returning();

            return ctx.json({ data });
        },
    )
    .post(
        '/bulk-create',
        clerkMiddleware(),
        zValidator(
            'json',
            z.array(insertAccountSchema.omit({ id: true, userId: true })),
        ),
        zValidator(
            'query',
            z.object({
                // `skip` leaves out accounts whose code the user already has.
                // Without it every row becomes an account, as in a CSV import.
                onCodeConflict: z.enum(['skip']).optional(),
            }),
        ),
        async (ctx) => {
            const auth = getAuth(ctx);
            const values = ctx.req.valid('json');
            const { onCodeConflict } = ctx.req.valid('query');

            if (!auth?.userId) {
                return ctx.json({ error: 'Unauthorized.' }, 401);
            }

            if (onCodeConflict === 'skip') {
                const created = await createAccountsWithNewCodes(
                    auth.userId,
                    values,
                );
                if (created.length === 0) {
                    return ctx.json(
                        {
                            error: 'You already have accounts with these codes.',
                        },
                        409,
                    );
                }
                return ctx.json({ data: created });
            }

            const data = await db
                .insert(accounts)
                .values(
                    values.map((value) => ({
                        id: createId(),
                        userId: auth.userId,
                        ...value,
                    })),
                )
                .returning();

            return ctx.json({ data });
        },
    )
    .post(
        '/bulk-delete',
        clerkMiddleware(),
        zValidator(
            'json',
            z.object({
                ids: z.array(z.string()),
            }),
        ),
        async (ctx) => {
            const auth = getAuth(ctx);
            const values = ctx.req.valid('json');

            if (!auth?.userId) {
                return ctx.json({ error: 'Unauthorized.' }, 401);
            }

            const data = await db
                .delete(accounts)
                .where(
                    and(
                        eq(accounts.userId, auth.userId),
                        inArray(accounts.id, values.ids),
                    ),
                )
                .returning({
                    id: accounts.id,
                });

            return ctx.json({ data });
        },
    )
    .patch(
        '/:id',
        clerkMiddleware(),
        zValidator(
            'param',
            z.object({
                id: z.string().optional(),
            }),
        ),
        zValidator('json', updateAccountPayload),
        async (ctx) => {
            const auth = getAuth(ctx);
            const { id } = ctx.req.valid('param');
            const values = ctx.req.valid('json');

            if (!id) {
                return ctx.json({ error: 'Missing id.' }, 400);
            }

            if (!auth?.userId) {
                return ctx.json({ error: 'Unauthorized.' }, 401);
            }

            if (Object.keys(values).length === 0) {
                return ctx.json({ error: 'No account changes supplied.' }, 400);
            }

            const [data] = await db
                .update(accounts)
                .set(values)
                .where(
                    and(eq(accounts.userId, auth.userId), eq(accounts.id, id)),
                )
                .returning();

            if (!data) {
                return ctx.json({ error: 'Not found.' }, 404);
            }

            return ctx.json({ data });
        },
    )
    .delete(
        '/:id',
        clerkMiddleware(),
        zValidator(
            'param',
            z.object({
                id: z.string().optional(),
            }),
        ),
        async (ctx) => {
            const auth = getAuth(ctx);
            const { id } = ctx.req.valid('param');

            if (!id) {
                return ctx.json({ error: 'Missing id.' }, 400);
            }

            if (!auth?.userId) {
                return ctx.json({ error: 'Unauthorized.' }, 401);
            }

            const [data] = await db
                .delete(accounts)
                .where(
                    and(eq(accounts.userId, auth.userId), eq(accounts.id, id)),
                )
                .returning({
                    id: accounts.id,
                });

            if (!data) {
                return ctx.json({ error: 'Not found.' }, 404);
            }

            return ctx.json({ data });
        },
    );

export default app;
