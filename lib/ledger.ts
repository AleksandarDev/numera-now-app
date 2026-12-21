/**
 * Ledger math for one account: what each transaction posts to it, the
 * balance carried into a period, running balances in date order, and a
 * summary per month. No React and no `@/` imports, so `node --test` can load
 * it.
 *
 * Amounts are integer miliunits throughout.
 */

import { type AccountClass, NORMAL_BALANCES } from './accounting.ts';

export type NormalBalance = 'debit' | 'credit';

/** The fields that decide which side of a transaction posts to an account. */
export type PostingSource = {
    amount: number;
    accountId?: string | null;
    creditAccountId?: string | null;
    debitAccountId?: string | null;
};

export type Posting = {
    debit: number;
    credit: number;
};

export type LedgerEntrySource = PostingSource & {
    id: string;
    date: Date | string;
};

export type LedgerEntry<T extends LedgerEntrySource> = T &
    Posting & {
        /** The account's balance after this entry. */
        balance: number;
        /** `yyyy-MM`, in UTC. */
        month: string;
    };

export type LedgerMonth = {
    /** `yyyy-MM`, in UTC. */
    month: string;
    /** The balance carried into the month. */
    opening: number;
    closing: number;
    debit: number;
    credit: number;
};

export type Ledger<T extends LedgerEntrySource> = {
    openingBalance: number;
    closingBalance: number;
    debit: number;
    credit: number;
    entries: LedgerEntry<T>[];
    months: LedgerMonth[];
};

/** Debit-normal unless the account has a class that says otherwise. */
export function getNormalBalance(
    accountClass: string | null | undefined,
): NormalBalance {
    return accountClass && Object.hasOwn(NORMAL_BALANCES, accountClass)
        ? NORMAL_BALANCES[accountClass as AccountClass]
        : 'debit';
}

/**
 * The debit and credit a transaction posts to the account.
 *
 * - Double entry: the amount goes on the side that names the account. A
 *   transfer from the account to itself posts both sides.
 * - Single entry (legacy): when only `accountId` names the account, a
 *   positive amount is a debit and a negative one a credit.
 *
 * A negative amount on one side is shown as a positive amount on the other,
 * which moves the balance the same way.
 */
export function getPosting(entry: PostingSource, accountId: string): Posting {
    const isDebit = entry.debitAccountId === accountId;
    const isCredit = entry.creditAccountId === accountId;
    let debit = isDebit ? entry.amount : 0;
    let credit = isCredit ? entry.amount : 0;

    if (!isDebit && !isCredit && entry.accountId === accountId) {
        debit = entry.amount;
    }

    if (debit < 0) {
        credit -= debit;
        debit = 0;
    }
    if (credit < 0) {
        debit -= credit;
        credit = 0;
    }

    return { debit, credit };
}

/** How a posting moves the account's balance, given its normal balance. */
export function getBalanceChange(
    posting: Posting,
    normalBalance: NormalBalance,
): number {
    return normalBalance === 'debit'
        ? posting.debit - posting.credit
        : posting.credit - posting.debit;
}

/**
 * Which side of a double entry holds the other account: the credit side when
 * this account is debited, the debit side when it is credited. Null for a
 * single entry.
 */
export function getCounterSide(
    entry: PostingSource,
    accountId: string,
): 'debit' | 'credit' | null {
    if (entry.debitAccountId === accountId) return 'credit';
    if (entry.creditAccountId === accountId) return 'debit';
    return null;
}

/**
 * The balance carried into a period: the account's own opening balance plus
 * everything posted before the period starts.
 */
export function getOpeningBalance({
    accountId,
    normalBalance,
    accountOpeningBalance,
    priorEntries,
}: {
    accountId: string;
    normalBalance: NormalBalance;
    accountOpeningBalance: number;
    priorEntries: PostingSource[];
}): number {
    let balance = accountOpeningBalance;
    for (const entry of priorEntries) {
        balance += getBalanceChange(
            getPosting(entry, accountId),
            normalBalance,
        );
    }
    return balance;
}

const pad = (value: number, length = 2) => String(value).padStart(length, '0');

/** A date's month as `yyyy-MM`, in UTC like the period's day boundaries. */
export function getMonthKey(date: Date | string): string {
    const value = date instanceof Date ? date : new Date(date);
    return `${pad(value.getUTCFullYear(), 4)}-${pad(value.getUTCMonth() + 1)}`;
}

const timeOf = (date: Date | string) =>
    (date instanceof Date ? date : new Date(date)).getTime();

/** Oldest first; entries on the same instant keep a stable order by id. */
export function compareLedgerEntries(
    a: LedgerEntrySource,
    b: LedgerEntrySource,
): number {
    const byDate = timeOf(a.date) - timeOf(b.date);
    if (byDate !== 0) return byDate;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/**
 * The period's entries in date order, each with its posting and the running
 * balance after it, plus totals and a summary for each month with entries.
 */
export function buildLedger<T extends LedgerEntrySource>({
    accountId,
    normalBalance,
    openingBalance,
    entries,
}: {
    accountId: string;
    normalBalance: NormalBalance;
    /** The balance carried into the period, from `getOpeningBalance`. */
    openingBalance: number;
    entries: T[];
}): Ledger<T> {
    let balance = openingBalance;
    let debit = 0;
    let credit = 0;
    const months: LedgerMonth[] = [];

    const ledgerEntries = [...entries]
        .sort(compareLedgerEntries)
        .map((entry): LedgerEntry<T> => {
            const posting = getPosting(entry, accountId);
            const month = getMonthKey(entry.date);
            let current = months.at(-1);
            if (current?.month !== month) {
                current = {
                    month,
                    opening: balance,
                    closing: balance,
                    debit: 0,
                    credit: 0,
                };
                months.push(current);
            }

            balance += getBalanceChange(posting, normalBalance);
            debit += posting.debit;
            credit += posting.credit;
            current.debit += posting.debit;
            current.credit += posting.credit;
            current.closing = balance;

            return { ...entry, ...posting, balance, month };
        });

    return {
        openingBalance,
        closingBalance: balance,
        debit,
        credit,
        entries: ledgerEntries,
        months,
    };
}
