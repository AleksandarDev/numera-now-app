/**
 * Which importer reads a file: from its extension, and for XML from the
 * document's root element.
 */

import { isCamt053 } from './camt053.ts';
import type { ImportFormat } from './types.ts';

const UBL = /<(?:\w+:)?(?:Invoice|StandardBusinessDocument)\b/;

export const ACCEPTED_IMPORT_EXTENSIONS = ['.csv', '.txt', '.zip', '.xml'];

export type DetectedFormat =
    | { format: ImportFormat }
    | { format: null; error: string };

/**
 * @param fileName the uploaded file's name
 * @param head the start of the file as text (only needed for XML)
 */
export function detectImportFormat(
    fileName: string,
    head: string,
): DetectedFormat {
    const extension = fileName.toLowerCase().match(/\.[a-z0-9]+$/)?.[0] ?? '';

    if (extension === '.zip') return { format: 'zip' };
    if (extension === '.csv' || extension === '.txt') return { format: 'csv' };

    const looksLikeXml =
        extension === '.xml' || head.trimStart().startsWith('<');
    if (looksLikeXml) {
        if (isCamt053(head)) return { format: 'camt053' };
        if (UBL.test(head)) return { format: 'ubl' };
        if (/BkToCstmrAcctRpt|BkToCstmrDbtCdtNtfctn/.test(head)) {
            return {
                format: null,
                error: 'This is a CAMT.052 or CAMT.054 report. Export a CAMT.053 statement from your bank instead.',
            };
        }
        return {
            format: null,
            error: 'This XML isn’t a CAMT.053 bank statement or a UBL e-invoice.',
        };
    }

    return {
        format: null,
        error: 'Upload a CSV or XML bank statement, a UBL e-invoice, or a ZIP of e-invoices.',
    };
}
