import { UTCDate } from '@date-fns/utc';
import { zValidator } from '@hono/zod-validator';
import { endOfDay, parse, startOfYear } from 'date-fns';
import {
    and,
    eq,
    gte,
    inArray,
    isNull,
    lte,
    ne,
    notExists,
    or,
    sql,
} from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';

import { db } from '@/db/drizzle';
import { accounts, transactions } from '@/db/schema';
import { calculateAccountBalance } from '@/lib/accounting';
import { clerkMiddleware, getAuth } from '@/lib/finance-route-auth';
import {
    findAccountsOutsideReport,
    type ReportExclusionReason,
} from '@/lib/report-coverage';

const hasNoForeignAccounts = (userId: string) =>
    notExists(
        db
            .select({ id: accounts.id })
            .from(accounts)
            .where(
                and(
                    ne(accounts.userId, userId),
                    or(
                        eq(accounts.id, transactions.accountId),
                        eq(accounts.id, transactions.debitAccountId),
                        eq(accounts.id, transactions.creditAccountId),
                    ),
                ),
            ),
    );

type ReportAccountRow = {
    id: string;
    name: string;
    code: string | null;
    accountClass: string | null;
    openingBalance: number | null;
    isOpen: boolean;
    isReadOnly: boolean;
};

export type ExcludedReportAccount = {
    id: string;
    name: string;
    code: string | null;
    reason: ReportExclusionReason;
    transactionCount: number;
};

/**
 * Accounts that have activity in the report range but don't reach the
 * report totals (no class, or not under a top-level group), so the UI can
 * say so instead of silently showing smaller totals.
 */
async function findExcludedAccountsWithActivity({
    userId,
    accounts: userAccounts,
    reportClasses,
    from,
    to,
    includeOpeningBalances,
    includeClosingEntries,
}: {
    userId: string;
    accounts: ReportAccountRow[];
    reportClasses: readonly string[];
    from?: Date;
    to: Date;
    includeOpeningBalances: boolean;
    includeClosingEntries: boolean;
}): Promise<ExcludedReportAccount[]> {
    const candidates = findAccountsOutsideReport(userAccounts, reportClasses);
    if (candidates.length === 0) return [];

    const ids = candidates.map(({ account }) => account.id);
    const rows = await db
        .select({
            id: transactions.id,
            accountId: transactions.accountId,
            debitAccountId: transactions.debitAccountId,
            creditAccountId: transactions.creditAccountId,
        })
        .from(transactions)
        .where(
            and(
                hasNoForeignAccounts(userId),
                or(
                    inArray(transactions.accountId, ids),
                    inArray(transactions.debitAccountId, ids),
                    inArray(transactions.creditAccountId, ids),
                ),
                or(
                    isNull(transactions.splitType),
                    eq(transactions.splitType, 'child'),
                ),
                ne(transactions.status, 'draft'),
                includeClosingEntries
                    ? undefined
                    : isNull(transactions.closingPeriodId),
                isNull(transactions.deletedAt),
                from ? gte(transactions.date, from) : undefined,
                lte(transactions.date, to),
            ),
        );

    const counts = new Map<string, number>();
    for (const row of rows) {
        const touched = new Set(
            [row.accountId, row.debitAccountId, row.creditAccountId].filter(
                (accountId): accountId is string => Boolean(accountId),
            ),
        );
        for (const accountId of touched) {
            counts.set(accountId, (counts.get(accountId) ?? 0) + 1);
        }
    }

    return candidates
        .map(({ account, reason }) => ({
            id: account.id,
            name: account.name,
            code: account.code,
            reason,
            transactionCount: counts.get(account.id) ?? 0,
            hasOpeningBalance: (account.openingBalance ?? 0) !== 0,
        }))
        .filter(
            (account) =>
                account.transactionCount > 0 ||
                (includeOpeningBalances && account.hasOpeningBalance),
        )
        .map(({ hasOpeningBalance: _, ...account }) => account)
        .sort((a, b) => a.name.localeCompare(b.name));
}

const INCOME_STATEMENT_CLASSES = ['income', 'expense'] as const;
const BALANCE_SHEET_CLASSES = ['asset', 'liability', 'equity'] as const;

const app = new Hono()
    .get(
        '/income-statement',
        clerkMiddleware(),
        zValidator(
            'query',
            z.object({
                from: z.string().optional(),
                to: z.string().optional(),
            }),
        ),
        async (ctx) => {
            const auth = getAuth(ctx);
            const { from, to } = ctx.req.valid('query');

            if (!auth?.userId) {
                return ctx.json({ error: 'Unauthorized.' }, 401);
            }

            const startDate = from
                ? parse(from, 'yyyy-MM-dd', new UTCDate())
                : startOfYear(new UTCDate());
            const endDate = to
                ? endOfDay(parse(to, 'yyyy-MM-dd', new UTCDate()))
                : new UTCDate();

            // Load every account so we can also report the ones left out
            const userAccounts = await db
                .select({
                    id: accounts.id,
                    name: accounts.name,
                    code: accounts.code,
                    accountClass: accounts.accountClass,
                    openingBalance: accounts.openingBalance,
                    isOpen: accounts.isOpen,
                    isReadOnly: accounts.isReadOnly,
                })
                .from(accounts)
                .where(eq(accounts.userId, auth.userId));

            // Income and expense accounts make up the report
            const allAccounts = userAccounts.filter(
                (a) =>
                    a.accountClass === 'income' || a.accountClass === 'expense',
            );

            // Get account IDs for non-read-only accounts (these have transactions)
            const nonReadOnlyAccountIds = allAccounts
                .filter((a) => !a.isReadOnly)
                .map((a) => a.id);

            // Get transaction totals for the period, without year-closing
            // entries: they empty these accounts into equity, which would
            // leave a closed year's statement at zero
            const transactionTotals: Record<
                string,
                { debitTotal: number; creditTotal: number }
            > = {};

            if (nonReadOnlyAccountIds.length > 0) {
                // Get debit totals for the period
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
                            hasNoForeignAccounts(auth.userId),
                            inArray(
                                transactions.debitAccountId,
                                nonReadOnlyAccountIds,
                            ),
                            or(
                                isNull(transactions.splitType),
                                eq(transactions.splitType, 'child'),
                            ),
                            ne(transactions.status, 'draft'),
                            isNull(transactions.closingPeriodId),
                            isNull(transactions.deletedAt),
                            gte(transactions.date, startDate),
                            lte(transactions.date, endDate),
                        ),
                    )
                    .groupBy(transactions.debitAccountId);

                // Get credit totals for the period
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
                            hasNoForeignAccounts(auth.userId),
                            inArray(
                                transactions.creditAccountId,
                                nonReadOnlyAccountIds,
                            ),
                            or(
                                isNull(transactions.splitType),
                                eq(transactions.splitType, 'child'),
                            ),
                            ne(transactions.status, 'draft'),
                            isNull(transactions.closingPeriodId),
                            isNull(transactions.deletedAt),
                            gte(transactions.date, startDate),
                            lte(transactions.date, endDate),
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

            // Calculate balances for each account
            const accountBalances: Record<string, number> = {};

            for (const account of allAccounts) {
                if (account.isReadOnly || !account.accountClass) continue;

                const totals = transactionTotals[account.id] || {
                    debitTotal: 0,
                    creditTotal: 0,
                };

                // Calculate balance based on account class
                // Note: For income statement, we're looking at the activity during the period
                // not including opening balance since it's a period report
                accountBalances[account.id] = calculateAccountBalance(
                    account.accountClass,
                    totals.debitTotal,
                    totals.creditTotal,
                    0, // Don't include opening balance for period reports
                );
            }

            // Calculate balances for read-only accounts (sum of children)
            const readOnlyAccounts = allAccounts
                .filter((a) => a.isReadOnly && a.code)
                .sort((a, b) => (b.code?.length ?? 0) - (a.code?.length ?? 0));

            for (const account of readOnlyAccounts) {
                const parentCode = account.code;
                if (!parentCode) continue;
                let childrenSum = 0;

                // Find only direct children
                for (const otherAccount of allAccounts) {
                    if (
                        otherAccount.code?.startsWith(parentCode) &&
                        otherAccount.code.length === parentCode.length + 1 &&
                        accountBalances[otherAccount.id] !== undefined
                    ) {
                        childrenSum += accountBalances[otherAccount.id];
                    }
                }

                accountBalances[account.id] = childrenSum;
            }

            // Separate income and expense accounts - only readonly accounts for hierarchy display
            const incomeAccounts = allAccounts
                .filter(
                    (a) =>
                        a.accountClass === 'income' && a.isOpen && a.isReadOnly,
                )
                .map((a) => ({
                    id: a.id,
                    name: a.name,
                    code: a.code,
                    balance: accountBalances[a.id] || 0,
                    isReadOnly: a.isReadOnly,
                }))
                .sort((a, b) => (a.code || '').localeCompare(b.code || ''));

            const expenseAccounts = allAccounts
                .filter(
                    (a) =>
                        a.accountClass === 'expense' &&
                        a.isOpen &&
                        a.isReadOnly,
                )
                .map((a) => ({
                    id: a.id,
                    name: a.name,
                    code: a.code,
                    balance: accountBalances[a.id] || 0,
                    isReadOnly: a.isReadOnly,
                }))
                .sort((a, b) => (a.code || '').localeCompare(b.code || ''));

            // Calculate totals - only sum top-level parent accounts (code length 1)
            // to avoid double-counting since readonly accounts contain sums of their children
            // For income accounts (credit normal), positive balance means income
            const totalIncome = incomeAccounts
                .filter((account) => account.code?.length === 1)
                .reduce((sum, account) => sum + account.balance, 0);

            // For expense accounts (debit normal), positive balance means expense
            const totalExpenses = expenseAccounts
                .filter((account) => account.code?.length === 1)
                .reduce((sum, account) => sum + account.balance, 0);

            // Net income = Income - Expenses
            const netIncome = totalIncome - totalExpenses;

            const excludedAccounts = await findExcludedAccountsWithActivity({
                userId: auth.userId,
                accounts: userAccounts,
                reportClasses: INCOME_STATEMENT_CLASSES,
                from: startDate,
                to: endDate,
                includeOpeningBalances: false,
                includeClosingEntries: false,
            });

            return ctx.json({
                data: {
                    startDate: startDate.toISOString(),
                    endDate: endDate.toISOString(),
                    incomeAccounts,
                    expenseAccounts,
                    totalIncome,
                    totalExpenses,
                    netIncome,
                    excludedAccounts,
                },
            });
        },
    )
    .get(
        '/balance-sheet',
        clerkMiddleware(),
        zValidator(
            'query',
            z.object({
                asOf: z.string().optional(),
            }),
        ),
        async (ctx) => {
            const auth = getAuth(ctx);
            const { asOf } = ctx.req.valid('query');

            if (!auth?.userId) {
                return ctx.json({ error: 'Unauthorized.' }, 401);
            }

            const asOfDate = asOf
                ? endOfDay(parse(asOf, 'yyyy-MM-dd', new UTCDate()))
                : new UTCDate();

            // Load every account so we can also report the ones left out
            const userAccounts = await db
                .select({
                    id: accounts.id,
                    name: accounts.name,
                    code: accounts.code,
                    accountClass: accounts.accountClass,
                    openingBalance: accounts.openingBalance,
                    isOpen: accounts.isOpen,
                    isReadOnly: accounts.isReadOnly,
                })
                .from(accounts)
                .where(eq(accounts.userId, auth.userId));

            // Asset, liability and equity accounts make up the report
            const allAccounts = userAccounts.filter(
                (a) =>
                    a.accountClass === 'asset' ||
                    a.accountClass === 'liability' ||
                    a.accountClass === 'equity',
            );

            // Get account IDs for non-read-only accounts (these have transactions)
            const nonReadOnlyAccountIds = allAccounts
                .filter((a) => !a.isReadOnly)
                .map((a) => a.id);

            // Get transaction totals up to the as-of date
            const transactionTotals: Record<
                string,
                { debitTotal: number; creditTotal: number }
            > = {};

            if (nonReadOnlyAccountIds.length > 0) {
                // Get debit totals up to as-of date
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
                            hasNoForeignAccounts(auth.userId),
                            inArray(
                                transactions.debitAccountId,
                                nonReadOnlyAccountIds,
                            ),
                            or(
                                isNull(transactions.splitType),
                                eq(transactions.splitType, 'child'),
                            ),
                            ne(transactions.status, 'draft'),
                            isNull(transactions.deletedAt),
                            lte(transactions.date, asOfDate),
                        ),
                    )
                    .groupBy(transactions.debitAccountId);

                // Get credit totals up to as-of date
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
                            hasNoForeignAccounts(auth.userId),
                            inArray(
                                transactions.creditAccountId,
                                nonReadOnlyAccountIds,
                            ),
                            or(
                                isNull(transactions.splitType),
                                eq(transactions.splitType, 'child'),
                            ),
                            ne(transactions.status, 'draft'),
                            isNull(transactions.deletedAt),
                            lte(transactions.date, asOfDate),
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

            // Calculate balances for each account
            const accountBalances: Record<string, number> = {};

            for (const account of allAccounts) {
                if (account.isReadOnly || !account.accountClass) continue;

                const totals = transactionTotals[account.id] || {
                    debitTotal: 0,
                    creditTotal: 0,
                };

                // Calculate balance including opening balance for balance sheet accounts
                accountBalances[account.id] = calculateAccountBalance(
                    account.accountClass,
                    totals.debitTotal,
                    totals.creditTotal,
                    account.openingBalance || 0,
                );
            }

            // Calculate balances for read-only accounts (sum of children)
            const readOnlyAccounts = allAccounts
                .filter((a) => a.isReadOnly && a.code)
                .sort((a, b) => (b.code?.length ?? 0) - (a.code?.length ?? 0));

            for (const account of readOnlyAccounts) {
                const parentCode = account.code;
                if (!parentCode) continue;
                let childrenSum = 0;

                // Find only direct children
                for (const otherAccount of allAccounts) {
                    if (
                        otherAccount.code?.startsWith(parentCode) &&
                        otherAccount.code.length === parentCode.length + 1 &&
                        accountBalances[otherAccount.id] !== undefined
                    ) {
                        childrenSum += accountBalances[otherAccount.id];
                    }
                }

                accountBalances[account.id] = childrenSum;
            }

            // Separate accounts by class - only readonly accounts for hierarchy display
            const assetAccounts = allAccounts
                .filter(
                    (a) =>
                        a.accountClass === 'asset' && a.isOpen && a.isReadOnly,
                )
                .map((a) => ({
                    id: a.id,
                    name: a.name,
                    code: a.code,
                    balance: accountBalances[a.id] || 0,
                    isReadOnly: a.isReadOnly,
                }))
                .sort((a, b) => (a.code || '').localeCompare(b.code || ''));

            const liabilityAccounts = allAccounts
                .filter(
                    (a) =>
                        a.accountClass === 'liability' &&
                        a.isOpen &&
                        a.isReadOnly,
                )
                .map((a) => ({
                    id: a.id,
                    name: a.name,
                    code: a.code,
                    balance: accountBalances[a.id] || 0,
                    isReadOnly: a.isReadOnly,
                }))
                .sort((a, b) => (a.code || '').localeCompare(b.code || ''));

            const equityAccounts = allAccounts
                .filter(
                    (a) =>
                        a.accountClass === 'equity' && a.isOpen && a.isReadOnly,
                )
                .map((a) => ({
                    id: a.id,
                    name: a.name,
                    code: a.code,
                    balance: accountBalances[a.id] || 0,
                    isReadOnly: a.isReadOnly,
                }))
                .sort((a, b) => (a.code || '').localeCompare(b.code || ''));

            // Calculate totals - only sum top-level parent accounts (code length 1)
            const totalAssets = assetAccounts
                .filter((account) => account.code?.length === 1)
                .reduce((sum, account) => sum + account.balance, 0);

            const totalLiabilities = liabilityAccounts
                .filter((account) => account.code?.length === 1)
                .reduce((sum, account) => sum + account.balance, 0);

            const totalEquity = equityAccounts
                .filter((account) => account.code?.length === 1)
                .reduce((sum, account) => sum + account.balance, 0);

            // Validate accounting equation: Assets = Liabilities + Equity
            const liabilitiesAndEquity = totalLiabilities + totalEquity;
            const difference = totalAssets - liabilitiesAndEquity;
            // Allow for small rounding errors (< 1 cent = 10 miliunits)
            const isBalanced = Math.abs(difference) < 10;

            const excludedAccounts = await findExcludedAccountsWithActivity({
                userId: auth.userId,
                accounts: userAccounts,
                reportClasses: BALANCE_SHEET_CLASSES,
                to: asOfDate,
                includeOpeningBalances: true,
                includeClosingEntries: true,
            });

            return ctx.json({
                data: {
                    asOfDate: asOfDate.toISOString(),
                    assetAccounts,
                    liabilityAccounts,
                    equityAccounts,
                    totalAssets,
                    totalLiabilities,
                    totalEquity,
                    liabilitiesAndEquity,
                    isBalanced,
                    difference,
                    excludedAccounts,
                },
            });
        },
    );

export default app;
