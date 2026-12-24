/**
 * Year closing math: what each income and expense account earned or cost in a
 * period, and the entries that bring those accounts back to zero. The preview
 * and the closing entries both come from here, so they can't disagree.
 *
 * Income and expenses follow `classifyCustomerTransaction`, like the
 * dashboard and the customer page:
 * - Drafts don't count.
 * - A credit to an income or expense account adds to the result and a debit
 *   takes from it, so a return is subtracted.
 * - A single-entry transaction, with neither a credit nor a debit account,
 *   carries its own sign: money in is positive, money out negative.
 *
 * Pure, with no `@/` imports, so `node --test` can load it. Amounts are
 * integer miliunits.
 */

/** One transaction as it touches one income or expense account. */
export type ClosingRow = {
    transactionId: string;
    status: string;
    amount: number;
    /** The transaction's own account references. */
    singleAccountId: string | null;
    creditAccountId: string | null;
    debitAccountId: string | null;
    /** The income or expense account this row is about. */
    accountId: string;
    accountName: string;
    accountCode: string | null;
    accountClass: string | null;
    accountType: string;
};

export type ClosingAccount = Pick<
    ClosingRow,
    'accountId' | 'accountName' | 'accountCode' | 'accountClass' | 'accountType'
> & {
    /**
     * Income earned, or expenses paid, less returns. Negative when there were
     * more returns than anything else.
     */
    balance: number;
};

export type ClosingSummary = {
    /** Accounts with a balance to close; the rest are left out. */
    incomeAccounts: ClosingAccount[];
    expenseAccounts: ClosingAccount[];
    totalIncome: number;
    /** A positive number: money paid out, less returns. */
    totalExpenses: number;
    /** Income minus expenses: positive is a profit, negative a loss. */
    netResult: number;
    /** Draft transactions left out of all of the above. */
    draftCount: number;
};

export type ClosingEntry = {
    payee: string;
    /** What the entry does: close one account, or move the net result. */
    kind: 'account' | 'net-result' | 'retained-earnings';
    amount: number;
    accountId: string | null;
    creditAccountId: string | null;
    debitAccountId: string | null;
};

/** What a transaction adds to the period's result through one account. */
const getResultChange = (row: ClosingRow): number => {
    if (!row.creditAccountId && !row.debitAccountId) {
        return row.singleAccountId === row.accountId ? row.amount : 0;
    }
    const credit = row.creditAccountId === row.accountId ? row.amount : 0;
    const debit = row.debitAccountId === row.accountId ? row.amount : 0;
    return credit - debit;
};

const sumBalances = (accounts: ClosingAccount[]) =>
    accounts.reduce((total, account) => total + account.balance, 0);

/**
 * The balance of every income and expense account in the rows. Split parents
 * and deleted transactions must already be left out.
 */
export const summarizeClosing = (rows: ClosingRow[]): ClosingSummary => {
    const accounts = new Map<string, ClosingAccount>();
    const drafts = new Set<string>();

    for (const row of rows) {
        if (row.accountClass !== 'income' && row.accountClass !== 'expense') {
            continue;
        }
        if (row.status === 'draft') {
            drafts.add(row.transactionId);
            continue;
        }

        const account = accounts.get(row.accountId) ?? {
            accountId: row.accountId,
            accountName: row.accountName,
            accountCode: row.accountCode,
            accountClass: row.accountClass,
            accountType: row.accountType,
            balance: 0,
        };
        const change = getResultChange(row);
        account.balance += row.accountClass === 'income' ? change : -change;
        accounts.set(row.accountId, account);
    }

    const open = [...accounts.values()].filter(({ balance }) => balance !== 0);
    const incomeAccounts = open.filter(
        ({ accountClass }) => accountClass === 'income',
    );
    const expenseAccounts = open.filter(
        ({ accountClass }) => accountClass === 'expense',
    );
    const totalIncome = sumBalances(incomeAccounts);
    const totalExpenses = sumBalances(expenseAccounts);

    return {
        incomeAccounts,
        expenseAccounts,
        totalIncome,
        totalExpenses,
        netResult: totalIncome - totalExpenses,
        draftCount: drafts.size,
    };
};

/**
 * Moves a result from one account to another: a profit debits `from` and
 * credits `to`, a loss goes the other way around. The amount is never
 * negative, as in every double entry.
 */
const moveResult = (result: number, from: string, to: string) => ({
    amount: Math.abs(result),
    accountId: null,
    debitAccountId: result > 0 ? from : to,
    creditAccountId: result > 0 ? to : from,
});

/**
 * The entries that close the period.
 *
 * - Double entry: each account moves to profit and loss, and profit and loss
 *   moves to retained earnings when that account is given.
 * - Single entry: each account gets the reverse of its result, and profit and
 *   loss gets the net result.
 */
export const buildClosingEntries = (
    summary: Pick<
        ClosingSummary,
        'incomeAccounts' | 'expenseAccounts' | 'netResult'
    >,
    {
        doubleEntryMode,
        profitAndLossAccountId,
        retainedEarningsAccountId,
    }: {
        doubleEntryMode: boolean;
        profitAndLossAccountId: string;
        retainedEarningsAccountId?: string | null;
    },
): ClosingEntry[] => {
    const results = [
        ...summary.incomeAccounts.map((account) => ({
            account,
            result: account.balance,
        })),
        ...summary.expenseAccounts.map((account) => ({
            account,
            result: -account.balance,
        })),
    ];

    const entries = results.map(
        ({ account, result }): ClosingEntry => ({
            kind: 'account',
            payee: `Year closing - ${account.accountName}`,
            ...(doubleEntryMode
                ? moveResult(result, account.accountId, profitAndLossAccountId)
                : {
                      amount: -result,
                      accountId: account.accountId,
                      creditAccountId: null,
                      debitAccountId: null,
                  }),
        }),
    );

    if (summary.netResult === 0) return entries;

    if (!doubleEntryMode) {
        entries.push({
            kind: 'net-result',
            payee: 'Year closing - Net Result',
            amount: summary.netResult,
            accountId: profitAndLossAccountId,
            creditAccountId: null,
            debitAccountId: null,
        });
    } else if (retainedEarningsAccountId) {
        entries.push({
            kind: 'retained-earnings',
            payee: 'Year closing - Transfer to Retained Earnings',
            ...moveResult(
                summary.netResult,
                profitAndLossAccountId,
                retainedEarningsAccountId,
            ),
        });
    }

    return entries;
};
