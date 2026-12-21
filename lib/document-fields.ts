/**
 * The fields a document carries once it's been read: from an e-invoice's
 * XML, by the Claude API, or typed in. Pure so the server and tests share
 * the clean-up rules.
 */

import { looksLikeIban, normalizeIban } from './import/csv.ts';

export type DocumentFields = {
    /** `yyyy-MM-dd` */
    documentDate: string | null;
    /** Positive miliunits. */
    amount: number | null;
    currency: string | null;
    issuerName: string | null;
    issuerVatNumber: string | null;
    issuerIban: string | null;
    invoiceNumber: string | null;
};

export const DOCUMENT_FIELD_KEYS = [
    'documentDate',
    'amount',
    'currency',
    'issuerName',
    'issuerVatNumber',
    'issuerIban',
    'invoiceNumber',
] as const satisfies readonly (keyof DocumentFields)[];

export type ExtractionSource = 'xml' | 'ai' | 'manual';

const MAX_TEXT = 200;

const cleanText = (value: unknown) => {
    if (typeof value !== 'string') return null;
    const text = value.replace(/\s+/g, ' ').trim();
    return text ? text.slice(0, MAX_TEXT) : null;
};

/** A real calendar day as `yyyy-MM-dd`, or null. */
export const cleanDay = (value: unknown) => {
    if (typeof value !== 'string') return null;
    const match = value.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!match) return null;
    const [, year, month, day] = match.map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    return date.getUTCFullYear() === year &&
        date.getUTCMonth() === month - 1 &&
        date.getUTCDate() === day &&
        year >= 1990 &&
        year <= 2100
        ? `${match[1]}-${match[2]}-${match[3]}`
        : null;
};

const cleanCurrency = (value: unknown) => {
    const text = cleanText(value)?.toUpperCase() ?? null;
    return text && /^[A-Z]{3}$/.test(text) ? text : null;
};

const cleanIban = (value: unknown) => {
    const text = cleanText(value);
    return text && looksLikeIban(text) ? normalizeIban(text) : null;
};

/** Miliunits from a decimal total; the sign is dropped. */
const cleanAmount = (value: unknown) =>
    typeof value === 'number' && Number.isFinite(value) && value !== 0
        ? Math.round(Math.abs(value) * 1000)
        : null;

/**
 * The fields as the Claude API read them, with the total as a decimal
 * number, cleaned up: no invalid dates, IBANs or currency codes.
 */
export function cleanExtractedFields(raw: {
    documentDate?: unknown;
    totalAmount?: unknown;
    currency?: unknown;
    issuerName?: unknown;
    issuerVatNumber?: unknown;
    issuerIban?: unknown;
    invoiceNumber?: unknown;
}): DocumentFields {
    return {
        documentDate: cleanDay(raw.documentDate),
        amount: cleanAmount(raw.totalAmount),
        currency: cleanCurrency(raw.currency),
        issuerName: cleanText(raw.issuerName),
        issuerVatNumber: cleanText(raw.issuerVatNumber)?.toUpperCase() ?? null,
        issuerIban: cleanIban(raw.issuerIban),
        invoiceNumber: cleanText(raw.invoiceNumber),
    };
}

/**
 * Fields typed in by hand: only those present are returned, so a PATCH
 * changes just what was sent. Empty text clears a field.
 */
export function cleanManualFields(
    input: Partial<Record<keyof DocumentFields, unknown>>,
): Partial<DocumentFields> {
    const result: Partial<DocumentFields> = {};
    if ('documentDate' in input) {
        result.documentDate = cleanDay(input.documentDate);
    }
    if ('amount' in input) {
        result.amount =
            typeof input.amount === 'number' &&
            Number.isInteger(input.amount) &&
            input.amount !== 0
                ? Math.abs(input.amount)
                : null;
    }
    if ('currency' in input) result.currency = cleanCurrency(input.currency);
    if ('issuerName' in input) result.issuerName = cleanText(input.issuerName);
    if ('issuerVatNumber' in input) {
        result.issuerVatNumber =
            cleanText(input.issuerVatNumber)?.toUpperCase() ?? null;
    }
    if ('issuerIban' in input) {
        // Keep what was typed when it doesn't look like an IBAN, so the
        // user sees their own value rather than losing it.
        const text = cleanText(input.issuerIban);
        result.issuerIban = text
            ? looksLikeIban(text)
                ? normalizeIban(text)
                : text
            : null;
    }
    if ('invoiceNumber' in input) {
        result.invoiceNumber = cleanText(input.invoiceNumber);
    }
    return result;
}

/** Whether any of the fields has a value. */
export const hasAnyField = (fields: Partial<DocumentFields>) =>
    DOCUMENT_FIELD_KEYS.some(
        (key) => fields[key] !== null && fields[key] !== undefined,
    );
