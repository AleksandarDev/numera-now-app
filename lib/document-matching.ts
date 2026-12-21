/**
 * Which transaction an unattached document (an invoice, a receipt) most
 * likely belongs to. Scores each candidate on the amount, how far apart the
 * dates are, the issuer's name against the payee or customer, and the
 * issuer's IBAN against the customer's IBANs. Runs on the server in
 * `GET /api/documents/:id/suggestions`; pure so it can be tested.
 */

import { normalizeIban } from './import/csv.ts';
import { normalizeName, similarNames } from './import/match.ts';

export type MatchableDocument = {
    /** ISO timestamp or `yyyy-MM-dd`: the date printed on the document. */
    documentDate: string | null;
    /** When it was uploaded; stands in for a missing document date. */
    uploadedAt: string;
    /** Total in miliunits; the sign is ignored. */
    amount: number | null;
    issuerName: string | null;
    issuerIban: string | null;
};

export type CandidateTransaction = {
    id: string;
    /** ISO timestamp or `yyyy-MM-dd`; only the day is used. */
    date: string;
    /** Miliunits, signed or not; compared by size. */
    amount: number;
    payee: string | null;
    payeeCustomerId: string | null;
    payeeCustomerName: string | null;
    /** IBANs of the payee customer, if there is one. */
    customerIbans: string[];
    splitType: string | null;
};

export type MatchReasonKind =
    | 'amount'
    | 'amount-close'
    | 'date'
    | 'upload-date'
    | 'name'
    | 'name-word'
    | 'iban';

export type MatchReason = { kind: MatchReasonKind; label: string };

export type DocumentMatch = {
    transactionId: string;
    score: number;
    daysApart: number;
    reasons: MatchReason[];
};

/** Candidates further apart than this are not suggested at all. */
export const MATCH_WINDOW_DAYS = 45;

const POINTS = {
    amount: 40,
    amountClose: 25,
    iban: 30,
    name: 25,
    nameWord: 10,
    // ±3, ±14 and ±45 days.
    date: [
        [3, 25],
        [14, 15],
        [MATCH_WINDOW_DAYS, 5],
    ],
} as const;

const DAY_MS = 86_400_000;
const dayNumber = (value: string) => {
    const [year, month, day] = value.slice(0, 10).split('-').map(Number);
    return Date.UTC(year, month - 1, day) / DAY_MS;
};

const words = (value: string | null | undefined) =>
    normalizeName(value)
        .split(' ')
        .filter((word) => word.length >= 4);

/** Whether two names share a whole word of four letters or more. */
const shareWord = (a: string | null, b: string | null) => {
    const left = new Set(words(a));
    return words(b).some((word) => left.has(word));
};

const dayLabel = (days: number) =>
    days === 0 ? 'Same day' : days === 1 ? '1 day apart' : `${days} days apart`;

function scoreName(
    issuer: string | null,
    transaction: CandidateTransaction,
): MatchReason | null {
    if (!normalizeName(issuer)) return null;
    for (const [name, label] of [
        [transaction.payeeCustomerName, 'customer'],
        [transaction.payee, 'payee'],
    ] as const) {
        if (similarNames(issuer, name)) {
            return { kind: 'name', label: `Issuer matches the ${label}` };
        }
    }
    for (const [name, label] of [
        [transaction.payeeCustomerName, 'customer'],
        [transaction.payee, 'payee'],
    ] as const) {
        if (shareWord(issuer, name)) {
            return {
                kind: 'name-word',
                label: `Issuer shares a word with the ${label}`,
            };
        }
    }
    return null;
}

/**
 * One candidate's score and the reasons for it, or null when nothing but
 * the date points to it.
 */
export function scoreTransaction(
    document: MatchableDocument,
    transaction: CandidateTransaction,
): DocumentMatch | null {
    // A split parent stands for its children; attach to one of those.
    if (transaction.splitType === 'parent') return null;

    const hasDocumentDate = Boolean(document.documentDate);
    const anchor = document.documentDate ?? document.uploadedAt;
    const daysApart = Math.abs(dayNumber(transaction.date) - dayNumber(anchor));
    if (daysApart > MATCH_WINDOW_DAYS) return null;

    const reasons: MatchReason[] = [];
    let score = 0;

    const amount = document.amount ? Math.abs(document.amount) : 0;
    const size = Math.abs(transaction.amount);
    if (amount > 0) {
        if (size === amount) {
            score += POINTS.amount;
            reasons.push({ kind: 'amount', label: 'Same amount' });
        } else if (Math.abs(size - amount) <= amount * 0.01) {
            score += POINTS.amountClose;
            reasons.push({ kind: 'amount-close', label: 'Amount within 1%' });
        }
    }

    if (document.issuerIban) {
        const iban = normalizeIban(document.issuerIban);
        if (
            transaction.customerIbans.some(
                (value) => normalizeIban(value) === iban,
            )
        ) {
            score += POINTS.iban;
            reasons.push({
                kind: 'iban',
                label: transaction.payeeCustomerName
                    ? `IBAN belongs to ${transaction.payeeCustomerName}`
                    : "IBAN belongs to the payee's customer",
            });
        }
    }

    const name = scoreName(document.issuerName, transaction);
    if (name) {
        score += name.kind === 'name' ? POINTS.name : POINTS.nameWord;
        reasons.push(name);
    }

    // Nothing about the document itself points here.
    if (reasons.length === 0) return null;

    const band = POINTS.date.find(([days]) => daysApart <= days);
    if (band) {
        // The upload date is only a hint: a scan can be uploaded weeks late.
        score += hasDocumentDate ? band[1] : Math.round(band[1] / 2);
        reasons.push(
            hasDocumentDate
                ? { kind: 'date', label: dayLabel(daysApart) }
                : {
                      kind: 'upload-date',
                      label: `${dayLabel(daysApart)} from the upload`,
                  },
        );
    }

    return { transactionId: transaction.id, score, daysApart, reasons };
}

/**
 * The best `limit` candidates for a document, best first: highest score,
 * then the closest date. Candidates with nothing but a nearby date are
 * left out.
 */
export function suggestTransactions(
    document: MatchableDocument,
    transactions: CandidateTransaction[],
    { limit = 5 }: { limit?: number } = {},
): DocumentMatch[] {
    return transactions
        .map((transaction) => scoreTransaction(document, transaction))
        .filter((match): match is DocumentMatch => match !== null)
        .sort(
            (a, b) =>
                b.score - a.score ||
                a.daysApart - b.daysApart ||
                a.transactionId.localeCompare(b.transactionId),
        )
        .slice(0, limit);
}

/** Whether a document has anything to match on besides its upload date. */
export function hasMatchableFields(document: MatchableDocument): boolean {
    return Boolean(
        document.amount ||
            normalizeName(document.issuerName) ||
            document.issuerIban,
    );
}
