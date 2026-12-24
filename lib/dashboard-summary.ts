/**
 * Dashboard summary math: income and expenses per month, and the cash
 * position over a period. Income and expenses follow
 * `classifyCustomerTransaction` (the rules `/api/summary` documents); cash
 * balances follow the account ledger, so the Cash card agrees with
 * "Balance on {to}" there.
 *
 * Pure, with relative `.ts` imports only, so `node --test` can load it.
 * Amounts are integer miliunits throughout; months are `yyyy-MM` in UTC.
 */

import {
    type CustomerSummaryRow,
    classifyCustomerTransaction,
    transactionDay,
} from './customer-summary.ts';
import {
    getBalanceChange,
    getNormalBalance,
    getPosting,
    type NormalBalance,
    type PostingSource,
} from './ledger.ts';

export type SummaryDay = {
    /** `yyyy-MM-dd`, UTC. */
    date: string;
    income: number;
    /** Positive: money paid out, less returns. */
    expenses: number;
};

export type SummaryMonth = {
    /** `yyyy-MM`, UTC. */
    month: string;
    income: number;
    expenses: number;
    /** Income minus expenses. */
    net: number;
};

export type SummaryTotals = {
    income: number;
    expenses: number;
    net: number;
    /** Days with any income or expenses, in date order. */
    days: SummaryDay[];
};

/** Every month from `from`'s to `to`'s (`yyyy-MM-dd` or `yyyy-MM`), inclusive. */
export function listMonths(from: string, to: string): string[] {
    const [fromYear, fromMonth] = from.split('-').map(Number);
    const [toYear, toMonth] = to.split('-').map(Number);
    if (
        [fromYear, fromMonth, toYear, toMonth].some(
            (value) => !Number.isInteger(value),
        )
    ) {
        return [];
    }

    const months: string[] = [];
    let year = fromYear;
    let month = fromMonth;
    while (year < toYear || (year === toYear && month <= toMonth)) {
        months.push(`${year}-${String(month).padStart(2, '0')}`);
        month += 1;
        if (month > 12) {
            month = 1;
            year += 1;
        }
    }
    return months;
}

/**
 * Income, expenses and net for a set of transactions, in all and per day.
 * Drafts, split parents (a split's children carry it) and year-closing
 * entries don't count.
 */
export function summarizeTransactions(
    rows: CustomerSummaryRow[],
): SummaryTotals {
    const byDay = new Map<string, SummaryDay>();
    let income = 0;
    let expenses = 0;

    for (const row of rows) {
        const amounts = classifyCustomerTransaction(row);
        if (amounts.income === 0 && amounts.expenses === 0) continue;
        income += amounts.income;
        expenses += amounts.expenses;

        const date = transactionDay(row.date);
        const day = byDay.get(date) ?? { date, income: 0, expenses: 0 };
        day.income += amounts.income;
        day.expenses += amounts.expenses;
        byDay.set(date, day);
    }

    return {
        income,
        expenses,
        net: income - expenses,
        days: [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date)),
    };
}

/**
 * Days added up by month, with every month of the period present (zero when
 * quiet), so a chart has one bar group per month. Days outside the period
 * are left out.
 */
export function bucketMonths(
    days: Pick<SummaryDay, 'date' | 'income' | 'expenses'>[],
    from: string,
    to: string,
): SummaryMonth[] {
    const months = new Map(
        listMonths(from, to).map((month) => [
            month,
            { month, income: 0, expenses: 0, net: 0 },
        ]),
    );

    for (const day of days) {
        const month = months.get(day.date.slice(0, 7));
        if (!month) continue;
        month.income += day.income;
        month.expenses += day.expenses;
    }

    return [...months.values()].map((month) => ({
        ...month,
        net: month.income - month.expenses,
    }));
}

// Cash

export type CashAccountCandidate = {
    id: string;
    code: string | null;
    accountClass: string | null;
    isOpen: boolean;
    isReadOnly: boolean;
    systemRole: string | null;
    openingBalance: number;
};

export type CashAccount = {
    id: string;
    openingBalance: number;
    normalBalance: NormalBalance;
};

const toCashAccount = (account: CashAccountCandidate): CashAccount => ({
    id: account.id,
    openingBalance: account.openingBalance,
    normalBalance: getNormalBalance(account.accountClass),
});

/**
 * The accounts whose balances make up "Cash".
 *
 * - With `accountId`: that account, or for a group (read-only) account its
 *   open sub-accounts (codes that start with the group's code).
 * - Without: every open asset account. In single-entry mode accounts often
 *   have no class, and every account holds money, so those count too.
 *
 * Group accounts carry no postings and system accounts (P&L, retained
 * earnings) aren't money, so neither counts.
 */
export function selectCashAccounts(
    accounts: CashAccountCandidate[],
    options: { accountId?: string | null; doubleEntryMode: boolean },
): CashAccount[] {
    const postable = (account: CashAccountCandidate) =>
        account.isOpen && !account.isReadOnly && !account.systemRole;

    if (options.accountId) {
        const chosen = accounts.find(
            (account) => account.id === options.accountId,
        );
        if (!chosen) return [];
        if (!chosen.isReadOnly) return [toCashAccount(chosen)];
        const prefix = chosen.code;
        if (!prefix) return [];
        return accounts
            .filter(
                (account) =>
                    postable(account) &&
                    account.id !== chosen.id &&
                    account.code?.startsWith(prefix),
            )
            .map(toCashAccount);
    }

    return accounts
        .filter(
            (account) =>
                postable(account) &&
                (account.accountClass === 'asset' ||
                    (!account.accountClass && !options.doubleEntryMode)),
        )
        .map(toCashAccount);
}

/**
 * Posting totals for the cash accounts, grouped by month: `month` is the
 * month the postings fall in, or `before` for everything before the period.
 * Several transactions may be added up into one row, since postings are
 * linear in the amount.
 */
export type CashPostingRow = PostingSource & {
    month: string;
};

export type CashSeries = {
    /** The balance carried into the period. */
    opening: number;
    /** The balance at the end of the period. */
    closing: number;
    /** The closing balance of every month of the period. */
    months: { month: string; closing: number }[];
};

const changeFor = (accounts: CashAccount[], row: PostingSource) => {
    let change = 0;
    for (const account of accounts) {
        change += getBalanceChange(
            getPosting(row, account.id),
            account.normalBalance,
        );
    }
    return change;
};

/**
 * The cash balance going into the period, at the end of each month and at
 * the end of the period. A transfer between two cash accounts cancels out.
 */
export function buildCashSeries({
    accounts,
    rows,
    months,
}: {
    accounts: CashAccount[];
    rows: CashPostingRow[];
    /** Every month of the period, in order (see `listMonths`). */
    months: string[];
}): CashSeries {
    let opening = accounts.reduce(
        (sum, account) => sum + account.openingBalance,
        0,
    );
    const changeByMonth = new Map<string, number>();

    for (const row of rows) {
        const change = changeFor(accounts, row);
        if (row.month === 'before') {
            opening += change;
        } else {
            changeByMonth.set(
                row.month,
                (changeByMonth.get(row.month) ?? 0) + change,
            );
        }
    }

    let balance = opening;
    const series = months.map((month) => {
        balance += changeByMonth.get(month) ?? 0;
        return { month, closing: balance };
    });

    return { opening, closing: balance, months: series };
}
