import { aliasedTable, and, eq, isNull, ne, or, sql } from 'drizzle-orm';
import { db } from '@/db/drizzle';
import { accounts, openFinancesSettings, transactions } from '@/db/schema';
import {
    buildOpenFinancesPayload,
    type MetricKey,
    type OpenFinancesPayload,
} from '@/features/open-finances/open-finances';
import { convertAmountFromMiliunits, formatCurrency } from '@/lib/utils';

export async function getOpenFinancesSettings(userId: string) {
    const [settings] = await db
        .select()
        .from(openFinancesSettings)
        .where(eq(openFinancesSettings.userId, userId));
    return settings ?? null;
}

/** Revenue, expenses and profit over all time, and the current balance. */
async function calculateOpenFinancesValues(
    userId: string,
): Promise<Record<MetricKey, number>> {
    const creditAccounts = aliasedTable(accounts, 'creditAccounts');
    const debitAccounts = aliasedTable(accounts, 'debitAccounts');

    const [financialData] = await db
        .select({
            revenue: sql`
                SUM(
                    CASE
                        -- Legacy transactions with amount >= 0
                        WHEN ${transactions.creditAccountId} IS NULL
                            AND ${transactions.debitAccountId} IS NULL
                            AND ${transactions.amount} >= 0
                        THEN ${transactions.amount}
                        -- Credits to income accounts
                        WHEN ${creditAccounts.accountClass} = 'income'
                        THEN ${transactions.amount}
                        -- Debits to income accounts (returns) count as negative
                        WHEN ${debitAccounts.accountClass} = 'income'
                        THEN -${transactions.amount}
                        ELSE 0
                    END
                )
            `.mapWith(Number),
            expenses: sql`
                SUM(
                    CASE
                        -- Legacy transactions with amount < 0
                        WHEN ${transactions.creditAccountId} IS NULL
                            AND ${transactions.debitAccountId} IS NULL
                            AND ${transactions.amount} < 0
                        THEN ${transactions.amount}
                        -- Debits to expense accounts
                        WHEN ${debitAccounts.accountClass} = 'expense'
                        THEN ${transactions.amount}
                        -- Credits to expense accounts (returns) count as negative
                        WHEN ${creditAccounts.accountClass} = 'expense'
                        THEN -${transactions.amount}
                        ELSE 0
                    END
                )
            `.mapWith(Number),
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
                or(
                    eq(accounts.userId, userId),
                    eq(creditAccounts.userId, userId),
                    eq(debitAccounts.userId, userId),
                ),
                or(
                    isNull(transactions.splitType),
                    eq(transactions.splitType, 'child'),
                ),
                ne(transactions.status, 'draft'), // Exclude draft transactions
                // Year-closing entries move the result to equity; only the
                // balance below includes them
                isNull(transactions.closingPeriodId),
                isNull(transactions.deletedAt),
            ),
        );

    // Convert from milliunits to units
    const revenue = convertAmountFromMiliunits(financialData?.revenue || 0);
    const expenses = Math.abs(
        convertAmountFromMiliunits(financialData?.expenses || 0),
    ); // Make expenses positive for display
    const profit = revenue - expenses;

    // Calculate balance (sum of all asset accounts minus liabilities)
    const balanceDataResult = await db
        .select({
            balance: sql`
                SUM(
                    CASE
                        WHEN ${accounts.accountClass} = 'asset'
                        THEN ${accounts.openingBalance}
                        WHEN ${accounts.accountClass} = 'liability'
                        THEN -${accounts.openingBalance}
                        ELSE 0
                    END
                )
            `.mapWith(Number),
            transactionBalance: sql`
                SUM(
                    CASE
                        -- For asset accounts: credits decrease, debits increase
                        WHEN ${creditAccounts.accountClass} = 'asset'
                        THEN -${transactions.amount}
                        WHEN ${debitAccounts.accountClass} = 'asset'
                        THEN ${transactions.amount}
                        -- For liability accounts: credits increase, debits decrease
                        WHEN ${creditAccounts.accountClass} = 'liability'
                        THEN ${transactions.amount}
                        WHEN ${debitAccounts.accountClass} = 'liability'
                        THEN -${transactions.amount}
                        ELSE 0
                    END
                )
            `.mapWith(Number),
        })
        .from(accounts)
        .leftJoin(
            transactions,
            and(
                or(
                    eq(transactions.creditAccountId, accounts.id),
                    eq(transactions.debitAccountId, accounts.id),
                ),
                or(
                    isNull(transactions.splitType),
                    eq(transactions.splitType, 'child'),
                ),
                ne(transactions.status, 'draft'),
                isNull(transactions.deletedAt),
            ),
        )
        .leftJoin(
            creditAccounts,
            eq(transactions.creditAccountId, creditAccounts.id),
        )
        .leftJoin(
            debitAccounts,
            eq(transactions.debitAccountId, debitAccounts.id),
        )
        .where(eq(accounts.userId, userId));

    const balanceData = balanceDataResult[0] as
        | { balance: number; transactionBalance: number }
        | undefined;
    // Convert from milliunits to units
    const balance = convertAmountFromMiliunits(
        (balanceData?.balance || 0) + (balanceData?.transactionBalance || 0),
    );

    return { revenue, expenses, profit, balance };
}

/**
 * The public page's data. With `preview`, it's returned even while the
 * page is off and includes the metrics that aren't shared, for the
 * settings preview; otherwise it's null unless the page is on.
 */
export async function getOpenFinancesPayload(
    userId: string,
    { preview = false }: { preview?: boolean } = {},
): Promise<OpenFinancesPayload | null> {
    const settings = await getOpenFinancesSettings(userId);
    if (!preview && !settings?.isEnabled) return null;

    const values = await calculateOpenFinancesValues(userId);

    return buildOpenFinancesPayload({
        settings: settings ?? {
            pageTitle: null,
            pageDescription: null,
            exposedMetrics: null,
            allowEmbedding: true,
        },
        values,
        asOf: new Date(),
        formatValue: (value) => formatCurrency(value),
        includeHidden: preview,
    });
}
