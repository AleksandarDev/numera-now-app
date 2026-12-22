/**
 * Customers that could be made from the payees already in the books: groups
 * unlinked transactions by who they're with, and leaves out the payees that
 * already are a customer. Pure, with relative `.ts` imports only, so
 * `node --test` can load it.
 */

import { looksLikeIban, normalizeIban } from './import/csv.ts';
import {
    type CustomerCandidate,
    matchCustomer,
    normalizeName,
    similarNames,
} from './import/match.ts';

export type PayeeTransaction = {
    id: string;
    payee: string;
    /** ISO timestamp or `yyyy-MM-dd`. */
    date: string;
    /**
     * Completed, reconciled or in a closed period. Its customer can't be
     * changed, as in the transaction form.
     */
    isLocked: boolean;
    notes: string | null;
};

/** An IBAN read from a document that is attached to a transaction. */
export type DocumentIban = {
    transactionId: string;
    issuerName: string | null;
    iban: string;
};

export type PayeeCandidate = {
    /** Identifies the payee between listing it and creating it. */
    key: string;
    /** The most used spelling. */
    name: string;
    otherNames: string[];
    /** Transactions that would be linked. */
    transactionCount: number;
    /** Transactions that stay as they are, because they're locked. */
    lockedCount: number;
    ibans: string[];
    /** `yyyy-MM-dd` of the latest transaction. */
    lastDate: string;
};

export type PayeeGroup = PayeeCandidate & {
    /** The transactions to link, without the locked ones. */
    transactions: { id: string; payee: string }[];
};

/** What bank and Stripe syncs write when they get no name. */
const PLACEHOLDER_PAYEES = new Set([
    'bank transfer in',
    'bank transfer out',
    'stripe payment',
]);

/**
 * The payee's IBAN from the notes of an imported receipt or invoice, which
 * are written as "From: … | IBAN: … | Ref: …". Only a part that is exactly
 * that counts: an IBAN elsewhere in a note could be anyone's.
 */
export function ibansFromNotes(notes: string | null): string[] {
    if (!notes) return [];
    return notes
        .split(' | ')
        .map((part) => /^\s*IBAN:\s*(.+?)\s*$/i.exec(part)?.[1])
        .filter((iban): iban is string => !!iban && looksLikeIban(iban))
        .map(normalizeIban);
}

type Group = {
    keys: string[];
    spellings: Map<string, number>;
    ibans: Set<string>;
    transactions: { id: string; payee: string }[];
    lockedCount: number;
    lastDate: string;
};

/** Joins groups that share an IBAN: one account, spelled in two ways. */
function mergeByIban(groups: Iterable<Group>): Group[] {
    const merged: Group[] = [];
    for (const group of groups) {
        const target: Group = { ...group };
        for (let i = merged.length - 1; i >= 0; i--) {
            const other = merged[i];
            if (![...other.ibans].some((iban) => target.ibans.has(iban))) {
                continue;
            }
            merged.splice(i, 1);
            target.keys = [...other.keys, ...target.keys];
            target.ibans = new Set([...other.ibans, ...target.ibans]);
            target.transactions = [
                ...other.transactions,
                ...target.transactions,
            ];
            target.lockedCount += other.lockedCount;
            if (other.lastDate > target.lastDate) {
                target.lastDate = other.lastDate;
            }
            const spellings = new Map(other.spellings);
            for (const [name, count] of target.spellings) {
                spellings.set(name, (spellings.get(name) ?? 0) + count);
            }
            target.spellings = spellings;
        }
        merged.push(target);
    }
    return merged;
}

/**
 * One group per payee, most transactions first. Spellings that differ only
 * in case, accents, punctuation or legal form are one payee, and so are
 * payees with the same IBAN. A payee is left out when one of its names or
 * IBANs belongs to a customer, or when all of its transactions are locked.
 */
export function groupPayees({
    transactions,
    customers,
    documentIbans = [],
    ownIbans = [],
}: {
    transactions: PayeeTransaction[];
    customers: CustomerCandidate[];
    documentIbans?: DocumentIban[];
    /** The user's own accounts, which are never a payee's. */
    ownIbans?: string[];
}): PayeeGroup[] {
    const own = new Set(ownIbans.map(normalizeIban));
    const documentsByTransaction = new Map<string, DocumentIban[]>();
    for (const document of documentIbans) {
        const list = documentsByTransaction.get(document.transactionId) ?? [];
        list.push(document);
        documentsByTransaction.set(document.transactionId, list);
    }

    const groups = new Map<string, Group>();
    for (const transaction of transactions) {
        const name = transaction.payee.trim().replace(/\s+/g, ' ');
        // A name made only of a legal form or other alphabets has nothing
        // left once normalised; it's compared as written.
        const key = normalizeName(name) || name.toLowerCase();
        if (!key || PLACEHOLDER_PAYEES.has(key)) continue;

        const group = groups.get(key) ?? {
            keys: [key],
            spellings: new Map<string, number>(),
            ibans: new Set<string>(),
            transactions: [],
            lockedCount: 0,
            lastDate: '',
        };
        groups.set(key, group);

        group.spellings.set(name, (group.spellings.get(name) ?? 0) + 1);
        const day = transaction.date.slice(0, 10);
        if (day > group.lastDate) group.lastDate = day;
        if (transaction.isLocked) {
            group.lockedCount += 1;
        } else {
            group.transactions.push({
                id: transaction.id,
                payee: transaction.payee,
            });
        }

        const fromDocuments = (documentsByTransaction.get(transaction.id) ?? [])
            // The document may be the user's own invoice, or a third party's.
            .filter(
                ({ issuerName, iban }) =>
                    similarNames(issuerName, name) && looksLikeIban(iban),
            )
            .map(({ iban }) => normalizeIban(iban));
        for (const iban of [
            ...ibansFromNotes(transaction.notes),
            ...fromDocuments,
        ]) {
            if (!own.has(iban)) group.ibans.add(iban);
        }
    }

    const isCustomer = (group: Group) =>
        [...group.spellings.keys()].some((payee) =>
            matchCustomer({ payee, payeeIban: null }, customers),
        ) ||
        [...group.ibans].some((payeeIban) =>
            matchCustomer({ payee: null, payeeIban }, customers),
        );

    return mergeByIban(groups.values())
        .filter((group) => group.transactions.length > 0 && !isCustomer(group))
        .map((group) => {
            const names = [...group.spellings]
                .sort(([a, x], [b, y]) => y - x || a.localeCompare(b))
                .map(([name]) => name);
            return {
                key: [...group.keys].sort()[0],
                name: names[0],
                otherNames: names.slice(1),
                transactionCount: group.transactions.length,
                lockedCount: group.lockedCount,
                ibans: [...group.ibans].sort(),
                lastDate: group.lastDate,
                transactions: group.transactions,
            };
        })
        .sort(
            (a, b) =>
                b.transactionCount - a.transactionCount ||
                a.name.localeCompare(b.name),
        );
}
