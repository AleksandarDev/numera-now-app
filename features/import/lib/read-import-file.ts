import { readString } from 'react-papaparse';

import { parseCamt053 } from '@/lib/import/camt053';
import { detectImportFormat } from '@/lib/import/detect';
import {
    invoiceToImportRow,
    type OwnFirm,
    unreadableInvoiceRow,
} from '@/lib/import/invoices';
import type { ImportRow } from '@/lib/import/types';
import {
    parseInvoiceXmlFile,
    parseInvoiceZip,
    type ZipInvoiceEntry,
} from '@/lib/invoice-xml-parser';

/** More than this in one go makes the review table unusable. */
export const MAX_IMPORT_ROWS = 5000;
export const MAX_IMPORT_FILE_SIZE = 50 * 1024 * 1024;

export type LoadedImport =
    | { format: 'csv'; fileName: string; data: string[][] }
    | {
          format: 'camt053';
          fileName: string;
          rows: ImportRow[];
          accountIban: string | null;
      }
    | {
          format: 'zip' | 'ubl';
          fileName: string;
          entries: ZipInvoiceEntry[];
      };

export class ImportFileError extends Error {}

/**
 * Bank exports are UTF-8 or, from Croatian banks, often Windows-1250. A
 * strict UTF-8 decode fails on the latter, which is how it's told apart.
 */
const decodeText = (buffer: ArrayBuffer) => {
    try {
        return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    } catch {
        return new TextDecoder('windows-1250').decode(buffer);
    }
};

const parseCsv = (text: string) =>
    new Promise<string[][]>((resolve, reject) => {
        readString<string[]>(text, {
            worker: false,
            skipEmptyLines: false,
            complete: (result) => resolve(result.data),
            error: (error: Error) => reject(error),
        });
    });

const tooManyRows = (count: number) =>
    new ImportFileError(
        `This file has ${count.toLocaleString()} rows. Import at most ${MAX_IMPORT_ROWS.toLocaleString()} at a time.`,
    );

/** Reads an uploaded file into rows, or a mapping step for CSV. */
export async function readImportFile(file: File): Promise<LoadedImport> {
    if (file.size > MAX_IMPORT_FILE_SIZE) {
        throw new ImportFileError('The file is larger than 50 MB.');
    }

    const isZip = /\.zip$/i.test(file.name);
    const text = isZip ? '' : decodeText(await file.arrayBuffer());
    const detected = detectImportFormat(file.name, text.slice(0, 4096));
    if (detected.format === null) {
        throw new ImportFileError(detected.error);
    }

    switch (detected.format) {
        case 'csv': {
            const data = await parseCsv(text);
            if (
                data.filter((row) => row.some((cell) => cell?.trim())).length <
                2
            ) {
                throw new ImportFileError(
                    'The file has no rows below its header.',
                );
            }
            if (data.length > MAX_IMPORT_ROWS + 50) {
                throw tooManyRows(data.length);
            }
            return { format: 'csv', fileName: file.name, data };
        }
        case 'camt053': {
            const statement = parseCamt053(text, file.name);
            if (statement.rows.length === 0) {
                throw new ImportFileError(
                    statement.errors[0] ??
                        'The statement has no booked entries.',
                );
            }
            if (statement.rows.length > MAX_IMPORT_ROWS) {
                throw tooManyRows(statement.rows.length);
            }
            return {
                format: 'camt053',
                fileName: file.name,
                rows: statement.rows,
                accountIban: statement.accountIban,
            };
        }
        case 'zip':
        case 'ubl': {
            const entries =
                detected.format === 'zip'
                    ? await parseInvoiceZip(file)
                    : await parseInvoiceXmlFile(file);
            if (entries.length === 0) {
                throw new ImportFileError(
                    'The ZIP has no e-invoice XML files.',
                );
            }
            if (entries.length > MAX_IMPORT_ROWS) {
                throw tooManyRows(entries.length);
            }
            return {
                format: detected.format,
                fileName: file.name,
                entries,
            };
        }
    }
}

/** E-invoice entries → rows, sales or purchases depending on the own firm. */
export const invoiceRows = (entries: ZipInvoiceEntry[], ownFirm: OwnFirm) =>
    entries.map((entry, entryIndex) =>
        entry.invoice
            ? invoiceToImportRow(entry.invoice, {
                  entryIndex,
                  attachmentCount: entry.attachments.length,
                  ownFirm,
                  fileName: entry.fileName,
              })
            : unreadableInvoiceRow(
                  entryIndex,
                  entry.fileName,
                  entry.parseError,
              ),
    );
