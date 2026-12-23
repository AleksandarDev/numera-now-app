import { UTCDate } from '@date-fns/utc';
import { zValidator } from '@hono/zod-validator';
import { createId } from '@paralleldrive/cuid2';
import {
    aliasedTable,
    and,
    asc,
    desc,
    eq,
    gte,
    ilike,
    inArray,
    isNotNull,
    isNull,
    lte,
    or,
    sql,
} from 'drizzle-orm';
import { type Context, Hono } from 'hono';
import { type ZodIssue, z } from 'zod';
import { db } from '@/db/drizzle';
import {
    accountingPeriods,
    accounts,
    createTransactionSchema,
    customers,
    settings,
    tags,
    transactionMutationFieldsSchema,
    transactionStatusHistory,
    transactions,
    transactionTags,
} from '@/db/schema';
import { validateDateNotInClosedPeriod } from '@/lib/accounting-periods';
import { writeAuditEvent } from '@/lib/audit';
import { getAuditRequestId } from '@/lib/audit-hono';
import {
    BULK_EDIT_LIMIT,
    BULK_STATUS_TARGETS,
    type BulkTransactionChange,
} from '@/lib/bulk-transaction-edit';
import {
    clerkMiddleware,
    getAuth,
    getMcpFinanceActor,
} from '@/lib/finance-route-auth';
import {
    applyBulkEdit,
    previewBulkEdit,
} from '@/lib/services/bulk-transaction-edit';
import {
    getTransactionDateRange,
    listTransactions,
} from '@/lib/services/finance-entities';
import {
    exportTransactionList,
    getTransactionPage,
} from '@/lib/services/transaction-list';
import {
    describeBlockedStatusChange,
    getReconcileBlockers,
    getStatusChangeError,
} from '@/lib/status-transition';
import { ATTENTION_FILTERS, countAttention } from '@/lib/transaction-attention';
import {
    createTransactionRestorePatch,
    createTransactionSoftDeletePatch,
    expandTransactionLifecycleTargetIds,
    TRANSACTION_SPLIT_LIFECYCLE_POLICY,
} from '@/lib/transaction-lifecycle';
import {
    MAX_TRANSACTION_PAGE_SIZE,
    TRANSACTION_SORTS,
} from '@/lib/transaction-list';
import { TRANSACTION_STATUSES } from '@/lib/transaction-status';
import { AMOUNT_TOLERANCE } from '@/lib/utils';

const isProduction = process.env.NODE_ENV === 'production';
const logDebug = (...args: unknown[]) => {
    if (!isProduction) {
        console.log(...args);
    }
};

const logValidationIssues = (issues: ZodIssue[]) => {
    if (isProduction) {
        console.error('[PATCH /transactions/:id] Validation failed.', {
            issueCount: issues.length,
        });
        return;
    }

    console.error(
        '[PATCH /transactions/:id] Validation failed:',
        JSON.stringify(issues, null, 2),
    );
};

const transactionLifecycleSchema = z.object({
    reason: z.string().max(500).optional(),
});

const transactionPurgeSchema = transactionLifecycleSchema.extend({
    confirm: z.literal(true),
});

const transactionEditSchema = transactionMutationFieldsSchema.partial().extend({
    status: z.enum(['draft', 'pending', 'completed', 'reconciled']).optional(),
    tagIds: z.array(z.string()).optional(),
});

/** The Transactions list's filters, shared by a page of it and its export. */
const transactionListQuerySchema = z.object({
    from: z.iso.date().optional(),
    to: z.iso.date().optional(),
    accountId: z.string().optional(),
    payeeCustomerId: z.string().optional(),
    search: z.string().max(200).optional(),
    status: z.enum(TRANSACTION_STATUSES).optional(),
    attention: z.enum(ATTENTION_FILTERS).optional(),
});

const bulkIdSchema = z.string().min(1);
const bulkUpdateSchema = z.object({
    ids: z.array(bulkIdSchema).min(1).max(BULK_EDIT_LIMIT),
    change: z.discriminatedUnion('type', [
        z.object({
            type: z.literal('status'),
            status: z.enum(BULK_STATUS_TARGETS),
        }),
        z
            .object({
                type: z.literal('tags'),
                add: z.array(bulkIdSchema).max(50),
                remove: z.array(bulkIdSchema).max(50),
            })
            .refine(
                ({ add, remove }) => add.length + remove.length > 0,
                'Choose at least one tag.',
            )
            .refine(
                ({ add, remove }) => !add.some((id) => remove.includes(id)),
                'A tag can’t be both added and removed.',
            ),
        z
            .object({
                type: z.literal('accounts'),
                creditAccountId: bulkIdSchema.optional(),
                debitAccountId: bulkIdSchema.optional(),
            })
            .refine(
                ({ creditAccountId, debitAccountId }) =>
                    Boolean(creditAccountId || debitAccountId),
                'Choose a debit or credit account.',
            )
            .refine(
                ({ creditAccountId, debitAccountId }) =>
                    creditAccountId !== debitAccountId,
                'Debit and credit can’t be the same account.',
            ),
    ]),
});

const accountReferences = (values: {
    accountId?: string | null;
    creditAccountId?: string | null;
    debitAccountId?: string | null;
}) =>
    [values.accountId, values.creditAccountId, values.debitAccountId].filter(
        (id): id is string => Boolean(id),
    );

const getReferenceError = async (
    userId: string,
    references: {
        payeeCustomerId?: string | null;
        tagIds?: string[];
    }[],
): Promise<string | null> => {
    const customerIds = [
        ...new Set(
            references
                .map(({ payeeCustomerId }) => payeeCustomerId)
                .filter((id): id is string => Boolean(id)),
        ),
    ];
    const tagIds = [...new Set(references.flatMap((row) => row.tagIds ?? []))];
    if (customerIds.length > 0) {
        const found = await db
            .select({ id: customers.id })
            .from(customers)
            .where(
                and(
                    eq(customers.userId, userId),
                    eq(customers.isDeleted, false),
                    inArray(customers.id, customerIds),
                ),
            );
        if (found.length !== customerIds.length) {
            return 'One or more customers were not found in your Numera account.';
        }
    }

    if (tagIds.length > 0) {
        const found = await db
            .select({ id: tags.id })
            .from(tags)
            .where(and(eq(tags.userId, userId), inArray(tags.id, tagIds)));
        if (found.length !== tagIds.length) {
            return 'One or more tags were not found in your Numera account.';
        }
    }
    return null;
};

const loadWriteAccounts = async (userId: string, ids: string[]) => {
    const uniqueIds = [...new Set(ids)];
    const found =
        uniqueIds.length === 0
            ? []
            : await db
                  .select({
                      id: accounts.id,
                      name: accounts.name,
                      accountType: accounts.accountType,
                      isReadOnly: accounts.isReadOnly,
                  })
                  .from(accounts)
                  .where(
                      and(
                          inArray(accounts.id, uniqueIds),
                          eq(accounts.userId, userId),
                      ),
                  );
    if (found.length !== uniqueIds.length) {
        return {
            error: 'One or more accounts were not found in your Numera account.',
        };
    }
    const readOnly = found.filter((account) => account.isReadOnly);
    if (readOnly.length > 0) {
        return {
            error: `Cannot use read-only account(s) in transactions: ${readOnly.map((account) => account.name).join(', ')}`,
        };
    }
    return { accounts: new Map(found.map((account) => [account.id, account])) };
};

/** The tags and accounts of a bulk change must be the user's, and usable. */
const getBulkChangeError = async (
    userId: string,
    change: BulkTransactionChange,
): Promise<string | null> => {
    if (change.type === 'tags') {
        return getReferenceError(userId, [
            { tagIds: [...change.add, ...change.remove] },
        ]);
    }
    if (change.type === 'accounts') {
        const checked = await loadWriteAccounts(
            userId,
            accountReferences(change),
        );
        if (checked.error !== undefined) return checked.error;
        const credit = checked.accounts.get(change.creditAccountId ?? '');
        if (credit?.accountType === 'debit') {
            return `Account ${credit.name} is debit-only and cannot be used as a credit account.`;
        }
        const debit = checked.accounts.get(change.debitAccountId ?? '');
        if (debit?.accountType === 'credit') {
            return `Account ${debit.name} is credit-only and cannot be used as a debit account.`;
        }
    }
    return null;
};

const validateImportDates = async (
    userId: string,
    dates: Date[],
): Promise<string | null> => {
    const sorted = dates.toSorted((a, b) => a.getTime() - b.getTime());
    if (sorted.length === 0) return null;
    const closed = await db
        .select({
            startDate: accountingPeriods.startDate,
            endDate: accountingPeriods.endDate,
        })
        .from(accountingPeriods)
        .where(
            and(
                eq(accountingPeriods.userId, userId),
                eq(accountingPeriods.status, 'closed'),
                lte(accountingPeriods.startDate, sorted[sorted.length - 1]),
                gte(accountingPeriods.endDate, sorted[0]),
            ),
        );
    const blocked = closed.find(({ startDate, endDate }) =>
        dates.some((date) => date >= startDate && date <= endDate),
    );
    if (!blocked) return null;
    const start = blocked.startDate.toISOString().slice(0, 10);
    const end = blocked.endDate.toISOString().slice(0, 10);
    return `An import date falls within a closed accounting period (${start} to ${end}).`;
};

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
    const parsed = transactionLifecycleSchema.safeParse(
        await readJsonPayload(ctx),
    );
    return parsed.success ? (parsed.data.reason ?? null) : null;
};

const readPurgePayload = async (ctx: Context) =>
    transactionPurgeSchema.safeParse(await readJsonPayload(ctx));

const transactionDeletedFilter = (deleted?: 'include' | 'only') => {
    if (deleted === 'include') {
        return undefined;
    }

    if (deleted === 'only') {
        return isNotNull(transactions.deletedAt);
    }

    return isNull(transactions.deletedAt);
};

const transactionAccessFilter = (
    userId: string,
    creditAccounts: ReturnType<typeof aliasedTable<typeof accounts>>,
    debitAccounts: ReturnType<typeof aliasedTable<typeof accounts>>,
) =>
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
        eq(transactions.deletedBy, userId),
    );

const getAuthorizedTransactionLifecycleRows = async ({
    ids,
    userId,
    deleted,
}: {
    ids: string[];
    userId: string;
    deleted?: 'include' | 'only';
}) => {
    if (ids.length === 0) {
        return [];
    }

    const uniqueIds = [...new Set(ids)];
    const creditAccounts = aliasedTable(accounts, 'creditAccounts');
    const debitAccounts = aliasedTable(accounts, 'debitAccounts');
    const selectedRows = await db
        .select({ transaction: transactions })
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
                inArray(transactions.id, uniqueIds),
                transactionAccessFilter(userId, creditAccounts, debitAccounts),
                transactionDeletedFilter(deleted),
            ),
        );

    const splitGroupIds = [
        ...new Set(
            selectedRows
                .map(({ transaction }) => transaction.splitGroupId)
                .filter(Boolean) as string[],
        ),
    ];

    if (splitGroupIds.length === 0) {
        return selectedRows.map(({ transaction }) => transaction);
    }

    const expandedRows = await db
        .select({ transaction: transactions })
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
                or(
                    inArray(transactions.id, uniqueIds),
                    inArray(transactions.splitGroupId, splitGroupIds),
                ),
                transactionAccessFilter(userId, creditAccounts, debitAccounts),
                transactionDeletedFilter(deleted),
            ),
        );

    const targetIds = new Set(
        expandTransactionLifecycleTargetIds(
            uniqueIds,
            expandedRows.map(({ transaction }) => transaction),
        ),
    );

    return expandedRows
        .map(({ transaction }) => transaction)
        .filter((transaction) => targetIds.has(transaction.id));
};

const writeTransactionLifecycleAuditEvents = async ({
    action,
    userId,
    beforeRows,
    afterRows,
    reason,
    source,
}: {
    action: 'delete' | 'restore' | 'purge';
    userId: string;
    beforeRows: (typeof transactions.$inferSelect)[];
    afterRows?: (typeof transactions.$inferSelect)[];
    reason?: string | null;
    source: string;
}) => {
    const afterById = new Map(afterRows?.map((row) => [row.id, row]) ?? []);

    for (const before of beforeRows) {
        await writeAuditEvent(db, {
            userId,
            actorUserId: userId,
            actorType: 'user',
            action,
            resourceType: 'transaction',
            resourceId: before.id,
            resourceLabel: before.payee,
            before,
            after: afterById.get(before.id) ?? null,
            sourceMetadata: {
                source,
                reason: reason ?? null,
                splitPolicy: TRANSACTION_SPLIT_LIFECYCLE_POLICY,
            },
        });
    }
};

const statusChangeValues = (
    transactionId: string,
    fromStatus: string | null,
    toStatus: string,
    changedBy: string,
    notes?: string,
) => ({
    id: createId(),
    transactionId,
    fromStatus,
    toStatus,
    changedBy,
    notes,
});

const reverseTransactionStatus = async ({
    id,
    date,
    fromStatus,
    toStatus,
    userId,
    notes,
}: {
    id: string;
    date: Date;
    fromStatus: string;
    toStatus: string;
    userId: string;
    notes: string;
}) => {
    const updated = db.$with('reversed_transaction').as(
        db
            .update(transactions)
            .set({
                status: toStatus,
                statusChangedAt: new UTCDate(),
                statusChangedBy: userId,
            })
            .where(
                and(
                    eq(transactions.id, id),
                    eq(transactions.date, date),
                    eq(transactions.status, fromStatus),
                    isNull(transactions.deletedAt),
                ),
            )
            .returning(),
    );
    const historyId = createId();
    const history = db.$with('reversed_transaction_history').as(
        db
            .insert(transactionStatusHistory)
            .select(sql`
            select ${historyId}::text, ${updated.id}, ${fromStatus}::text, ${updated.status},
                now(), ${userId}::text, ${notes}::text
            from ${updated}
        `)
            .returning({ id: transactionStatusHistory.id }),
    );
    const [saved] = await db.with(updated, history).select().from(updated);
    return saved;
};

const prepareAccountsToOpen = async (
    accountIds: string[],
    userId: string,
    split?: { parentId: string; groupId: string },
) => {
    // Filter out empty/null values and dedupe
    const uniqueAccountIds = [...new Set(accountIds.filter(Boolean))];
    if (uniqueAccountIds.length === 0) return;

    // Get all accounts with their codes in a single query
    const accountsWithCodes = await db
        .select({
            id: accounts.id,
            code: accounts.code,
            isOpen: accounts.isOpen,
        })
        .from(accounts)
        .where(
            and(
                inArray(accounts.id, uniqueAccountIds),
                eq(accounts.userId, userId),
            ),
        );

    if (accountsWithCodes.length === 0) return;

    // Collect all code prefixes we need to check
    const allCodePrefixes = new Set<string>();
    const accountsWithoutCodes: string[] = [];

    for (const account of accountsWithCodes) {
        if (account.code) {
            // Add all prefixes of this code (1, 12, 123, 1234, etc.)
            for (let i = 1; i <= account.code.length; i++) {
                allCodePrefixes.add(account.code.substring(0, i));
            }
        } else if (!account.isOpen) {
            // Track accounts without codes that are closed
            accountsWithoutCodes.push(account.id);
        }
    }

    const accountIdsToOpen: string[] = [...accountsWithoutCodes];

    // Find all parent accounts by code prefixes in a single query
    if (allCodePrefixes.size > 0) {
        const parentAccounts = await db
            .select({ id: accounts.id })
            .from(accounts)
            .where(
                and(
                    inArray(accounts.code, [...allCodePrefixes]),
                    eq(accounts.userId, userId),
                    eq(accounts.isOpen, false), // Only get closed accounts
                ),
            );

        accountIdsToOpen.push(...parentAccounts.map((acc) => acc.id));
    }

    const uniqueIdsToOpen = [...new Set(accountIdsToOpen)];
    if (uniqueIdsToOpen.length === 0) return undefined;
    return {
        query: db
            .update(accounts)
            .set({ isOpen: true })
            .where(
                and(
                    inArray(accounts.id, uniqueIdsToOpen),
                    eq(accounts.userId, userId),
                    split
                        ? sql`exists (
                    select 1 from ${transactions}
                    where ${transactions.id} = ${split.parentId}
                        and ${transactions.splitGroupId} = ${split.groupId}
                )`
                        : undefined,
                ),
            ),
    };
};

const app = new Hono()
    .get(
        '/',
        zValidator(
            'query',
            z.object({
                from: z.string().optional(),
                to: z.string().optional(),
                accountId: z.string().optional(),
                payeeCustomerId: z.string().optional(),
                deleted: z.enum(['include', 'only']).optional(),
            }),
        ),
        clerkMiddleware(),
        async (ctx) => {
            const auth = getAuth(ctx);
            const { from, to, accountId, payeeCustomerId, deleted } =
                ctx.req.valid('query');

            if (!auth?.userId) {
                return ctx.json({ error: 'Unauthorized.' }, 401);
            }

            const dataWithDocs = await listTransactions({
                userId: auth.userId,
                from,
                to,
                accountId,
                payeeCustomerId,
                deleted,
            });

            return ctx.json({ data: dataWithDocs });
        },
    )
    .get(
        '/page',
        zValidator(
            'query',
            transactionListQuerySchema.extend({
                page: z.coerce.number().int().min(1).default(1),
                pageSize: z.coerce
                    .number()
                    .int()
                    .min(1)
                    .max(MAX_TRANSACTION_PAGE_SIZE),
                sort: z.enum(TRANSACTION_SORTS).optional(),
                order: z.enum(['asc', 'desc']).default('asc'),
            }),
        ),
        clerkMiddleware(),
        async (ctx) => {
            const auth = getAuth(ctx);
            const { sort, order, ...query } = ctx.req.valid('query');

            if (!auth?.userId) {
                return ctx.json({ error: 'Unauthorized.' }, 401);
            }

            const data = await getTransactionPage({
                ...query,
                userId: auth.userId,
                sort: sort ? { by: sort, desc: order === 'desc' } : null,
            });

            return ctx.json({ data });
        },
    )
    .get(
        '/export',
        zValidator(
            'query',
            transactionListQuerySchema.extend({
                format: z.enum(['csv', 'md']),
            }),
        ),
        clerkMiddleware(),
        async (ctx) => {
            const auth = getAuth(ctx);

            if (!auth?.userId) {
                return ctx.json({ error: 'Unauthorized.' }, 401);
            }

            const data = await exportTransactionList({
                ...ctx.req.valid('query'),
                userId: auth.userId,
            });

            return ctx.json({ data });
        },
    )
    .get('/date-range', clerkMiddleware(), async (ctx) => {
        const auth = getAuth(ctx);

        if (!auth?.userId) {
            return ctx.json({ error: 'Unauthorized.' }, 401);
        }

        const data = await getTransactionDateRange({ userId: auth.userId });

        return ctx.json({ data });
    })
    .get(
        '/attention',
        zValidator(
            'query',
            z.object({
                from: z.string().optional(),
                to: z.string().optional(),
                accountId: z.string().optional(),
                payeeCustomerId: z.string().optional(),
            }),
        ),
        clerkMiddleware(),
        async (ctx) => {
            const auth = getAuth(ctx);
            const query = ctx.req.valid('query');

            if (!auth?.userId) {
                return ctx.json({ error: 'Unauthorized.' }, 401);
            }

            // The same rows and rules as the Transactions list, whose
            // "Needs attention" filters these counts link to. Document
            // checks use the server's own required-document counts.
            const rows = await listTransactions({
                ...query,
                userId: auth.userId,
            });

            return ctx.json({ data: countAttention(rows) });
        },
    )
    .get(
        '/suggested-accounts',
        zValidator(
            'query',
            z.object({
                customerId: z.string().min(1),
            }),
        ),
        clerkMiddleware(),
        async (ctx) => {
            const auth = getAuth(ctx);
            const { customerId } = ctx.req.valid('query');

            if (!auth?.userId) {
                return ctx.json({ error: 'Unauthorized.' }, 401);
            }

            const [customer] = await db
                .select({ id: customers.id })
                .from(customers)
                .where(
                    and(
                        eq(customers.id, customerId),
                        eq(customers.userId, auth.userId),
                        eq(customers.isDeleted, false),
                    ),
                );

            if (!customer) {
                return ctx.json({ error: 'Not found.' }, 404);
            }

            const suggestionLimit = 5;

            const creditUsage = await db
                .select({
                    accountId: transactions.creditAccountId,
                    usageCount: sql<number>`count(*)`.as('usageCount'),
                    lastUsed: sql<Date>`max(${transactions.date})`.as(
                        'lastUsed',
                    ),
                })
                .from(transactions)
                .leftJoin(
                    customers,
                    eq(transactions.payeeCustomerId, customers.id),
                )
                .leftJoin(
                    accounts,
                    eq(transactions.creditAccountId, accounts.id),
                )
                .where(
                    and(
                        eq(transactions.payeeCustomerId, customerId),
                        eq(customers.userId, auth.userId),
                        eq(accounts.userId, auth.userId),
                        isNotNull(transactions.creditAccountId),
                        isNull(transactions.deletedAt),
                    ),
                )
                .groupBy(transactions.creditAccountId)
                .orderBy(
                    desc(sql`count(*)`),
                    desc(sql`max(${transactions.date})`),
                )
                .limit(suggestionLimit);

            const debitUsage = await db
                .select({
                    accountId: transactions.debitAccountId,
                    usageCount: sql<number>`count(*)`.as('usageCount'),
                    lastUsed: sql<Date>`max(${transactions.date})`.as(
                        'lastUsed',
                    ),
                })
                .from(transactions)
                .leftJoin(
                    customers,
                    eq(transactions.payeeCustomerId, customers.id),
                )
                .leftJoin(
                    accounts,
                    eq(transactions.debitAccountId, accounts.id),
                )
                .where(
                    and(
                        eq(transactions.payeeCustomerId, customerId),
                        eq(customers.userId, auth.userId),
                        eq(accounts.userId, auth.userId),
                        isNotNull(transactions.debitAccountId),
                        isNull(transactions.deletedAt),
                    ),
                )
                .groupBy(transactions.debitAccountId)
                .orderBy(
                    desc(sql`count(*)`),
                    desc(sql`max(${transactions.date})`),
                )
                .limit(suggestionLimit);

            const singleAccountUsage = await db
                .select({
                    accountId: transactions.accountId,
                    usageCount: sql<number>`count(*)`.as('usageCount'),
                    lastUsed: sql<Date>`max(${transactions.date})`.as(
                        'lastUsed',
                    ),
                })
                .from(transactions)
                .leftJoin(
                    customers,
                    eq(transactions.payeeCustomerId, customers.id),
                )
                .leftJoin(accounts, eq(transactions.accountId, accounts.id))
                .where(
                    and(
                        eq(transactions.payeeCustomerId, customerId),
                        eq(customers.userId, auth.userId),
                        eq(accounts.userId, auth.userId),
                        isNotNull(transactions.accountId),
                        isNull(transactions.deletedAt),
                    ),
                )
                .groupBy(transactions.accountId)
                .orderBy(
                    desc(sql`count(*)`),
                    desc(sql`max(${transactions.date})`),
                )
                .limit(suggestionLimit);

            const mergeUsage = (
                primary: {
                    accountId: string | null;
                    usageCount: number;
                    lastUsed: Date | null;
                }[],
                fallback: {
                    accountId: string | null;
                    usageCount: number;
                    lastUsed: Date | null;
                }[],
            ) => {
                const merged = new Map<
                    string,
                    {
                        accountId: string;
                        usageCount: number;
                        lastUsed: Date | null;
                    }
                >();

                const addUsage = (usageList: typeof primary) => {
                    for (const usage of usageList) {
                        if (!usage.accountId) continue;
                        const existing = merged.get(usage.accountId);
                        if (!existing) {
                            merged.set(usage.accountId, {
                                accountId: usage.accountId,
                                usageCount: usage.usageCount,
                                lastUsed: usage.lastUsed,
                            });
                            continue;
                        }
                        existing.usageCount += usage.usageCount;
                        if (
                            usage.lastUsed &&
                            (!existing.lastUsed ||
                                usage.lastUsed > existing.lastUsed)
                        ) {
                            existing.lastUsed = usage.lastUsed;
                        }
                    }
                };

                addUsage(primary);
                addUsage(fallback);

                return [...merged.values()]
                    .sort((a, b) => {
                        if (a.usageCount !== b.usageCount) {
                            return b.usageCount - a.usageCount;
                        }
                        const aTime = a.lastUsed?.getTime() ?? 0;
                        const bTime = b.lastUsed?.getTime() ?? 0;
                        return bTime - aTime;
                    })
                    .slice(0, suggestionLimit);
            };

            const creditSuggestions = mergeUsage(
                creditUsage,
                singleAccountUsage,
            );
            const debitSuggestions = mergeUsage(debitUsage, singleAccountUsage);

            return ctx.json({
                data: {
                    credit: creditSuggestions,
                    debit: debitSuggestions,
                },
            });
        },
    )
    .get(
        '/suggested-customers',
        zValidator(
            'query',
            z.object({
                query: z.string().optional(),
                notes: z.string().optional(),
            }),
        ),
        clerkMiddleware(),
        async (ctx) => {
            const auth = getAuth(ctx);
            const { query, notes } = ctx.req.valid('query');

            if (!auth?.userId) {
                return ctx.json({ error: 'Unauthorized.' }, 401);
            }

            const suggestionLimit = 5;
            const normalizedQuery = query?.trim().toLowerCase() ?? '';
            const normalizedNotes = notes?.trim().toLowerCase() ?? '';

            if (!normalizedQuery && !normalizedNotes) {
                return ctx.json({ data: [] });
            }

            // Track unique customer IDs and their scores
            const customerScores = new Map<
                string,
                { score: number; source: string }
            >();

            // 1. Search by customer name matching query (payee text)
            if (normalizedQuery) {
                const escapedQuery = normalizedQuery.replace(/[%_]/g, '\\$&');
                const nameMatches = await db
                    .select({ customerId: customers.id })
                    .from(customers)
                    .where(
                        and(
                            eq(customers.userId, auth.userId),
                            eq(customers.isDeleted, false),
                            or(
                                ilike(customers.name, `%${escapedQuery}%`),
                                ilike(
                                    customers.friendlyName,
                                    `%${escapedQuery}%`,
                                ),
                            ),
                        ),
                    )
                    .orderBy(
                        sql<number>`position(${normalizedQuery} in lower(coalesce(${customers.friendlyName}, ${customers.name})))`,
                        sql<number>`length(coalesce(${customers.friendlyName}, ${customers.name}))`,
                        asc(customers.name),
                    )
                    .limit(suggestionLimit);

                // Name matches get highest priority (score 100-95)
                nameMatches.forEach((match, index) => {
                    customerScores.set(match.customerId, {
                        score: 100 - index,
                        source: 'name',
                    });
                });
            }

            // 2. Search customer names by keywords found in notes
            // Extract words from notes (3+ characters) and search for customer names containing them
            if (normalizedNotes) {
                // Extract meaningful words from notes (at least 3 chars, alphanumeric)
                const words = normalizedNotes
                    .split(/[\s,.\-_/()]+/)
                    .filter((word) => word.length >= 3)
                    .filter((word) => /^[a-z0-9]+$/i.test(word))
                    // Filter out common noise words
                    .filter(
                        (word) =>
                            ![
                                'pos',
                                'atm',
                                'the',
                                'and',
                                'for',
                                'com',
                                'www',
                                'http',
                                'https',
                            ].includes(word),
                    );

                // Search for customers whose names contain any of these words
                for (const word of words.slice(0, 5)) {
                    // Limit to first 5 meaningful words
                    const escapedWord = word.replace(/[%_]/g, '\\$&');
                    const wordMatches = await db
                        .select({
                            customerId: customers.id,
                            name: customers.name,
                        })
                        .from(customers)
                        .where(
                            and(
                                eq(customers.userId, auth.userId),
                                eq(customers.isDeleted, false),
                                or(
                                    ilike(customers.name, `%${escapedWord}%`),
                                    ilike(
                                        customers.friendlyName,
                                        `%${escapedWord}%`,
                                    ),
                                ),
                            ),
                        )
                        .limit(suggestionLimit);

                    wordMatches.forEach((match) => {
                        const existing = customerScores.get(match.customerId);
                        if (existing) {
                            // Boost score if already matched
                            existing.score += 15;
                        } else {
                            // Notes word matches get score 80
                            customerScores.set(match.customerId, {
                                score: 80,
                                source: 'notes-name',
                            });
                        }
                    });
                }
            }

            // 3. Search for customers from transactions with matching notes or payee text
            const searchText = normalizedNotes || normalizedQuery;
            if (searchText) {
                const escapedSearch = searchText.replace(/[%_]/g, '\\$&');

                // Find transactions with similar notes or payee, and get their customers
                const notesMatches = await db
                    .select({
                        customerId: transactions.payeeCustomerId,
                        usageCount: sql<number>`count(*)`.as('usageCount'),
                    })
                    .from(transactions)
                    .leftJoin(
                        customers,
                        eq(transactions.payeeCustomerId, customers.id),
                    )
                    .where(
                        and(
                            eq(customers.userId, auth.userId),
                            eq(customers.isDeleted, false),
                            isNotNull(transactions.payeeCustomerId),
                            isNull(transactions.deletedAt),
                            or(
                                ilike(transactions.notes, `%${escapedSearch}%`),
                                ilike(transactions.payee, `%${escapedSearch}%`),
                            ),
                        ),
                    )
                    .groupBy(transactions.payeeCustomerId)
                    .orderBy(desc(sql`count(*)`))
                    .limit(suggestionLimit);

                // Notes/payee matches get lower priority but boost if already matched by name
                notesMatches.forEach((match, index) => {
                    if (match.customerId) {
                        const existing = customerScores.get(match.customerId);
                        if (existing) {
                            // Boost score if also matched by notes/payee
                            existing.score += 10;
                        } else {
                            // Notes-only matches get score 50-45
                            customerScores.set(match.customerId, {
                                score: 50 - index,
                                source: 'notes',
                            });
                        }
                    }
                });
            }

            // Sort by score and return top results
            const sortedCustomers = Array.from(customerScores.entries())
                .sort((a, b) => b[1].score - a[1].score)
                .slice(0, suggestionLimit)
                .map(([customerId]) => ({ customerId }));

            return ctx.json({ data: sortedCustomers });
        },
    )
    .get(
        '/suggested-tags',
        zValidator(
            'query',
            z.object({
                customerId: z.string().min(1),
            }),
        ),
        clerkMiddleware(),
        async (ctx) => {
            const auth = getAuth(ctx);
            const { customerId } = ctx.req.valid('query');

            if (!auth?.userId) {
                return ctx.json({ error: 'Unauthorized.' }, 401);
            }

            const [customer] = await db
                .select({ id: customers.id })
                .from(customers)
                .where(
                    and(
                        eq(customers.id, customerId),
                        eq(customers.userId, auth.userId),
                        eq(customers.isDeleted, false),
                    ),
                );

            if (!customer) {
                return ctx.json({ error: 'Not found.' }, 404);
            }

            const suggestionLimit = 5;

            // Get tags used with this customer, ordered by usage
            const tagUsage = await db
                .select({
                    tagId: transactionTags.tagId,
                    usageCount: sql<number>`count(*)`.as('usageCount'),
                    lastUsed: sql<Date>`max(${transactions.date})`.as(
                        'lastUsed',
                    ),
                })
                .from(transactionTags)
                .innerJoin(
                    transactions,
                    eq(transactionTags.transactionId, transactions.id),
                )
                .innerJoin(tags, eq(transactionTags.tagId, tags.id))
                .where(
                    and(
                        eq(transactions.payeeCustomerId, customerId),
                        eq(tags.userId, auth.userId),
                        isNull(transactions.deletedAt),
                    ),
                )
                .groupBy(transactionTags.tagId)
                .orderBy(
                    desc(sql`count(*)`),
                    desc(sql`max(${transactions.date})`),
                )
                .limit(suggestionLimit);

            return ctx.json({ data: tagUsage });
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
            const parsedDeleted = z
                .enum(['include', 'only'])
                .optional()
                .safeParse(ctx.req.query('deleted'));
            const deleted = parsedDeleted.success
                ? parsedDeleted.data
                : undefined;

            if (!id) {
                return ctx.json({ error: 'Missing id.' }, 400);
            }

            if (!auth?.userId) {
                return ctx.json({ error: 'Unauthorized.' }, 401);
            }

            const creditAccounts = aliasedTable(accounts, 'creditAccounts');
            const debitAccounts = aliasedTable(accounts, 'debitAccounts');
            const [data] = await db
                .select({
                    id: transactions.id,
                    date: transactions.date,
                    payee: transactions.payee,
                    payeeCustomerId: transactions.payeeCustomerId,
                    amount: transactions.amount,
                    notes: transactions.notes,
                    accountId: transactions.accountId,
                    creditAccountId: transactions.creditAccountId,
                    creditAccountType: creditAccounts.accountType,
                    debitAccountId: transactions.debitAccountId,
                    debitAccountType: debitAccounts.accountType,
                    status: transactions.status,
                    statusChangedAt: transactions.statusChangedAt,
                    statusChangedBy: transactions.statusChangedBy,
                    splitGroupId: transactions.splitGroupId,
                    splitType: transactions.splitType,
                    stripePaymentId: transactions.stripePaymentId,
                    stripePaymentUrl: transactions.stripePaymentUrl,
                    deletedAt: transactions.deletedAt,
                    deletedBy: transactions.deletedBy,
                    deleteReason: transactions.deleteReason,
                    restoredAt: transactions.restoredAt,
                    restoredBy: transactions.restoredBy,
                    restoreReason: transactions.restoreReason,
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
                        eq(transactions.id, id),
                        or(
                            eq(accounts.userId, auth.userId),
                            eq(creditAccounts.userId, auth.userId),
                            eq(debitAccounts.userId, auth.userId),
                            and(
                                isNull(transactions.accountId),
                                isNull(transactions.creditAccountId),
                                isNull(transactions.debitAccountId),
                                eq(transactions.statusChangedBy, auth.userId),
                            ),
                        ),
                        transactionDeletedFilter(deleted),
                    ),
                );

            if (!data) {
                return ctx.json({ error: 'Not found.' }, 404);
            }

            // Get tags for this transaction
            const transactionTagsData = await db
                .select({
                    tagId: tags.id,
                    tagName: tags.name,
                    tagColor: tags.color,
                })
                .from(transactionTags)
                .innerJoin(tags, eq(transactionTags.tagId, tags.id))
                .where(eq(transactionTags.transactionId, id));

            const tagsArray = transactionTagsData.map((t) => ({
                id: t.tagId,
                name: t.tagName,
                color: t.tagColor,
            }));

            return ctx.json({ data: { ...data, tags: tagsArray } });
        },
    )
    .post(
        '/',
        clerkMiddleware(),
        zValidator(
            'json',
            createTransactionSchema.and(
                z.object({ tagIds: z.array(z.string()).optional() }),
            ),
        ),
        async (ctx) => {
            const auth = getAuth(ctx);
            const values = ctx.req.valid('json');

            if (!auth?.userId) {
                return ctx.json({ error: 'Unauthorized.' }, 401);
            }

            // Check if the transaction date falls within a closed period
            const { validateDateNotInClosedPeriod } = await import(
                '@/lib/accounting-periods'
            );
            const periodError = await validateDateNotInClosedPeriod(
                values.date,
                auth.userId,
            );
            if (periodError) {
                return ctx.json({ error: periodError }, 400);
            }

            // Check if double-entry mode is enabled
            const [userSettings] = await db
                .select()
                .from(settings)
                .where(eq(settings.userId, auth.userId));

            const doubleEntryMode = userSettings?.doubleEntryMode ?? false;
            const autoDraftToPending =
                userSettings?.autoDraftToPending ?? false;

            // Validate double-entry mode requirements (skip for draft transactions)
            if (doubleEntryMode && values.status !== 'draft') {
                if (!values.creditAccountId || !values.debitAccountId) {
                    return ctx.json(
                        {
                            error: 'Double-entry mode is enabled. Both credit and debit accounts are required.',
                        },
                        400,
                    );
                }
                if (values.accountId) {
                    return ctx.json(
                        {
                            error: 'Double-entry mode is enabled. Use creditAccountId and debitAccountId instead of accountId.',
                        },
                        400,
                    );
                }
            }

            if (values.amount < 0 && !values.accountId) {
                return ctx.json(
                    {
                        error: 'When using debit and credit accounts, amount must be positive or zero.',
                    },
                    400,
                );
            }

            const referenceError = await getReferenceError(auth.userId, [
                values,
            ]);
            if (referenceError) return ctx.json({ error: referenceError }, 400);
            const checked = await loadWriteAccounts(
                auth.userId,
                accountReferences(values),
            );
            if (checked.error !== undefined)
                return ctx.json({ error: checked.error }, 400);
            const accountMap = checked.accounts;

            if (doubleEntryMode) {
                if (values.creditAccountId) {
                    const creditAccount = accountMap.get(
                        values.creditAccountId,
                    );
                    if (!creditAccount) {
                        return ctx.json(
                            {
                                error: 'Credit account not found for this user.',
                            },
                            400,
                        );
                    }
                    if (creditAccount.accountType === 'debit') {
                        return ctx.json(
                            {
                                error: `Account ${creditAccount.name} is debit-only and cannot be used as a credit account.`,
                            },
                            400,
                        );
                    }
                }

                if (values.debitAccountId) {
                    const debitAccount = accountMap.get(values.debitAccountId);
                    if (!debitAccount) {
                        return ctx.json(
                            { error: 'Debit account not found for this user.' },
                            400,
                        );
                    }
                    if (debitAccount.accountType === 'credit') {
                        return ctx.json(
                            {
                                error: `Account ${debitAccount.name} is credit-only and cannot be used as a debit account.`,
                            },
                            400,
                        );
                    }
                }
            }

            const openAccounts = await prepareAccountsToOpen(
                accountReferences(values),
                auth.userId,
            );

            const transactionId = createId();
            let status = values.status || 'draft';

            if (autoDraftToPending && status === 'draft') {
                const hasPayee = !!values.payee || !!values.payeeCustomerId;
                const hasRequiredAccounts =
                    !doubleEntryMode ||
                    (!!values.creditAccountId && !!values.debitAccountId);

                if (hasPayee && hasRequiredAccounts) {
                    status = 'pending';
                }
            }

            // Convert empty strings to null for foreign key fields
            const { tagIds, ...transactionValues } = values;
            const cleanedValues = {
                ...transactionValues,
                accountId: transactionValues.accountId || null,
                creditAccountId: transactionValues.creditAccountId || null,
                debitAccountId: transactionValues.debitAccountId || null,
                payeeCustomerId: transactionValues.payeeCustomerId || null,
            };

            const insertTransaction = db
                .insert(transactions)
                .values({
                    id: transactionId,
                    ...cleanedValues,
                    status,
                    statusChangedAt: new UTCDate(),
                    statusChangedBy: auth.userId,
                })
                .returning();
            const insertHistory = db
                .insert(transactionStatusHistory)
                .values(
                    statusChangeValues(
                        transactionId,
                        null,
                        status,
                        auth.userId,
                        'Transaction created',
                    ),
                );
            const selectedTags = [...new Set(tagIds)];
            const [[data]] = await db.batch([
                insertTransaction,
                insertHistory,
                ...(openAccounts ? [openAccounts.query] : []),
                ...(selectedTags.length > 0
                    ? [
                          db.insert(transactionTags).values(
                              selectedTags.map((tagId) => ({
                                  id: createId(),
                                  transactionId,
                                  tagId,
                              })),
                          ),
                      ]
                    : []),
            ]);

            return ctx.json({ data });
        },
    )
    .post(
        '/bulk-create',
        clerkMiddleware(),
        zValidator('json', z.array(createTransactionSchema).min(1)),
        async (ctx) => {
            const auth = getAuth(ctx);
            const values = ctx.req.valid('json');

            if (!auth?.userId) {
                return ctx.json({ error: 'Unauthorized.' }, 401);
            }

            const [userSettings] = await db
                .select()
                .from(settings)
                .where(eq(settings.userId, auth.userId));

            const doubleEntryMode = userSettings?.doubleEntryMode ?? false;

            if (values.some((value) => value.amount < 0 && !value.accountId)) {
                return ctx.json(
                    {
                        error: 'When using debit and credit accounts, amount must be positive or zero.',
                    },
                    400,
                );
            }

            if (doubleEntryMode) {
                for (const value of values) {
                    if (value.status !== 'draft') {
                        if (!value.creditAccountId || !value.debitAccountId) {
                            return ctx.json(
                                {
                                    error: 'Double-entry mode is enabled. Both credit and debit accounts are required for each transaction.',
                                },
                                400,
                            );
                        }
                        if (value.accountId) {
                            return ctx.json(
                                {
                                    error: 'Double-entry mode is enabled. Use creditAccountId and debitAccountId instead of accountId.',
                                },
                                400,
                            );
                        }
                    }
                }
            }

            const referenceError = await getReferenceError(auth.userId, values);
            if (referenceError) return ctx.json({ error: referenceError }, 400);
            const periodError = await validateImportDates(
                auth.userId,
                values.map((value) => value.date),
            );
            if (periodError) return ctx.json({ error: periodError }, 400);

            const allAccountIds = values.flatMap(accountReferences);
            const checked = await loadWriteAccounts(auth.userId, allAccountIds);
            if (checked.error !== undefined)
                return ctx.json({ error: checked.error }, 400);
            const accountMap = checked.accounts;

            if (doubleEntryMode) {
                for (const value of values) {
                    if (value.creditAccountId) {
                        const creditAccount = accountMap.get(
                            value.creditAccountId,
                        );
                        if (!creditAccount) {
                            return ctx.json(
                                {
                                    error: 'Credit account not found for this user.',
                                },
                                400,
                            );
                        }
                        if (creditAccount.accountType === 'debit') {
                            return ctx.json(
                                {
                                    error: `Account ${creditAccount.name} is debit-only and cannot be used as a credit account.`,
                                },
                                400,
                            );
                        }
                    }

                    if (value.debitAccountId) {
                        const debitAccount = accountMap.get(
                            value.debitAccountId,
                        );
                        if (!debitAccount) {
                            return ctx.json(
                                {
                                    error: 'Debit account not found for this user.',
                                },
                                400,
                            );
                        }
                        if (debitAccount.accountType === 'credit') {
                            return ctx.json(
                                {
                                    error: `Account ${debitAccount.name} is credit-only and cannot be used as a debit account.`,
                                },
                                400,
                            );
                        }
                    }
                }
            }

            const openAccounts = await prepareAccountsToOpen(
                allAccountIds,
                auth.userId,
            );

            const importedRows = values.map((value) => ({
                id: createId(),
                ...value,
                accountId: value.accountId || null,
                creditAccountId: value.creditAccountId || null,
                debitAccountId: value.debitAccountId || null,
                payeeCustomerId: value.payeeCustomerId || null,
                status: value.status ?? 'pending',
                statusChangedAt: new UTCDate(),
                statusChangedBy: auth.userId,
            }));
            const [data] = await db.batch([
                db.insert(transactions).values(importedRows).returning(),
                db
                    .insert(transactionStatusHistory)
                    .values(
                        importedRows.map((row) =>
                            statusChangeValues(
                                row.id,
                                null,
                                row.status,
                                auth.userId,
                                'Transaction imported',
                            ),
                        ),
                    ),
                ...(openAccounts ? [openAccounts.query] : []),
            ]);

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
                reason: z.string().max(500).optional(),
            }),
        ),
        async (ctx) => {
            const auth = getAuth(ctx);
            const values = ctx.req.valid('json');

            if (!auth?.userId) {
                return ctx.json({ error: 'Unauthorized.' }, 401);
            }

            const transactionsToDelete =
                await getAuthorizedTransactionLifecycleRows({
                    ids: values.ids,
                    userId: auth.userId,
                });

            // Check if any transaction date is in a closed period
            const { validateDateNotInClosedPeriod } = await import(
                '@/lib/accounting-periods'
            );
            for (const transaction of transactionsToDelete) {
                const periodError = await validateDateNotInClosedPeriod(
                    transaction.date,
                    auth.userId,
                );
                if (periodError) {
                    return ctx.json(
                        {
                            error: `Cannot delete transaction ${transaction.id}: ${periodError}`,
                        },
                        400,
                    );
                }
            }

            if (transactionsToDelete.length === 0) {
                return ctx.json({ data: [] });
            }

            const data = await db
                .update(transactions)
                .set(
                    createTransactionSoftDeletePatch({
                        userId: auth.userId,
                        reason: values.reason ?? null,
                        now: new UTCDate(),
                    }),
                )
                .where(
                    inArray(
                        transactions.id,
                        transactionsToDelete.map(
                            (transaction) => transaction.id,
                        ),
                    ),
                )
                .returning();

            await writeTransactionLifecycleAuditEvents({
                action: 'delete',
                userId: auth.userId,
                beforeRows: transactionsToDelete,
                afterRows: data,
                reason: values.reason ?? null,
                source: 'transactions_bulk_delete',
            });

            return ctx.json({ data });
        },
    )
    // One change to many transactions. The ones that can't take it are
    // skipped and counted by reason; the preview gives the same counts.
    .post(
        '/bulk-update/preview',
        clerkMiddleware(),
        zValidator('json', bulkUpdateSchema),
        async (ctx) => {
            const auth = getAuth(ctx);
            if (!auth?.userId) {
                return ctx.json({ error: 'Unauthorized.' }, 401);
            }

            const { ids, change } = ctx.req.valid('json');
            const error = await getBulkChangeError(auth.userId, change);
            if (error) return ctx.json({ error }, 400);

            const data = await previewBulkEdit({
                userId: auth.userId,
                ids,
                change,
            });
            return ctx.json({ data });
        },
    )
    .post(
        '/bulk-update',
        clerkMiddleware(),
        zValidator('json', bulkUpdateSchema),
        async (ctx) => {
            const auth = getAuth(ctx);
            if (!auth?.userId) {
                return ctx.json({ error: 'Unauthorized.' }, 401);
            }

            const { ids, change } = ctx.req.valid('json');
            const error = await getBulkChangeError(auth.userId, change);
            if (error) return ctx.json({ error }, 400);

            const data = await applyBulkEdit({
                userId: auth.userId,
                ids,
                change,
                requestId: getAuditRequestId(ctx),
            });
            if (data.updated === 0) {
                return ctx.json(
                    {
                        error: 'None of these transactions could be changed. Nothing was saved.',
                    },
                    409,
                );
            }
            return ctx.json({ data });
        },
    )
    .post(
        '/bulk-restore',
        clerkMiddleware(),
        zValidator(
            'json',
            z.object({
                ids: z.array(z.string()),
                reason: z.string().max(500).optional(),
            }),
        ),
        async (ctx) => {
            const auth = getAuth(ctx);
            const values = ctx.req.valid('json');

            if (!auth?.userId) {
                return ctx.json({ error: 'Unauthorized.' }, 401);
            }

            const transactionsToRestore =
                await getAuthorizedTransactionLifecycleRows({
                    ids: values.ids,
                    userId: auth.userId,
                    deleted: 'only',
                });

            const { validateDateNotInClosedPeriod } = await import(
                '@/lib/accounting-periods'
            );
            for (const transaction of transactionsToRestore) {
                const periodError = await validateDateNotInClosedPeriod(
                    transaction.date,
                    auth.userId,
                );
                if (periodError) {
                    return ctx.json(
                        {
                            error: `Cannot restore transaction ${transaction.id}: ${periodError}`,
                        },
                        400,
                    );
                }
            }

            if (transactionsToRestore.length === 0) {
                return ctx.json({ data: [] });
            }

            const data = await db
                .update(transactions)
                .set(
                    createTransactionRestorePatch({
                        userId: auth.userId,
                        reason: values.reason ?? null,
                        now: new UTCDate(),
                    }),
                )
                .where(
                    inArray(
                        transactions.id,
                        transactionsToRestore.map(
                            (transaction) => transaction.id,
                        ),
                    ),
                )
                .returning();

            await writeTransactionLifecycleAuditEvents({
                action: 'restore',
                userId: auth.userId,
                beforeRows: transactionsToRestore,
                afterRows: data,
                reason: values.reason ?? null,
                source: 'transactions_bulk_restore',
            });

            return ctx.json({ data });
        },
    )
    .post(
        '/bulk-purge',
        clerkMiddleware(),
        zValidator(
            'json',
            z.object({
                ids: z.array(z.string()),
                confirm: z.literal(true),
                reason: z.string().max(500).optional(),
            }),
        ),
        async (ctx) => {
            const auth = getAuth(ctx);
            const values = ctx.req.valid('json');

            if (!auth?.userId) {
                return ctx.json({ error: 'Unauthorized.' }, 401);
            }

            const transactionsToPurge =
                await getAuthorizedTransactionLifecycleRows({
                    ids: values.ids,
                    userId: auth.userId,
                    deleted: 'only',
                });

            if (transactionsToPurge.length === 0) {
                return ctx.json({ data: [] });
            }

            const data = await db
                .delete(transactions)
                .where(
                    inArray(
                        transactions.id,
                        transactionsToPurge.map(
                            (transaction) => transaction.id,
                        ),
                    ),
                )
                .returning();

            await writeTransactionLifecycleAuditEvents({
                action: 'purge',
                userId: auth.userId,
                beforeRows: transactionsToPurge,
                afterRows: [],
                reason: values.reason ?? null,
                source: 'transactions_bulk_purge',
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
        zValidator('json', transactionEditSchema, (result, ctx) => {
            if (!result.success) {
                const errors = result.error.issues.map((issue) => {
                    const path = issue.path.join('.');
                    return path ? `${path}: ${issue.message}` : issue.message;
                });
                logValidationIssues(result.error.issues);
                return ctx.json(
                    {
                        error: errors.join('; '),
                        validationErrors: result.error.issues,
                    },
                    400,
                );
            }
        }),
        async (ctx) => {
            const auth = getAuth(ctx);
            const { id } = ctx.req.valid('param');
            const values = ctx.req.valid('json');

            logDebug('[PATCH /transactions/:id] Request:', { id, values });

            if (!id) {
                console.error('[PATCH /transactions/:id] Missing id');
                return ctx.json({ error: 'Missing id.' }, 400);
            }

            if (!auth?.userId) {
                console.error(
                    '[PATCH /transactions/:id] Unauthorized - no userId',
                );
                return ctx.json({ error: 'Unauthorized.' }, 401);
            }

            // Get the existing transaction to check its status
            const creditAccounts = aliasedTable(accounts, 'creditAccounts');
            const debitAccounts = aliasedTable(accounts, 'debitAccounts');
            const [existingTransaction] = await db
                .select({
                    status: transactions.status,
                    date: transactions.date,
                    splitType: transactions.splitType,
                    accountId: transactions.accountId,
                    creditAccountId: transactions.creditAccountId,
                    debitAccountId: transactions.debitAccountId,
                    amount: transactions.amount,
                    payeeCustomerId: transactions.payeeCustomerId,
                    payee: transactions.payee,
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
                        eq(transactions.id, id),
                        or(
                            eq(accounts.userId, auth.userId),
                            eq(creditAccounts.userId, auth.userId),
                            eq(debitAccounts.userId, auth.userId),
                            and(
                                isNull(transactions.accountId),
                                isNull(transactions.creditAccountId),
                                isNull(transactions.debitAccountId),
                                eq(transactions.statusChangedBy, auth.userId),
                            ),
                        ),
                        isNull(transactions.deletedAt),
                    ),
                );

            if (!existingTransaction) {
                return ctx.json({ error: 'Transaction not found.' }, 404);
            }

            const effective = {
                date: values.date ?? existingTransaction.date,
                amount: values.amount ?? existingTransaction.amount,
                accountId:
                    values.accountId !== undefined
                        ? values.accountId
                        : existingTransaction.accountId,
                creditAccountId:
                    values.creditAccountId !== undefined
                        ? values.creditAccountId
                        : existingTransaction.creditAccountId,
                debitAccountId:
                    values.debitAccountId !== undefined
                        ? values.debitAccountId
                        : existingTransaction.debitAccountId,
                payee:
                    values.payee !== undefined
                        ? values.payee
                        : existingTransaction.payee,
                payeeCustomerId:
                    values.payeeCustomerId !== undefined
                        ? values.payeeCustomerId
                        : existingTransaction.payeeCustomerId,
                status: values.status ?? existingTransaction.status,
            };
            const mcp = getMcpFinanceActor(ctx);
            const referenceError = await getReferenceError(auth.userId, [
                {
                    payeeCustomerId:
                        values.payeeCustomerId ===
                        existingTransaction.payeeCustomerId
                            ? undefined
                            : values.payeeCustomerId,
                    tagIds: values.tagIds,
                },
            ]);
            if (referenceError) return ctx.json({ error: referenceError }, 400);

            if (
                effective.status !== 'draft' &&
                !effective.payee &&
                !effective.payeeCustomerId
            ) {
                return ctx.json(
                    {
                        error: 'Please select a payee or customer to complete the transaction.',
                    },
                    400,
                );
            }

            // Status rules hold for every caller: one step forward at a
            // time, and Reconciled only once its requirements are met.
            if (values.status && values.status !== existingTransaction.status) {
                const statusError = getStatusChangeError(
                    existingTransaction.status,
                    values.status,
                );
                if (statusError) {
                    return ctx.json({ error: statusError }, 400);
                }
                if (values.status === 'reconciled') {
                    const { getReconciliationStatus } = await import(
                        '@/lib/reconciliation'
                    );
                    const reconciliation = await getReconciliationStatus(
                        id,
                        auth.userId,
                    );
                    if (!reconciliation.isReconciled) {
                        const blockers = getReconcileBlockers(reconciliation);
                        return ctx.json(
                            {
                                error: describeBlockedStatusChange(
                                    'reconciled',
                                    blockers,
                                ),
                                blockers,
                            },
                            400,
                        );
                    }
                }
            }

            // Check if the existing transaction date is in a closed period
            const existingDateError = await validateDateNotInClosedPeriod(
                existingTransaction.date,
                auth.userId,
            );
            if (existingDateError) {
                return ctx.json({ error: existingDateError }, 400);
            }

            // If the date is being changed, check if the new date is in a closed period
            if (
                values.date &&
                values.date.getTime() !== existingTransaction.date.getTime()
            ) {
                const newDateError = await validateDateNotInClosedPeriod(
                    values.date,
                    auth.userId,
                );
                if (newDateError) {
                    return ctx.json({ error: newDateError }, 400);
                }
            }

            // For reconciled transactions, only allow tags and notes to be changed
            if (existingTransaction.status === 'reconciled') {
                const financialFieldsChanged =
                    (values.accountId !== undefined &&
                        values.accountId !== existingTransaction.accountId) ||
                    (values.creditAccountId !== undefined &&
                        values.creditAccountId !==
                            existingTransaction.creditAccountId) ||
                    (values.debitAccountId !== undefined &&
                        values.debitAccountId !==
                            existingTransaction.debitAccountId) ||
                    (values.amount !== undefined &&
                        Number(values.amount) !==
                            Number(existingTransaction.amount)) ||
                    (values.payeeCustomerId !== undefined &&
                        values.payeeCustomerId !==
                            existingTransaction.payeeCustomerId) ||
                    (values.date !== undefined &&
                        new Date(values.date).getTime() !==
                            new Date(existingTransaction.date).getTime());

                if (financialFieldsChanged) {
                    console.error(
                        '[PATCH /transactions/:id] Cannot change financial fields on reconciled transaction',
                    );
                    return ctx.json(
                        {
                            error: 'Reconciled transactions can only have their tags and notes changed.',
                        },
                        400,
                    );
                }
            }

            // For completed transactions, prevent changes to financial fields
            if (existingTransaction.status === 'completed') {
                const financialFieldsChanged =
                    (values.accountId !== undefined &&
                        values.accountId !== existingTransaction.accountId) ||
                    (values.creditAccountId !== undefined &&
                        values.creditAccountId !==
                            existingTransaction.creditAccountId) ||
                    (values.debitAccountId !== undefined &&
                        values.debitAccountId !==
                            existingTransaction.debitAccountId) ||
                    (values.amount !== undefined &&
                        values.amount !== existingTransaction.amount) ||
                    (values.payeeCustomerId !== undefined &&
                        values.payeeCustomerId !==
                            existingTransaction.payeeCustomerId);

                if (financialFieldsChanged) {
                    console.error(
                        '[PATCH /transactions/:id] Cannot change financial fields on completed transaction',
                    );
                    return ctx.json(
                        {
                            error: 'Completed transactions cannot have their accounts, amount, or customer changed.',
                        },
                        400,
                    );
                }
            }

            // Check if double-entry mode is enabled
            const [userSettings] = await db
                .select()
                .from(settings)
                .where(eq(settings.userId, auth.userId));

            const doubleEntryMode = userSettings?.doubleEntryMode ?? false;
            const autoDraftToPending =
                userSettings?.autoDraftToPending ?? false;
            logDebug(
                '[PATCH /transactions/:id] Double-entry mode:',
                doubleEntryMode,
            );

            // Validate double-entry mode requirements (skip for draft transactions)
            if (doubleEntryMode && effective.status !== 'draft') {
                if (!effective.creditAccountId || !effective.debitAccountId) {
                    const error =
                        'Double-entry mode is enabled. Both credit and debit accounts are required.';
                    console.error('[PATCH /transactions/:id]', error, {
                        creditAccountId: values.creditAccountId,
                        debitAccountId: values.debitAccountId,
                    });
                    return ctx.json({ error }, 400);
                }
                if (effective.accountId) {
                    const error =
                        'Double-entry mode is enabled. Use creditAccountId and debitAccountId instead of accountId.';
                    console.error('[PATCH /transactions/:id]', error);
                    return ctx.json({ error }, 400);
                }
            }

            if (mcp && effective.amount < 0 && !effective.accountId) {
                return ctx.json(
                    {
                        error: 'When using debit and credit accounts, amount must be positive or zero.',
                    },
                    400,
                );
            }
            const checked = await loadWriteAccounts(
                auth.userId,
                accountReferences(mcp ? effective : values),
            );
            if (checked.error !== undefined)
                return ctx.json({ error: checked.error }, 400);
            const accountMap = checked.accounts;

            if (doubleEntryMode) {
                if (values.creditAccountId) {
                    const creditAccount = accountMap.get(
                        values.creditAccountId,
                    );
                    if (!creditAccount) {
                        const error = 'Credit account not found for this user.';
                        console.error('[PATCH /transactions/:id]', error, {
                            creditAccountId: values.creditAccountId,
                        });
                        return ctx.json({ error }, 400);
                    }
                    if (creditAccount.accountType === 'debit') {
                        const error = `Account ${creditAccount.name} is debit-only and cannot be used as a credit account.`;
                        console.error('[PATCH /transactions/:id]', error);
                        return ctx.json({ error }, 400);
                    }
                }

                if (values.debitAccountId) {
                    const debitAccount = accountMap.get(values.debitAccountId);
                    if (!debitAccount) {
                        const error = 'Debit account not found for this user.';
                        console.error('[PATCH /transactions/:id]', error, {
                            debitAccountId: values.debitAccountId,
                        });
                        return ctx.json({ error }, 400);
                    }
                    if (debitAccount.accountType === 'credit') {
                        const error = `Account ${debitAccount.name} is credit-only and cannot be used as a debit account.`;
                        console.error('[PATCH /transactions/:id]', error);
                        return ctx.json({ error }, 400);
                    }
                }
            }

            const transactionsToUpdate = db.$with('transactions_to_update').as(
                db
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
                            eq(transactions.id, id),
                            or(
                                eq(accounts.userId, auth.userId),
                                eq(creditAccounts.userId, auth.userId),
                                eq(debitAccounts.userId, auth.userId),
                                and(
                                    isNull(transactions.accountId),
                                    isNull(transactions.creditAccountId),
                                    isNull(transactions.debitAccountId),
                                    eq(
                                        transactions.statusChangedBy,
                                        auth.userId,
                                    ),
                                ),
                            ),
                            isNull(transactions.deletedAt),
                        ),
                    ),
            );

            logDebug('[PATCH /transactions/:id] Updating transaction...');

            // Use the status from our earlier check instead of querying again
            const oldTransaction = { status: existingTransaction.status };

            // Extract tagIds from values
            const { tagIds, ...transactionValues } = values;

            // Convert empty strings to null for foreign key fields
            const cleanedValues = {
                ...transactionValues,
                accountId:
                    transactionValues.accountId === undefined
                        ? undefined
                        : transactionValues.accountId || null,
                creditAccountId:
                    transactionValues.creditAccountId === undefined
                        ? undefined
                        : transactionValues.creditAccountId || null,
                debitAccountId:
                    transactionValues.debitAccountId === undefined
                        ? undefined
                        : transactionValues.debitAccountId || null,
                payeeCustomerId:
                    transactionValues.payeeCustomerId === undefined
                        ? undefined
                        : transactionValues.payeeCustomerId || null,
            };

            const updateData: typeof cleanedValues & {
                statusChangedAt?: Date;
                statusChangedBy?: string;
            } = {
                ...cleanedValues,
            };

            if (
                autoDraftToPending &&
                existingTransaction.status === 'draft' &&
                effective.status === 'draft' &&
                (effective.payee || effective.payeeCustomerId) &&
                (!doubleEntryMode ||
                    (effective.creditAccountId && effective.debitAccountId))
            ) {
                updateData.status = 'pending';
                updateData.statusChangedAt = new UTCDate();
                updateData.statusChangedBy = auth.userId;
            }

            // Track status changes
            if (
                values.status &&
                oldTransaction &&
                values.status !== oldTransaction.status
            ) {
                updateData.statusChangedAt = new UTCDate();
                updateData.statusChangedBy = auth.userId;
            }

            if (
                Object.values(updateData).every((value) => value === undefined)
            ) {
                if (tagIds === undefined) {
                    return ctx.json(
                        { error: 'Supply at least one field to update.' },
                        400,
                    );
                }
                updateData.date = existingTransaction.date;
            }

            const updated = db.$with('updated_transaction').as(
                db
                    .with(transactionsToUpdate)
                    .update(transactions)
                    .set(updateData)
                    .where(
                        and(
                            inArray(
                                transactions.id,
                                sql`(select id from ${transactionsToUpdate})`,
                            ),
                            eq(transactions.date, existingTransaction.date),
                            eq(transactions.amount, existingTransaction.amount),
                            eq(transactions.status, existingTransaction.status),
                            sql`${transactions.accountId} is not distinct from ${existingTransaction.accountId}`,
                            sql`${transactions.creditAccountId} is not distinct from ${existingTransaction.creditAccountId}`,
                            sql`${transactions.debitAccountId} is not distinct from ${existingTransaction.debitAccountId}`,
                            sql`${transactions.payee} is not distinct from ${existingTransaction.payee}`,
                            sql`${transactions.payeeCustomerId} is not distinct from ${existingTransaction.payeeCustomerId}`,
                        ),
                    )
                    .returning(),
            );

            const changes = [];
            if (tagIds !== undefined) {
                changes.push(
                    db.$with('cleared_transaction_tags').as(
                        db
                            .delete(transactionTags)
                            .where(
                                inArray(
                                    transactionTags.transactionId,
                                    db.select({ id: updated.id }).from(updated),
                                ),
                            )
                            .returning({ id: transactionTags.id }),
                    ),
                );
                const tagRows = [...new Set(tagIds)].map((tagId) => ({
                    id: createId(),
                    tag_id: tagId,
                }));
                if (tagRows.length > 0) {
                    changes.push(
                        db.$with('replaced_transaction_tags').as(
                            db
                                .insert(transactionTags)
                                .select(
                                    db
                                        .select({
                                            id: sql<string>`new_tags.id`.as(
                                                'tag_link_id',
                                            ),
                                            transactionId: updated.id,
                                            tagId: sql<string>`new_tags.tag_id`.as(
                                                'tag_id',
                                            ),
                                            createdAt: sql<Date>`now()`.as(
                                                'created_at',
                                            ),
                                        })
                                        .from(updated)
                                        .crossJoin(
                                            sql`jsonb_to_recordset(${JSON.stringify(tagRows)}::jsonb) as new_tags(id text, tag_id text)`,
                                        ),
                                )
                                .returning({ id: transactionTags.id }),
                        ),
                    );
                }
            }
            if (
                updateData.status &&
                updateData.status !== oldTransaction.status
            ) {
                const changeId = createId();
                const automatic =
                    autoDraftToPending &&
                    oldTransaction.status === 'draft' &&
                    updateData.status === 'pending';
                changes.push(
                    db.$with('updated_transaction_history').as(
                        db
                            .insert(transactionStatusHistory)
                            .select(
                                db
                                    .select({
                                        id: sql<string>`${changeId}::text`.as(
                                            'change_id',
                                        ),
                                        transactionId: updated.id,
                                        fromStatus:
                                            sql<string>`${oldTransaction.status}::text`.as(
                                                'from_status',
                                            ),
                                        toStatus: updated.status,
                                        changedAt: sql<Date>`now()`.as(
                                            'changed_at',
                                        ),
                                        changedBy:
                                            sql<string>`${auth.userId}::text`.as(
                                                'changed_by',
                                            ),
                                        notes: sql<
                                            string | null
                                        >`${automatic ? 'Automatic status change' : null}::text`.as(
                                            'notes',
                                        ),
                                    })
                                    .from(updated),
                            )
                            .returning({ id: transactionStatusHistory.id }),
                    ),
                );
            }

            const [data] = await db
                .with(updated, ...changes)
                .select()
                .from(updated);
            if (!data) {
                return ctx.json(
                    {
                        error: 'The transaction changed. Read the updated record and retry.',
                    },
                    409,
                );
            }

            logDebug('[PATCH /transactions/:id] Success:', {
                id,
                status: data.status,
            });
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

            const reason = await readLifecycleReason(ctx);
            const transactionsToDelete =
                await getAuthorizedTransactionLifecycleRows({
                    ids: [id],
                    userId: auth.userId,
                });

            if (transactionsToDelete.length === 0) {
                return ctx.json({ error: 'Not found.' }, 404);
            }

            // Check if any affected transaction date is in a closed period
            const { validateDateNotInClosedPeriod } = await import(
                '@/lib/accounting-periods'
            );
            for (const transaction of transactionsToDelete) {
                const periodError = await validateDateNotInClosedPeriod(
                    transaction.date,
                    auth.userId,
                );
                if (periodError) {
                    return ctx.json({ error: periodError }, 400);
                }
            }

            const data = await db
                .update(transactions)
                .set(
                    createTransactionSoftDeletePatch({
                        userId: auth.userId,
                        reason,
                        now: new UTCDate(),
                    }),
                )
                .where(
                    inArray(
                        transactions.id,
                        transactionsToDelete.map(
                            (transaction) => transaction.id,
                        ),
                    ),
                )
                .returning();

            await writeTransactionLifecycleAuditEvents({
                action: 'delete',
                userId: auth.userId,
                beforeRows: transactionsToDelete,
                afterRows: data,
                reason,
                source: 'transactions_delete',
            });

            return ctx.json({ data });
        },
    )
    .post(
        '/:id/restore',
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

            const reason = await readLifecycleReason(ctx);
            const transactionsToRestore =
                await getAuthorizedTransactionLifecycleRows({
                    ids: [id],
                    userId: auth.userId,
                    deleted: 'only',
                });

            if (transactionsToRestore.length === 0) {
                return ctx.json({ error: 'Not found.' }, 404);
            }

            const { validateDateNotInClosedPeriod } = await import(
                '@/lib/accounting-periods'
            );
            for (const transaction of transactionsToRestore) {
                const periodError = await validateDateNotInClosedPeriod(
                    transaction.date,
                    auth.userId,
                );
                if (periodError) {
                    return ctx.json({ error: periodError }, 400);
                }
            }

            const data = await db
                .update(transactions)
                .set(
                    createTransactionRestorePatch({
                        userId: auth.userId,
                        reason,
                        now: new UTCDate(),
                    }),
                )
                .where(
                    inArray(
                        transactions.id,
                        transactionsToRestore.map(
                            (transaction) => transaction.id,
                        ),
                    ),
                )
                .returning();

            await writeTransactionLifecycleAuditEvents({
                action: 'restore',
                userId: auth.userId,
                beforeRows: transactionsToRestore,
                afterRows: data,
                reason,
                source: 'transactions_restore',
            });

            return ctx.json({ data });
        },
    )
    .post(
        '/:id/purge',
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

            const parsedPayload = await readPurgePayload(ctx);
            if (!parsedPayload.success) {
                return ctx.json(
                    { error: 'Permanent purge requires confirm: true.' },
                    400,
                );
            }

            const transactionsToPurge =
                await getAuthorizedTransactionLifecycleRows({
                    ids: [id],
                    userId: auth.userId,
                    deleted: 'only',
                });

            if (transactionsToPurge.length === 0) {
                return ctx.json({ error: 'Not found.' }, 404);
            }

            const data = await db
                .delete(transactions)
                .where(
                    inArray(
                        transactions.id,
                        transactionsToPurge.map(
                            (transaction) => transaction.id,
                        ),
                    ),
                )
                .returning();

            await writeTransactionLifecycleAuditEvents({
                action: 'purge',
                userId: auth.userId,
                beforeRows: transactionsToPurge,
                afterRows: [],
                reason: parsedPayload.data.reason ?? null,
                source: 'transactions_purge',
            });

            return ctx.json({ data });
        },
    )
    .get(
        '/:id/status-history',
        zValidator(
            'param',
            z.object({
                id: z.string(),
            }),
        ),
        clerkMiddleware(),
        async (ctx) => {
            const auth = getAuth(ctx);
            const { id } = ctx.req.valid('param');

            if (!auth?.userId) {
                return ctx.json({ error: 'Unauthorized.' }, 401);
            }

            // Verify the transaction belongs to the user
            const creditAccounts = aliasedTable(accounts, 'creditAccounts');
            const debitAccounts = aliasedTable(accounts, 'debitAccounts');
            const [transaction] = await db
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
                        eq(transactions.id, id),
                        or(
                            eq(accounts.userId, auth.userId),
                            eq(creditAccounts.userId, auth.userId),
                            eq(debitAccounts.userId, auth.userId),
                        ),
                        isNull(transactions.deletedAt),
                    ),
                );

            if (!transaction) {
                return ctx.json({ error: 'Not found.' }, 404);
            }

            const history = await db
                .select()
                .from(transactionStatusHistory)
                .where(eq(transactionStatusHistory.transactionId, id))
                .orderBy(desc(transactionStatusHistory.changedAt));

            return ctx.json({ data: history });
        },
    )
    .get(
        '/:id/can-reconcile',
        zValidator(
            'param',
            z.object({
                id: z.string(),
            }),
        ),
        clerkMiddleware(),
        async (ctx) => {
            const auth = getAuth(ctx);
            const { id } = ctx.req.valid('param');

            if (!auth?.userId) {
                return ctx.json({ error: 'Unauthorized.' }, 401);
            }

            // Import reconciliation check function
            const { getReconciliationStatus } = await import(
                '@/lib/reconciliation'
            );

            try {
                const status = await getReconciliationStatus(id, auth.userId);
                return ctx.json({ data: status });
            } catch (_error) {
                return ctx.json(
                    { error: 'Failed to check reconciliation status.' },
                    500,
                );
            }
        },
    )
    .get(
        '/split-group/:splitGroupId',
        zValidator(
            'param',
            z.object({
                splitGroupId: z.string(),
            }),
        ),
        clerkMiddleware(),
        async (ctx) => {
            const auth = getAuth(ctx);
            const { splitGroupId } = ctx.req.valid('param');

            if (!auth?.userId) {
                return ctx.json({ error: 'Unauthorized.' }, 401);
            }

            const creditAccounts = aliasedTable(accounts, 'creditAccounts');
            const debitAccounts = aliasedTable(accounts, 'debitAccounts');

            const data = await db
                .select({
                    id: transactions.id,
                    date: transactions.date,
                    payee: transactions.payee,
                    payeeCustomerId: transactions.payeeCustomerId,
                    payeeCustomerName:
                        sql<string>`coalesce(${customers.friendlyName}, ${customers.name})`.as(
                            'payee_customer_name',
                        ),
                    amount: transactions.amount,
                    notes: transactions.notes,
                    account: accounts.name,
                    accountId: transactions.accountId,
                    creditAccount: creditAccounts.name,
                    creditAccountId: transactions.creditAccountId,
                    debitAccount: debitAccounts.name,
                    debitAccountId: transactions.debitAccountId,
                    status: transactions.status,
                    splitGroupId: transactions.splitGroupId,
                    splitType: transactions.splitType,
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
                .leftJoin(
                    customers,
                    eq(transactions.payeeCustomerId, customers.id),
                )
                .where(
                    and(
                        eq(transactions.splitGroupId, splitGroupId),
                        or(
                            isNull(transactions.accountId),
                            eq(accounts.userId, auth.userId),
                        ),
                        or(
                            isNull(transactions.creditAccountId),
                            eq(creditAccounts.userId, auth.userId),
                        ),
                        or(
                            isNull(transactions.debitAccountId),
                            eq(debitAccounts.userId, auth.userId),
                        ),
                        or(
                            isNotNull(transactions.accountId),
                            isNotNull(transactions.creditAccountId),
                            isNotNull(transactions.debitAccountId),
                            eq(transactions.statusChangedBy, auth.userId),
                        ),
                        isNull(transactions.deletedAt),
                    ),
                )
                .orderBy(
                    sql`CASE WHEN ${transactions.splitType} = 'parent' THEN 0 ELSE 1 END`,
                    transactions.id,
                );

            if (data.length === 0) {
                return ctx.json({ error: 'Split group not found.' }, 404);
            }

            return ctx.json({ data });
        },
    )
    .post(
        '/create-split',
        clerkMiddleware(),
        zValidator(
            'json',
            z.object({
                parentTransaction: createTransactionSchema.and(
                    z.object({ tagIds: z.array(z.string()).optional() }),
                ),
                splits: z
                    .array(
                        z.object({
                            amount: z.int32(),
                            accountId: z.string().nullable().optional(),
                            creditAccountId: z.string().nullable().optional(),
                            debitAccountId: z.string().nullable().optional(),
                            notes: z.string().optional(),
                        }),
                    )
                    .min(2, 'At least 2 splits are required'),
            }),
        ),
        async (ctx) => {
            const auth = getAuth(ctx);
            const { parentTransaction, splits } = ctx.req.valid('json');

            if (!auth?.userId) {
                return ctx.json({ error: 'Unauthorized.' }, 401);
            }

            const periodError = await validateDateNotInClosedPeriod(
                parentTransaction.date,
                auth.userId,
            );
            if (periodError) return ctx.json({ error: periodError }, 400);
            const referenceError = await getReferenceError(auth.userId, [
                parentTransaction,
            ]);
            if (referenceError) return ctx.json({ error: referenceError }, 400);

            if (getMcpFinanceActor(ctx)) {
                const total = splits.reduce(
                    (sum, split) => sum + split.amount,
                    0,
                );
                if (
                    Math.abs(total - parentTransaction.amount) >
                    AMOUNT_TOLERANCE
                ) {
                    return ctx.json(
                        {
                            error: 'Total split amounts must equal the parent amount.',
                        },
                        400,
                    );
                }
            }

            // Check if double-entry mode is enabled
            const [userSettings] = await db
                .select()
                .from(settings)
                .where(eq(settings.userId, auth.userId));

            const doubleEntryMode = userSettings?.doubleEntryMode ?? false;

            // In double-entry mode, validate that total debits equal total credits
            if (doubleEntryMode) {
                const totalDebits = splits
                    .filter((s) => s.debitAccountId)
                    .reduce((sum, s) => sum + s.amount, 0);
                const totalCredits = splits
                    .filter((s) => s.creditAccountId)
                    .reduce((sum, s) => sum + s.amount, 0);

                if (Math.abs(totalDebits - totalCredits) > AMOUNT_TOLERANCE) {
                    return ctx.json(
                        {
                            error: 'In double-entry mode, total debits must equal total credits in split transactions.',
                        },
                        400,
                    );
                }
            }

            const checked = await loadWriteAccounts(auth.userId, [
                ...accountReferences(parentTransaction),
                ...splits.flatMap(accountReferences),
            ]);
            if (checked.error !== undefined)
                return ctx.json({ error: checked.error }, 400);
            const splitAccountMap = checked.accounts;

            if (doubleEntryMode) {
                for (const split of splits) {
                    if (split.creditAccountId) {
                        const creditAccount = splitAccountMap.get(
                            split.creditAccountId,
                        );
                        if (!creditAccount) {
                            return ctx.json(
                                {
                                    error: 'Credit account not found for this user.',
                                },
                                400,
                            );
                        }
                        if (creditAccount.accountType === 'debit') {
                            return ctx.json(
                                {
                                    error: `Account ${creditAccount.name} is debit-only and cannot be used as a credit account.`,
                                },
                                400,
                            );
                        }
                    }

                    if (split.debitAccountId) {
                        const debitAccount = splitAccountMap.get(
                            split.debitAccountId,
                        );
                        if (!debitAccount) {
                            return ctx.json(
                                {
                                    error: 'Debit account not found for this user.',
                                },
                                400,
                            );
                        }
                        if (debitAccount.accountType === 'credit') {
                            return ctx.json(
                                {
                                    error: `Account ${debitAccount.name} is credit-only and cannot be used as a debit account.`,
                                },
                                400,
                            );
                        }
                    }
                }
            }

            // Validate that all splits have either accountId or both creditAccountId and debitAccountId
            for (const split of splits) {
                if (
                    !split.accountId &&
                    (!split.creditAccountId || !split.debitAccountId)
                ) {
                    return ctx.json(
                        {
                            error: 'Each split must have either accountId or both creditAccountId and debitAccountId.',
                        },
                        400,
                    );
                }
            }

            const splitGroupId = createId();
            const parentId = createId();
            const status = parentTransaction.status || 'pending';
            const { tagIds, ...parentTransactionValues } = parentTransaction;
            const stamp = new UTCDate();
            const rows = [
                {
                    ...parentTransactionValues,
                    id: parentId,
                    accountId: parentTransactionValues.accountId || null,
                    creditAccountId:
                        parentTransactionValues.creditAccountId || null,
                    debitAccountId:
                        parentTransactionValues.debitAccountId || null,
                    payeeCustomerId:
                        parentTransactionValues.payeeCustomerId || null,
                    splitGroupId,
                    splitType: 'parent' as const,
                    status,
                    statusChangedAt: stamp,
                    statusChangedBy: auth.userId,
                },
                ...splits.map((split) => ({
                    id: createId(),
                    date: parentTransaction.date,
                    payee: parentTransaction.payee,
                    payeeCustomerId:
                        parentTransactionValues.payeeCustomerId || null,
                    amount: split.amount,
                    accountId: split.accountId || null,
                    creditAccountId: split.creditAccountId || null,
                    debitAccountId: split.debitAccountId || null,
                    notes: split.notes,
                    splitGroupId,
                    splitType: 'child' as const,
                    status,
                    statusChangedAt: stamp,
                    statusChangedBy: auth.userId,
                })),
            ];
            const selectedTags = [...new Set(tagIds)];
            const [written] = await db.batch([
                db.insert(transactions).values(rows).returning(),
                db
                    .insert(transactionStatusHistory)
                    .values(
                        rows.map((row) =>
                            statusChangeValues(
                                row.id,
                                null,
                                status,
                                auth.userId,
                                row.id === parentId
                                    ? 'Split transaction created'
                                    : 'Split transaction child created',
                            ),
                        ),
                    ),
                ...(selectedTags.length > 0
                    ? [
                          db.insert(transactionTags).values(
                              selectedTags.map((tagId) => ({
                                  id: createId(),
                                  transactionId: parentId,
                                  tagId,
                              })),
                          ),
                      ]
                    : []),
            ]);

            const parent = written.find((row) => row.id === parentId);
            if (!parent)
                throw new Error('The saved split transaction has no parent.');
            return ctx.json({
                data: {
                    parent,
                    children: written.filter((row) => row.id !== parentId),
                },
            });
        },
    )
    // Split an existing transaction
    .post(
        '/:id/split',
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
                splits: z
                    .array(
                        z.object({
                            amount: z.int32(),
                            accountId: z.string().nullable().optional(),
                            creditAccountId: z.string().nullable().optional(),
                            debitAccountId: z.string().nullable().optional(),
                            notes: z.string().optional(),
                        }),
                    )
                    .min(2, 'At least 2 splits are required'),
            }),
        ),
        async (ctx) => {
            const auth = getAuth(ctx);
            const { id } = ctx.req.valid('param');
            const { splits } = ctx.req.valid('json');

            if (!auth?.userId) {
                return ctx.json({ error: 'Unauthorized.' }, 401);
            }

            // Get the existing transaction
            const creditAccounts = aliasedTable(accounts, 'creditAccounts');
            const debitAccounts = aliasedTable(accounts, 'debitAccounts');
            const [existingTransaction] = await db
                .select({
                    id: transactions.id,
                    date: transactions.date,
                    payee: transactions.payee,
                    payeeCustomerId: transactions.payeeCustomerId,
                    amount: transactions.amount,
                    notes: transactions.notes,
                    accountId: transactions.accountId,
                    creditAccountId: transactions.creditAccountId,
                    debitAccountId: transactions.debitAccountId,
                    status: transactions.status,
                    splitGroupId: transactions.splitGroupId,
                    splitType: transactions.splitType,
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
                        eq(transactions.id, id),
                        or(
                            eq(accounts.userId, auth.userId),
                            eq(creditAccounts.userId, auth.userId),
                            eq(debitAccounts.userId, auth.userId),
                            and(
                                isNull(transactions.accountId),
                                isNull(transactions.creditAccountId),
                                isNull(transactions.debitAccountId),
                                eq(transactions.statusChangedBy, auth.userId),
                            ),
                        ),
                        isNull(transactions.deletedAt),
                    ),
                );

            if (!existingTransaction) {
                return ctx.json({ error: 'Transaction not found.' }, 404);
            }

            // Check if transaction is already split
            if (existingTransaction.splitGroupId) {
                return ctx.json(
                    { error: 'Transaction is already part of a split group.' },
                    400,
                );
            }

            // Check if transaction is reconciled or completed
            if (
                existingTransaction.status === 'reconciled' ||
                existingTransaction.status === 'completed'
            ) {
                return ctx.json(
                    {
                        error: 'Cannot split reconciled or completed transactions.',
                    },
                    400,
                );
            }

            const periodError = await validateDateNotInClosedPeriod(
                existingTransaction.date,
                auth.userId,
            );
            if (periodError) return ctx.json({ error: periodError }, 400);
            const referenceError = await getReferenceError(auth.userId, [
                existingTransaction,
            ]);
            if (referenceError) return ctx.json({ error: referenceError }, 400);

            // Check if double-entry mode is enabled
            const [userSettings] = await db
                .select()
                .from(settings)
                .where(eq(settings.userId, auth.userId));

            const doubleEntryMode = userSettings?.doubleEntryMode ?? false;

            // Validate split amounts equal original amount
            const totalSplitAmount = splits.reduce(
                (sum, s) => sum + s.amount,
                0,
            );
            if (
                Math.abs(totalSplitAmount - existingTransaction.amount) >
                AMOUNT_TOLERANCE
            ) {
                return ctx.json(
                    {
                        error: 'Total split amounts must equal the original transaction amount.',
                    },
                    400,
                );
            }

            // In double-entry mode, validate that total debits equal total credits
            if (doubleEntryMode) {
                const totalDebits = splits
                    .filter((s) => s.debitAccountId)
                    .reduce((sum, s) => sum + s.amount, 0);
                const totalCredits = splits
                    .filter((s) => s.creditAccountId)
                    .reduce((sum, s) => sum + s.amount, 0);

                if (Math.abs(totalDebits - totalCredits) > AMOUNT_TOLERANCE) {
                    return ctx.json(
                        {
                            error: 'In double-entry mode, total debits must equal total credits in split transactions.',
                        },
                        400,
                    );
                }
            }

            const checked = await loadWriteAccounts(auth.userId, [
                ...accountReferences(existingTransaction),
                ...splits.flatMap(accountReferences),
            ]);
            if (checked.error !== undefined)
                return ctx.json({ error: checked.error }, 400);
            const splitAccountMap = checked.accounts;

            if (doubleEntryMode) {
                for (const split of splits) {
                    if (split.creditAccountId) {
                        const creditAccount = splitAccountMap.get(
                            split.creditAccountId,
                        );
                        if (!creditAccount) {
                            return ctx.json(
                                {
                                    error: 'Credit account not found for this user.',
                                },
                                400,
                            );
                        }
                        if (creditAccount.accountType === 'debit') {
                            return ctx.json(
                                {
                                    error: `Account ${creditAccount.name} is debit-only and cannot be used as a credit account.`,
                                },
                                400,
                            );
                        }
                    }

                    if (split.debitAccountId) {
                        const debitAccount = splitAccountMap.get(
                            split.debitAccountId,
                        );
                        if (!debitAccount) {
                            return ctx.json(
                                {
                                    error: 'Debit account not found for this user.',
                                },
                                400,
                            );
                        }
                        if (debitAccount.accountType === 'credit') {
                            return ctx.json(
                                {
                                    error: `Account ${debitAccount.name} is credit-only and cannot be used as a debit account.`,
                                },
                                400,
                            );
                        }
                    }
                }
            }

            // Validate that all splits have either accountId or both creditAccountId and debitAccountId
            for (const split of splits) {
                if (
                    !split.accountId &&
                    (!split.creditAccountId || !split.debitAccountId)
                ) {
                    return ctx.json(
                        {
                            error: 'Each split must have either accountId or both creditAccountId and debitAccountId.',
                        },
                        400,
                    );
                }
            }

            const splitGroupId = createId();
            const splitRows = splits.map((split) => ({
                id: createId(),
                amount: split.amount,
                account_id: split.accountId || null,
                credit_account_id: split.creditAccountId || null,
                debit_account_id: split.debitAccountId || null,
                notes: split.notes,
            }));
            const updateParent = db
                .update(transactions)
                .set({ splitGroupId, splitType: 'parent' })
                .where(
                    and(
                        eq(transactions.id, id),
                        isNull(transactions.deletedAt),
                        isNull(transactions.splitGroupId),
                        eq(transactions.status, existingTransaction.status),
                        eq(transactions.date, existingTransaction.date),
                        eq(transactions.amount, existingTransaction.amount),
                        sql`${transactions.accountId} is not distinct from ${existingTransaction.accountId}`,
                        sql`${transactions.creditAccountId} is not distinct from ${existingTransaction.creditAccountId}`,
                        sql`${transactions.debitAccountId} is not distinct from ${existingTransaction.debitAccountId}`,
                        sql`${transactions.payee} is not distinct from ${existingTransaction.payee}`,
                        sql`${transactions.payeeCustomerId} is not distinct from ${existingTransaction.payeeCustomerId}`,
                    ),
                )
                .returning();

            // The following writes depend on the parent update in the same batch.
            // A concurrent edit or split leaves this attempt's group empty.
            const insertChildren = db.execute(sql`
                insert into ${transactions} (
                    id, date, payee, payee_customer_id, amount, account_id,
                    credit_account_id, debit_account_id, notes, split_group_id,
                    split_type, status, status_changed_by
                )
                select part.id, parent.date, parent.payee, parent.payee_customer_id,
                    part.amount, part.account_id, part.credit_account_id,
                    part.debit_account_id, part.notes, parent.split_group_id,
                    'child', parent.status, ${auth.userId}
                from ${transactions} as parent
                cross join jsonb_to_recordset(${JSON.stringify(splitRows)}::jsonb) as part(
                    id text, amount integer, account_id text, credit_account_id text,
                    debit_account_id text, notes text
                )
                where parent.id = ${id} and parent.split_group_id = ${splitGroupId}
            `);
            const copyTags = db.execute(sql`
                insert into ${transactionTags} (id, transaction_id, tag_id)
                select gen_random_uuid()::text, child.id, own_tags.tag_id
                from ${transactions} as child
                cross join (
                    select distinct link.tag_id
                    from ${transactionTags} as link
                    join ${tags} as tag on tag.id = link.tag_id
                    where link.transaction_id = ${id} and tag.user_id = ${auth.userId}
                ) as own_tags
                where child.split_group_id = ${splitGroupId} and child.split_type = 'child'
            `);
            const history = db.execute(sql`
                insert into ${transactionStatusHistory} (
                    id, transaction_id, from_status, to_status, changed_by, notes
                )
                select gen_random_uuid()::text, saved.id,
                    case when saved.split_type = 'parent' then saved.status end,
                    saved.status, ${auth.userId},
                    case when saved.split_type = 'parent' then 'Transaction split'
                        else 'Split transaction child created' end
                from ${transactions} as saved
                where saved.split_group_id = ${splitGroupId}
            `);
            const readChildren = db
                .select()
                .from(transactions)
                .where(
                    and(
                        eq(transactions.splitGroupId, splitGroupId),
                        eq(transactions.splitType, 'child'),
                    ),
                );
            const openAccounts = await prepareAccountsToOpen(
                splits.flatMap(accountReferences),
                auth.userId,
                { parentId: id, groupId: splitGroupId },
            );
            const [[parent], , , , children] = await db.batch([
                updateParent,
                insertChildren,
                copyTags,
                history,
                readChildren,
                ...(openAccounts ? [openAccounts.query] : []),
            ]);
            if (!parent) {
                return ctx.json(
                    {
                        error: 'The transaction changed. Read the updated record and retry.',
                    },
                    409,
                );
            }

            return ctx.json({
                data: { parent, children },
            });
        },
    )
    // Unreconcile a transaction
    .post(
        '/:id/unreconcile',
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
                reason: z
                    .string()
                    .min(1, 'Reason is required')
                    .max(500, 'Reason must be less than 500 characters'),
            }),
        ),
        async (ctx) => {
            const auth = getAuth(ctx);
            const { id } = ctx.req.valid('param');
            const { reason } = ctx.req.valid('json');

            if (!auth?.userId) {
                return ctx.json({ error: 'Unauthorized.' }, 401);
            }

            // Get the existing transaction to check its status
            const creditAccounts = aliasedTable(accounts, 'creditAccounts');
            const debitAccounts = aliasedTable(accounts, 'debitAccounts');
            const [existingTransaction] = await db
                .select({
                    id: transactions.id,
                    status: transactions.status,
                    date: transactions.date,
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
                        eq(transactions.id, id),
                        or(
                            eq(accounts.userId, auth.userId),
                            eq(creditAccounts.userId, auth.userId),
                            eq(debitAccounts.userId, auth.userId),
                            and(
                                isNull(transactions.accountId),
                                isNull(transactions.creditAccountId),
                                isNull(transactions.debitAccountId),
                                eq(transactions.statusChangedBy, auth.userId),
                            ),
                        ),
                        isNull(transactions.deletedAt),
                    ),
                );

            if (!existingTransaction) {
                return ctx.json({ error: 'Transaction not found.' }, 404);
            }

            // Only reconciled transactions can be unreconciled
            if (existingTransaction.status !== 'reconciled') {
                return ctx.json(
                    {
                        error: 'Only reconciled transactions can be unreconciled.',
                    },
                    400,
                );
            }

            const periodError = await validateDateNotInClosedPeriod(
                existingTransaction.date,
                auth.userId,
            );
            if (periodError) return ctx.json({ error: periodError }, 400);
            const updatedTransaction = await reverseTransactionStatus({
                id,
                date: existingTransaction.date,
                fromStatus: 'reconciled',
                toStatus: 'completed',
                userId: auth.userId,
                notes: `Unreconciled: ${reason}`,
            });
            if (!updatedTransaction) {
                return ctx.json(
                    {
                        error: 'The transaction changed. Read the updated record and retry.',
                    },
                    409,
                );
            }

            return ctx.json({ data: updatedTransaction });
        },
    )
    // Uncomplete a transaction (move from completed back to pending)
    .post(
        '/:id/uncomplete',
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
                reason: z
                    .string()
                    .min(1, 'Reason is required')
                    .max(500, 'Reason must be less than 500 characters'),
            }),
        ),
        async (ctx) => {
            const auth = getAuth(ctx);
            const { id } = ctx.req.valid('param');
            const { reason } = ctx.req.valid('json');

            if (!auth?.userId) {
                return ctx.json({ error: 'Unauthorized.' }, 401);
            }

            // Get the existing transaction to check its status
            const creditAccounts = aliasedTable(accounts, 'creditAccounts');
            const debitAccounts = aliasedTable(accounts, 'debitAccounts');
            const [existingTransaction] = await db
                .select({
                    id: transactions.id,
                    status: transactions.status,
                    date: transactions.date,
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
                        eq(transactions.id, id),
                        or(
                            eq(accounts.userId, auth.userId),
                            eq(creditAccounts.userId, auth.userId),
                            eq(debitAccounts.userId, auth.userId),
                            and(
                                isNull(transactions.accountId),
                                isNull(transactions.creditAccountId),
                                isNull(transactions.debitAccountId),
                                eq(transactions.statusChangedBy, auth.userId),
                            ),
                        ),
                        isNull(transactions.deletedAt),
                    ),
                );

            if (!existingTransaction) {
                return ctx.json({ error: 'Transaction not found.' }, 404);
            }

            // Only completed transactions can be uncompleted
            if (existingTransaction.status !== 'completed') {
                return ctx.json(
                    {
                        error: 'Only completed transactions can be uncompleted.',
                    },
                    400,
                );
            }

            const periodError = await validateDateNotInClosedPeriod(
                existingTransaction.date,
                auth.userId,
            );
            if (periodError) return ctx.json({ error: periodError }, 400);
            const updatedTransaction = await reverseTransactionStatus({
                id,
                date: existingTransaction.date,
                fromStatus: 'completed',
                toStatus: 'pending',
                userId: auth.userId,
                notes: `Uncompleted: ${reason}`,
            });
            if (!updatedTransaction) {
                return ctx.json(
                    {
                        error: 'The transaction changed. Read the updated record and retry.',
                    },
                    409,
                );
            }

            return ctx.json({ data: updatedTransaction });
        },
    );

export default app;
