/**
 * Shared shapes for the import wizard. Every source format (CSV, CAMT.053,
 * UBL e-invoices) is turned into `ImportRow`s, so the Review step, the
 * duplicate check and the commit only deal with one shape.
 *
 * No React and no `@/` imports, so `node --test` can load it.
 */

export type ImportFormat = 'csv' | 'zip' | 'ubl' | 'camt053';

export type ImportRow = {
    /** Stable key for React and for matching check results back. */
    key: string;
    /** `yyyy-MM-dd`, or null when the source value couldn't be read. */
    date: string | null;
    /**
     * Signed miliunits: positive is money in, negative is money out. Null
     * when the source value couldn't be read.
     */
    amount: number | null;
    payee: string | null;
    payeeIban: string | null;
    notes: string | null;
    /** The bank's or the invoice's own reference, when the source has one. */
    externalRef: string | null;
    /** Problems that stop the row from being imported. */
    errors: string[];
    /** Set for rows read from e-invoices; points back at the parsed entry. */
    invoice?: {
        entryIndex: number;
        invoiceNumber: string;
        attachmentCount: number;
    };
    /** Where the row came from, for error messages. */
    source: { line?: number; fileName?: string };
};

export type ImportDecision = 'create' | 'update' | 'skip';

export const isImportableRow = (row: ImportRow) =>
    row.errors.length === 0 && row.date !== null && row.amount !== null;
