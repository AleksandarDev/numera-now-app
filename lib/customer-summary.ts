/**
 * Totals for one customer's transactions, for a period and for all time.
 * Pure, with no `@/` imports, so `node --test` can load it.
 *
 * Income and expenses follow the dashboard summary (`/api/summary`):
 * - Drafts and split parents don't count; a split's children carry its amounts.
 * - A double-entry transaction that credits an income account is income, and
 *   one that debits an expense account is an expense. The reverse (a debit to
 *   an income account, a credit to an expense account) is a return and is
 *   subtracted.
 * - Year-closing entries don't count. They debit income accounts and credit
 *   expense accounts to move the result to equity, which isn't a return.
 * - A single-entry transaction, with neither a credit nor a debit account, is
 *   income when its amount is zero or more and an expense when it's negative.
 *
 * The count follows the Transactions list instead: every live transaction,
 * drafts and split parents included, so both pages show the same number.
 *
 * Amounts are integer miliunits, like the database.
 */

export type CustomerSummaryRow = {
    date: Date | string;
    amount: number;
    status: string | null;
    splitType: string | null;
    creditAccountId: string | null;
    debitAccountId: string | null;
    creditAccountClass: string | null;
    debitAccountClass: string | null;
    /** Set on the entries that closing a year writes. */
    closingPeriodId: string | null;
};

export type CustomerTotals = {
    income: number;
    /** A positive number: money paid out, less returns. */
    expenses: number;
    /** Income minus expenses. */
    net: number;
    transactionCount: number;
};

export type CustomerSummary = {
    /** Totals between `from` and `to`, inclusive; all time when both are null. */
    period: CustomerTotals & { from: string | null; to: string | null };
    allTime: CustomerTotals;
    /** The first and last transaction day (`yyyy-MM-dd`, UTC), drafts included. */
    firstDate: string | null;
    lastDate: string | null;
};

const emptyTotals = (): CustomerTotals => ({
    income: 0,
    expenses: 0,
    net: 0,
    transactionCount: 0,
});

/** The UTC day of a transaction, the way the `from`/`to` filters read it. */
export const transactionDay = (date: Date | string) =>
    new Date(date).toISOString().slice(0, 10);

/** How much of a transaction is income and how much is an expense. */
export const classifyCustomerTransaction = (
    row: CustomerSummaryRow,
): { income: number; expenses: number } => {
    if (
        row.status === 'draft' ||
        row.splitType === 'parent' ||
        row.closingPeriodId
    ) {
        return { income: 0, expenses: 0 };
    }

    const isSingleEntry = !row.creditAccountId && !row.debitAccountId;

    let income = 0;
    if (isSingleEntry && row.amount >= 0) income = row.amount;
    else if (row.creditAccountClass === 'income') income = row.amount;
    else if (row.debitAccountClass === 'income') income = -row.amount;

    let expenses = 0;
    if (isSingleEntry && row.amount < 0) expenses = Math.abs(row.amount);
    else if (row.debitAccountClass === 'expense') expenses = row.amount;
    else if (row.creditAccountClass === 'expense') expenses = -row.amount;

    return { income, expenses };
};

const addTo = (
    totals: CustomerTotals,
    flow: { income: number; expenses: number },
) => {
    totals.income += flow.income;
    totals.expenses += flow.expenses;
    totals.net = totals.income - totals.expenses;
    totals.transactionCount += 1;
};

/**
 * Sums a customer's live transactions (deleted ones already left out).
 * `from` and `to` are `yyyy-MM-dd` days, inclusive; either may be null for an
 * open end.
 */
export const summarizeCustomerTransactions = (
    rows: CustomerSummaryRow[],
    range: { from?: string | null; to?: string | null } = {},
): CustomerSummary => {
    const from = range.from ?? null;
    const to = range.to ?? null;
    const period = emptyTotals();
    const allTime = emptyTotals();
    let firstDate: string | null = null;
    let lastDate: string | null = null;

    for (const row of rows) {
        const day = transactionDay(row.date);
        const flow = classifyCustomerTransaction(row);

        addTo(allTime, flow);
        if ((!from || day >= from) && (!to || day <= to)) {
            addTo(period, flow);
        }

        if (!firstDate || day < firstDate) firstDate = day;
        if (!lastDate || day > lastDate) lastDate = day;
    }

    return {
        period: { ...period, from, to },
        allTime,
        firstDate,
        lastDate,
    };
};
