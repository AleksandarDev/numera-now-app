/**
 * UBL e-invoices → `ImportRow`s. The XML itself is parsed in the browser by
 * `lib/invoice-xml-parser.ts`; this decides which way the money goes and what
 * the row says.
 *
 * An invoice the user's own firm issued is a sale (money in, the payee is the
 * buyer); anything else is a purchase (money out, the payee is the
 * supplier). The own firm is the customer marked "own firm" in Customers.
 */

import type { ParsedInvoice } from '../invoice-xml-parser.ts';
import { looksLikeIban, normalizeIban } from './csv.ts';
import { toMiliunits } from './parse-values.ts';
import type { ImportRow } from './types.ts';

export type OwnFirm = {
    name?: string | null;
    vatNumber?: string | null;
} | null;

export type InvoiceDirection = 'purchase' | 'sale';

/** `HR 12345678901`, `hr12345678901` and `12345678901` are the same VAT id. */
export const normalizeVatId = (value: string | null | undefined) => {
    const compact = (value ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    return compact.replace(/^[A-Z]{2}(?=\d)/, '');
};

const sameName = (a: string | null | undefined, b: string | null | undefined) =>
    !!a &&
    !!b &&
    a.trim().toLowerCase().replace(/\s+/g, ' ') ===
        b.trim().toLowerCase().replace(/\s+/g, ' ');

export function invoiceDirection(
    invoice: Pick<
        ParsedInvoice,
        'supplierName' | 'supplierVatId' | 'customerName' | 'customerVatId'
    >,
    ownFirm: OwnFirm,
): InvoiceDirection {
    if (!ownFirm) return 'purchase';
    const ownVat = normalizeVatId(ownFirm.vatNumber);
    if (ownVat) {
        if (normalizeVatId(invoice.supplierVatId) === ownVat) return 'sale';
        if (normalizeVatId(invoice.customerVatId) === ownVat) return 'purchase';
    }
    if (sameName(invoice.supplierName, ownFirm.name)) return 'sale';
    return 'purchase';
}

const isoDay = (date: Date) =>
    Number.isNaN(date.getTime()) ? null : date.toISOString().slice(0, 10);

const UNKNOWN_PARTY = /^unknown (supplier|customer)$/i;

export function invoiceToImportRow(
    invoice: ParsedInvoice,
    {
        entryIndex,
        attachmentCount,
        ownFirm,
        fileName,
    }: {
        entryIndex: number;
        attachmentCount: number;
        ownFirm: OwnFirm;
        fileName?: string;
    },
): ImportRow {
    const direction = invoiceDirection(invoice, ownFirm);
    const errors: string[] = [];

    const date = isoDay(invoice.issueDate);
    if (!date) errors.push('The invoice has no issue date.');
    if (!invoice.totalAmount) errors.push('The invoice total is 0.');

    const payeeName =
        direction === 'sale' ? invoice.customerName : invoice.supplierName;
    const payee =
        payeeName && !UNKNOWN_PARTY.test(payeeName) ? payeeName : null;
    // The IBAN on a sales invoice is the user's own, not the payee's.
    const payeeIban =
        direction === 'purchase' &&
        invoice.payeeIban &&
        looksLikeIban(invoice.payeeIban)
            ? normalizeIban(invoice.payeeIban)
            : null;

    const noteParts = [
        invoice.invoiceNumber && invoice.invoiceNumber !== 'Unknown'
            ? `Invoice ${invoice.invoiceNumber}`
            : null,
        invoice.paymentReference ? `Ref: ${invoice.paymentReference}` : null,
        invoice.currency && invoice.currency !== 'EUR'
            ? `Currency: ${invoice.currency}`
            : null,
        invoice.notes ?? null,
    ].filter(Boolean);

    const total = Math.abs(invoice.totalAmount);
    return {
        key: `invoice-${entryIndex}`,
        date,
        amount: invoice.totalAmount
            ? toMiliunits(direction === 'sale' ? total : -total)
            : null,
        payee,
        payeeIban,
        notes: noteParts.join(' · ') || null,
        externalRef: invoice.invoiceNumber || null,
        errors,
        invoice: {
            entryIndex,
            invoiceNumber: invoice.invoiceNumber,
            attachmentCount,
        },
        source: { fileName },
    };
}

export type InvoiceDocumentFields = {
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

/**
 * What an e-invoice's XML says, as the fields saved on the documents
 * attached from it. The issuer is the supplier, whichever way the money
 * goes.
 */
export function invoiceDocumentFields(
    invoice: Pick<
        ParsedInvoice,
        | 'issueDate'
        | 'totalAmount'
        | 'currency'
        | 'supplierName'
        | 'supplierVatId'
        | 'payeeIban'
        | 'invoiceNumber'
    >,
): InvoiceDocumentFields {
    const text = (value: string | null | undefined) => value?.trim() || null;
    return {
        documentDate:
            invoice.issueDate instanceof Date
                ? isoDay(invoice.issueDate)
                : null,
        amount: invoice.totalAmount
            ? toMiliunits(Math.abs(invoice.totalAmount))
            : null,
        currency: text(invoice.currency)?.toUpperCase() ?? null,
        issuerName:
            invoice.supplierName && !UNKNOWN_PARTY.test(invoice.supplierName)
                ? text(invoice.supplierName)
                : null,
        issuerVatNumber: text(invoice.supplierVatId),
        issuerIban:
            invoice.payeeIban && looksLikeIban(invoice.payeeIban)
                ? normalizeIban(invoice.payeeIban)
                : null,
        invoiceNumber:
            invoice.invoiceNumber && invoice.invoiceNumber !== 'Unknown'
                ? text(invoice.invoiceNumber)
                : null,
    };
}

/** A ZIP or XML entry that had no readable invoice, as an error row. */
export function unreadableInvoiceRow(
    entryIndex: number,
    fileName: string,
    error: string | undefined,
): ImportRow {
    return {
        key: `invoice-${entryIndex}`,
        date: null,
        amount: null,
        payee: null,
        payeeIban: null,
        notes: null,
        externalRef: null,
        errors: [
            error
                ? `Can't read ${fileName}: ${error}`
                : `${fileName} has no matching invoice XML.`,
        ],
        source: { fileName },
    };
}
