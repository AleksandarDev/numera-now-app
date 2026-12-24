import { UTCDate } from '@date-fns/utc';
import { clerkMiddleware, getAuth } from '@hono/clerk-auth';
import { zValidator } from '@hono/zod-validator';
import {
    differenceInDays,
    endOfDay,
    parse,
    startOfYear,
    subDays,
} from 'date-fns';
import {
    aliasedTable,
    and,
    desc,
    eq,
    gte,
    inArray,
    isNull,
    lt,
    lte,
    ne,
    or,
    type SQL,
    sql,
} from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import { db } from '@/db/drizzle';
import {
    accounts,
    settings,
    tags,
    transactions,
    transactionTags,
} from '@/db/schema';
import {
    bucketMonths,
    buildCashSeries,
    type CashPostingRow,
    listMonths,
    selectCashAccounts,
    summarizeTransactions,
} from '@/lib/dashboard-summary';
import { calculatePercentageChange, fillMissingDays } from '@/lib/utils';

const creditAccounts = aliasedTable(accounts, 'creditAccounts');
const debitAccounts = aliasedTable(accounts, 'debitAccounts');

/** `yyyy-MM-dd` of a UTC date. */
const toDay = (date: Date) => date.toISOString().slice(0, 10);

const app = new Hono().get(
    '/',
    clerkMiddleware(),
    zValidator(
        'query',
        z.object({
            from: z.string().optional(),
            to: z.string().optional(),
            accountId: z.string().optional(),
        }),
    ),
    async (ctx) => {
        const auth = getAuth(ctx);
        const { from, to, accountId } = ctx.req.valid('query');

        if (!auth?.userId) {
            return ctx.json({ error: 'Unauthorized.' }, 401);
        }
        const userId = auth.userId;

        const startDate = from
            ? parse(from, 'yyyy-MM-dd', new UTCDate())
            : startOfYear(new UTCDate());
        const endDate = to
            ? endOfDay(parse(to, 'yyyy-MM-dd', new UTCDate()))
            : new UTCDate();

        const periodLength = differenceInDays(endDate, startDate) + 1;
        const lastPeriodStart = subDays(startDate, periodLength);
        const lastPeriodEnd = subDays(endDate, periodLength);

        // The transactions the summary reads: the user's, through the chosen
        // account when there is one, live, not drafts, not split parents
        // (their children carry the amounts), and not year-closing entries
        // (they move the result to equity). Cash is a balance, so it has its
        // own filter and does include closing entries.
        const summaryFilter = (rangeStart: Date, rangeEnd: Date): SQL =>
            and(
                accountId
                    ? or(
                          eq(transactions.accountId, accountId),
                          eq(transactions.creditAccountId, accountId),
                          eq(transactions.debitAccountId, accountId),
                      )
                    : undefined,
                or(
                    eq(accounts.userId, userId),
                    eq(creditAccounts.userId, userId),
                    eq(debitAccounts.userId, userId),
                ),
                or(
                    isNull(transactions.splitType),
                    eq(transactions.splitType, 'child'),
                ),
                ne(transactions.status, 'draft'),
                isNull(transactions.closingPeriodId),
                isNull(transactions.deletedAt),
                gte(transactions.date, rangeStart),
                lte(transactions.date, rangeEnd),
            ) as SQL;

        // Income and expenses are classified in one place
        // (`summarizeTransactions`), so the cards, the daily chart and the
        // monthly bars always add up to the same totals.
        const fetchSummaryRows = (rangeStart: Date, rangeEnd: Date) =>
            db
                .select({
                    date: transactions.date,
                    amount: transactions.amount,
                    status: transactions.status,
                    splitType: transactions.splitType,
                    creditAccountId: transactions.creditAccountId,
                    debitAccountId: transactions.debitAccountId,
                    creditAccountClass: creditAccounts.accountClass,
                    debitAccountClass: debitAccounts.accountClass,
                    closingPeriodId: transactions.closingPeriodId,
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
                .where(summaryFilter(rangeStart, rangeEnd));

        // Spending per tag, by the same rule as expenses: a single-entry
        // payment, a debit to an expense account, less credits back to one.
        const tagExpenses = sql<number>`
            SUM(
                CASE
                    WHEN ${transactions.creditAccountId} IS NULL
                        AND ${transactions.debitAccountId} IS NULL
                        AND ${transactions.amount} < 0
                    THEN -${transactions.amount}
                    WHEN ${debitAccounts.accountClass} = 'expense'
                    THEN ${transactions.amount}
                    WHEN ${creditAccounts.accountClass} = 'expense'
                    THEN -${transactions.amount}
                    ELSE 0
                END
            )
        `;

        const [currentRows, lastRows, tagData, userAccounts, userSettings] =
            await Promise.all([
                fetchSummaryRows(startDate, endDate),
                fetchSummaryRows(lastPeriodStart, lastPeriodEnd),
                db
                    .select({
                        name: tags.name,
                        value: tagExpenses.mapWith(Number),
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
                    .innerJoin(
                        transactionTags,
                        eq(transactions.id, transactionTags.transactionId),
                    )
                    .innerJoin(tags, eq(transactionTags.tagId, tags.id))
                    .where(summaryFilter(startDate, endDate))
                    .groupBy(tags.name)
                    .having(sql`${tagExpenses} > 0`)
                    .orderBy(desc(tagExpenses)),
                db
                    .select({
                        id: accounts.id,
                        code: accounts.code,
                        accountClass: accounts.accountClass,
                        isOpen: accounts.isOpen,
                        isReadOnly: accounts.isReadOnly,
                        systemRole: accounts.systemRole,
                        openingBalance: accounts.openingBalance,
                    })
                    .from(accounts)
                    .where(eq(accounts.userId, userId)),
                db
                    .select({ doubleEntryMode: settings.doubleEntryMode })
                    .from(settings)
                    .where(eq(settings.userId, userId)),
            ]);

        const current = summarizeTransactions(currentRows);
        const last = summarizeTransactions(lastRows);
        const months = listMonths(toDay(startDate), toDay(endDate));

        // Cash: the cash accounts' balances, the ledger's way (drafts
        // included, like "Balance on {to}" there).
        const cashAccounts = selectCashAccounts(userAccounts, {
            accountId,
            doubleEntryMode: userSettings[0]?.doubleEntryMode ?? false,
        });
        const cashIds = cashAccounts.map((account) => account.id);
        let cashRows: CashPostingRow[] = [];
        if (cashIds.length > 0) {
            const touchesCash = and(
                or(
                    inArray(transactions.accountId, cashIds),
                    inArray(transactions.creditAccountId, cashIds),
                    inArray(transactions.debitAccountId, cashIds),
                ),
                or(
                    isNull(transactions.splitType),
                    eq(transactions.splitType, 'child'),
                ),
                isNull(transactions.deletedAt),
            );
            const postingColumns = {
                accountId: transactions.accountId,
                creditAccountId: transactions.creditAccountId,
                debitAccountId: transactions.debitAccountId,
                amount: sql<number>`SUM(${transactions.amount})`.mapWith(
                    Number,
                ),
            };
            const monthOf = sql<string>`to_char(${transactions.date}, 'YYYY-MM')`;
            const [before, during] = await Promise.all([
                db
                    .select(postingColumns)
                    .from(transactions)
                    .where(and(touchesCash, lt(transactions.date, startDate)))
                    .groupBy(
                        transactions.accountId,
                        transactions.creditAccountId,
                        transactions.debitAccountId,
                    ),
                db
                    .select({ ...postingColumns, month: monthOf })
                    .from(transactions)
                    .where(
                        and(
                            touchesCash,
                            gte(transactions.date, startDate),
                            lte(transactions.date, endDate),
                        ),
                    )
                    .groupBy(
                        monthOf,
                        transactions.accountId,
                        transactions.creditAccountId,
                        transactions.debitAccountId,
                    ),
            ]);
            cashRows = [
                ...before.map((row) => ({ ...row, month: 'before' })),
                ...during,
            ];
        }
        const cash = buildCashSeries({
            accounts: cashAccounts,
            rows: cashRows,
            months,
        });
        const cashByMonth = new Map(
            cash.months.map((month) => [month.month, month.closing]),
        );

        const topTags = tagData.slice(0, 3);
        const otherTags = tagData.slice(3);
        const finalTags = [...topTags];
        if (otherTags.length > 0) {
            finalTags.push({
                name: 'Other',
                value: otherTags.reduce((sum, tag) => sum + tag.value, 0),
            });
        }

        const days = fillMissingDays(
            current.days.map((day) => ({
                date: parse(day.date, 'yyyy-MM-dd', new UTCDate()),
                income: day.income,
                expenses: day.expenses,
            })),
            startDate,
            endDate,
        );

        return ctx.json({
            data: {
                incomeAmount: current.income,
                incomeChange: calculatePercentageChange(
                    current.income,
                    last.income,
                ),
                // A positive amount: money paid out, less returns.
                expensesAmount: current.expenses,
                expensesChange: calculatePercentageChange(
                    current.expenses,
                    last.expenses,
                ),
                netAmount: current.net,
                netChange: calculatePercentageChange(current.net, last.net),
                lastNetAmount: last.net,
                /** The cash balance at the end of the period. */
                cashAmount: cash.closing,
                /** The cash balance going into the period. */
                cashOpening: cash.opening,
                /** Which accounts Cash adds up: one chosen, or every asset account. */
                cashAccountCount: cashAccounts.length,
                tags: finalTags,
                days,
                months: bucketMonths(
                    current.days,
                    toDay(startDate),
                    toDay(endDate),
                ).map((month) => ({
                    ...month,
                    cash: cashByMonth.get(month.month) ?? cash.closing,
                })),
            },
        });
    },
);

export default app;
