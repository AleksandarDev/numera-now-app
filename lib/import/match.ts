/**
 * Matching imported rows against what is already in the books: transactions
 * that look like the same payment (duplicates), and the customer a payee
 * belongs to. Runs on the server in `POST /api/import/check`; pure so it can
 * be tested.
 */

import { normalizeIban } from './csv.ts';

export type ExistingTransaction = {
    id: string;
    /** ISO timestamp or `yyyy-MM-dd`; only the day is used. */
    date: string;
    /** Miliunits: signed for single-entry rows, positive for double-entry. */
    amount: number;
    payee: string | null;
    payeeCustomerId: string | null;
    payeeCustomerName: string | null;
    notes: string | null;
    accountId: string | null;
    creditAccountId: string | null;
    debitAccountId: string | null;
    splitType: string | null;
    status: string | null;
};

export type MatchableRow = {
    key: string;
    date: string;
    /** Signed miliunits: positive is money in. */
    amount: number;
    payee: string | null;
    payeeIban: string | null;
};

export type DuplicateMatch = {
    transaction: ExistingTransaction;
    daysApart: number;
    score: number;
};

const DAY_MS = 86_400_000;
const dayNumber = (value: string) => {
    const [year, month, day] = value.slice(0, 10).split('-').map(Number);
    return Date.UTC(year, month - 1, day) / DAY_MS;
};

const LEGAL_SUFFIXES = new Set([
    'doo',
    'dd',
    'jdoo',
    'obrt',
    'gmbh',
    'ag',
    'kg',
    'ltd',
    'limited',
    'inc',
    'llc',
    'corp',
    'corporation',
    'co',
    'company',
    'sa',
    'sarl',
    'srl',
    'spa',
    'bv',
    'nv',
    'oy',
    'ab',
    'as',
    'plc',
    'sro',
]);

/**
 * A company or person name reduced for comparison: no accents, case,
 * punctuation or legal form ("Vercel Inc." and "VERCEL" are the same).
 */
export function normalizeName(value: string | null | undefined): string {
    if (!value) return '';
    return (
        value
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/[đĐ]/g, 'd')
            .toLowerCase()
            // "d.o.o." → "doo", "s.a r.l." → "sa rl"
            .replace(/\b([a-z])\.(?=[a-z]\.)/g, '$1')
            .replace(/[^a-z0-9]+/g, ' ')
            .trim()
            .split(' ')
            .filter((word) => word && !LEGAL_SUFFIXES.has(word))
            .join(' ')
    );
}

/** Whether two payee names plausibly mean the same party. */
export function similarNames(
    a: string | null | undefined,
    b: string | null | undefined,
): boolean {
    const left = normalizeName(a);
    const right = normalizeName(b);
    if (!left || !right) return false;
    if (left === right) return true;
    const [shorter, longer] =
        left.length <= right.length ? [left, right] : [right, left];
    return shorter.length >= 4 && ` ${longer} `.includes(` ${shorter} `);
}

/**
 * Whether an existing transaction moved money the same way as the row,
 * through the same account when we know it.
 */
function sameMovement(
    row: MatchableRow,
    transaction: ExistingTransaction,
    accountId: string | null | undefined,
): boolean {
    const inflow = row.amount > 0;
    const size = Math.abs(row.amount);

    if (transaction.creditAccountId || transaction.debitAccountId) {
        if (Math.abs(transaction.amount) !== size) return false;
        if (!accountId) return true;
        // Money in lands on the account's debit side, money out leaves from
        // its credit side. A transaction on the other side is a different
        // payment, even with the same amount.
        if (inflow) {
            if (transaction.debitAccountId === accountId) return true;
            return (
                !transaction.debitAccountId &&
                transaction.creditAccountId !== accountId
            );
        }
        if (transaction.creditAccountId === accountId) return true;
        return (
            !transaction.creditAccountId &&
            transaction.debitAccountId !== accountId
        );
    }

    if (transaction.accountId) {
        // Single-entry rows keep the sign.
        if (transaction.amount !== row.amount) return false;
        return !accountId || transaction.accountId === accountId;
    }

    // A draft with no accounts yet (an invoice import, for example).
    return Math.abs(transaction.amount) === size;
}

function scoreCandidate(
    row: MatchableRow,
    transaction: ExistingTransaction,
    daysApart: number,
    accountId: string | null | undefined,
): number {
    let score = 100 - daysApart * 15;
    if (
        similarNames(row.payee, transaction.payee) ||
        similarNames(row.payee, transaction.payeeCustomerName)
    ) {
        score += 25;
    }
    const touchesAccount =
        !!accountId &&
        [
            transaction.accountId,
            transaction.creditAccountId,
            transaction.debitAccountId,
        ].includes(accountId);
    if (touchesAccount) score += 10;
    return score;
}

/**
 * Candidates per row: same amount and direction, within `windowDays`, not a
 * split parent. Each existing transaction is the duplicate of at most one
 * row, so two equal payments on one day don't both hide behind one booked
 * transaction. Returns up to three candidates per row, best first.
 */
export function findDuplicates(
    rows: MatchableRow[],
    existing: ExistingTransaction[],
    {
        accountId,
        windowDays = 3,
    }: { accountId?: string | null; windowDays?: number } = {},
): Map<string, DuplicateMatch[]> {
    const pool = existing.filter(
        (transaction) => transaction.splitType !== 'parent',
    );

    const candidatesByRow = new Map<string, DuplicateMatch[]>();
    for (const row of rows) {
        if (!row.date || !row.amount) continue;
        const rowDay = dayNumber(row.date);
        const matches: DuplicateMatch[] = [];
        for (const transaction of pool) {
            const daysApart = Math.abs(dayNumber(transaction.date) - rowDay);
            if (daysApart > windowDays) continue;
            if (!sameMovement(row, transaction, accountId)) continue;
            matches.push({
                transaction,
                daysApart,
                score: scoreCandidate(row, transaction, daysApart, accountId),
            });
        }
        if (matches.length > 0) {
            candidatesByRow.set(
                row.key,
                matches.sort((a, b) => b.score - a.score),
            );
        }
    }

    // Hand out each existing transaction once, strongest pairing first.
    const pairs = [...candidatesByRow.entries()]
        .flatMap(([key, matches]) => matches.map((match) => ({ key, match })))
        .sort((a, b) => b.match.score - a.match.score);
    const usedTransactions = new Set<string>();
    const assignedRows = new Set<string>();
    const primary = new Map<string, DuplicateMatch>();
    for (const { key, match } of pairs) {
        if (assignedRows.has(key) || usedTransactions.has(match.transaction.id))
            continue;
        primary.set(key, match);
        assignedRows.add(key);
        usedTransactions.add(match.transaction.id);
    }

    const result = new Map<string, DuplicateMatch[]>();
    for (const [key, match] of primary) {
        const others = (candidatesByRow.get(key) ?? []).filter(
            (candidate) =>
                candidate.transaction.id !== match.transaction.id &&
                !usedTransactions.has(candidate.transaction.id),
        );
        result.set(key, [match, ...others].slice(0, 3));
    }
    return result;
}

export type CustomerCandidate = {
    id: string;
    name: string;
    friendlyName: string | null;
    ibans: string[];
};

export type CustomerMatch = {
    id: string;
    name: string;
    matchedBy: 'iban' | 'name';
};

/** Names to compare, worked out once per customer: matching runs per payee. */
const comparableNames = new WeakMap<CustomerCandidate, string[]>();

function getComparableNames(customer: CustomerCandidate): string[] {
    let names = comparableNames.get(customer);
    if (!names) {
        names = [customer.name, customer.friendlyName]
            .map(normalizeName)
            .filter(Boolean);
        comparableNames.set(customer, names);
    }
    return names;
}

/**
 * The customer a row's payee is: by IBAN first, then by name. A name
 * matches when it's the same once normalised, or when the payee starts with
 * the customer's whole name ("Amazon EU Marketplace" → "Amazon"); the
 * longest such name wins.
 */
export function matchCustomer(
    row: Pick<MatchableRow, 'payee' | 'payeeIban'>,
    customers: CustomerCandidate[],
): CustomerMatch | null {
    if (row.payeeIban) {
        const iban = normalizeIban(row.payeeIban);
        const byIban = customers.find((customer) =>
            customer.ibans.some((value) => normalizeIban(value) === iban),
        );
        if (byIban) {
            return {
                id: byIban.id,
                name: byIban.friendlyName || byIban.name,
                matchedBy: 'iban',
            };
        }
    }

    const payee = normalizeName(row.payee);
    if (!payee) return null;

    let best: { customer: CustomerCandidate; length: number } | null = null;
    for (const customer of customers) {
        for (const normalized of getComparableNames(customer)) {
            const matches =
                normalized === payee ||
                (normalized.length >= 4 && payee.startsWith(`${normalized} `));
            if (matches && (!best || normalized.length > best.length)) {
                best = { customer, length: normalized.length };
            }
        }
    }

    return best
        ? {
              id: best.customer.id,
              name: best.customer.friendlyName || best.customer.name,
              matchedBy: 'name',
          }
        : null;
}

/** Whether a row's date falls inside one of the closed accounting periods. */
export function inClosedPeriod(
    date: string,
    closedPeriods: { startDate: string; endDate: string }[],
): boolean {
    const day = dayNumber(date);
    return closedPeriods.some(
        (period) =>
            day >= dayNumber(period.startDate) &&
            day <= dayNumber(period.endDate),
    );
}
