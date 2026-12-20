/**
 * CSV import: finding the header row, mapping columns to fields and turning
 * the data rows into `ImportRow`s. Parsing the file itself (delimiters,
 * quoting) is papaparse's job in the browser; this works on its `string[][]`.
 */

import {
    detectDateOrder,
    detectDecimalSeparator,
    parseImportAmount,
    parseImportDate,
    toMiliunits,
} from './parse-values.ts';
import type { ImportRow } from './types.ts';

export const IMPORT_FIELDS = [
    'date',
    'amount',
    'inflow',
    'outflow',
    'payee',
    'payeeIban',
    'notes',
    'reference',
] as const;

export type ImportField = (typeof IMPORT_FIELDS)[number];

/** One entry per column: the field it feeds, or null to skip it. */
export type ColumnMapping = (ImportField | null)[];

export const IMPORT_FIELD_LABELS: Record<ImportField, string> = {
    date: 'Date',
    amount: 'Amount (+/−)',
    inflow: 'Money in',
    outflow: 'Money out',
    payee: 'Payee',
    payeeIban: 'Payee IBAN',
    notes: 'Description',
    reference: 'Reference',
};

/** Fields that only one column can feed; text fields can be combined. */
const SINGLE_COLUMN_FIELDS = new Set<ImportField>([
    'date',
    'amount',
    'inflow',
    'outflow',
    'payeeIban',
]);

export const normalizeHeader = (value: string) =>
    value
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/đ/g, 'd')
        .replace(/Đ/g, 'D')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();

/**
 * Header names (normalised) for each field, in English and Croatian, the
 * languages of the bank exports Numera users import today. Earlier entries
 * win when several columns could feed a field.
 */
const HEADER_ALIASES: Record<ImportField, string[]> = {
    date: [
        'date',
        'booking date',
        'transaction date',
        'value date',
        'posting date',
        'datum',
        'datum knjizenja',
        'datum transakcije',
        'datum izvrsenja',
        'datum valute',
        'valuta',
    ],
    amount: ['amount', 'iznos', 'sum', 'total', 'promet'],
    inflow: [
        'inflow',
        'credit',
        'credit amount',
        'money in',
        'paid in',
        'deposit',
        'uplata',
        'uplate',
        'priljev',
        'potrazuje',
        'prihod',
    ],
    outflow: [
        'outflow',
        'debit',
        'debit amount',
        'money out',
        'paid out',
        'withdrawal',
        'isplata',
        'isplate',
        'odljev',
        'duguje',
        'rashod',
    ],
    payee: [
        'payee',
        'counterparty',
        'counterparty name',
        'name',
        'beneficiary',
        'merchant',
        'primatelj',
        'platitelj',
        'primatelj platitelj',
        'platitelj primatelj',
        'naziv',
        'partner',
    ],
    payeeIban: [
        'iban',
        'payee iban',
        'counterparty iban',
        'counterparty account',
        'iban primatelja',
        'iban platitelja',
        'racun',
        'racun primatelja',
        'racun platitelja',
    ],
    notes: [
        'description',
        'details',
        'memo',
        'notes',
        'purpose',
        'narrative',
        'opis',
        'opis placanja',
        'svrha',
        'svrha placanja',
        'napomena',
    ],
    reference: [
        'reference',
        'ref',
        'transaction id',
        'id',
        'poziv na broj',
        'referenca',
        'broj',
    ],
};

const IBAN = /^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/;
export const normalizeIban = (value: string) =>
    value.toUpperCase().replace(/\s/g, '');
export const looksLikeIban = (value: string) => IBAN.test(normalizeIban(value));

const isMostly = (
    values: string[],
    test: (value: string) => boolean,
    share = 0.8,
) => {
    const filled = values.filter((value) => value?.trim());
    if (filled.length === 0) return false;
    return filled.filter(test).length / filled.length >= share;
};

const isDateValue = (value: string) =>
    Boolean(parseImportDate(value, 'dmy')) ||
    Boolean(parseImportDate(value, 'mdy'));

/**
 * The header row: the first row as wide as most of the file. Bank exports
 * often start with a few lines about the account before the table.
 */
export function findHeaderRow(data: string[][]): number {
    const widths = new Map<number, number>();
    for (const row of data) {
        const width = row.filter((cell) => cell?.trim()).length;
        if (width < 2) continue;
        widths.set(width, (widths.get(width) ?? 0) + 1);
    }
    let commonWidth = 0;
    let commonCount = 0;
    for (const [width, count] of widths) {
        if (
            count > commonCount ||
            (count === commonCount && width > commonWidth)
        ) {
            commonWidth = width;
            commonCount = count;
        }
    }
    const index = data.findIndex(
        (row) => row.filter((cell) => cell?.trim()).length >= commonWidth,
    );
    return index === -1 ? 0 : index;
}

/**
 * Guesses a field for each column from its header, then, for columns the
 * header didn't settle, from its values (dates, IBANs). Each single-column
 * field goes to one column at most.
 */
export function autoMapColumns(
    headers: string[],
    samples: string[][],
): ColumnMapping {
    const mapping: ColumnMapping = headers.map(() => null);
    const taken = new Set<ImportField>();
    const normalized = headers.map((header) => normalizeHeader(header ?? ''));
    const columnValues = (index: number) =>
        samples.map((row) => row[index] ?? '');

    // Exact header matches first, then headers that contain an alias.
    for (const exact of [true, false]) {
        for (const field of IMPORT_FIELDS) {
            if (SINGLE_COLUMN_FIELDS.has(field) && taken.has(field)) continue;
            for (const alias of HEADER_ALIASES[field]) {
                const index = normalized.findIndex(
                    (header, column) =>
                        mapping[column] === null &&
                        header !== '' &&
                        (exact
                            ? header === alias
                            : ` ${header} `.includes(` ${alias} `)),
                );
                if (index === -1) continue;
                // A "date" header whose values aren't dates (e.g. a "value
                // date" column of amounts) isn't the date column.
                // The header already says "date", so half is enough.
                if (
                    field === 'date' &&
                    !isMostly(columnValues(index), isDateValue, 0.5)
                ) {
                    continue;
                }
                mapping[index] = field;
                taken.add(field);
                if (SINGLE_COLUMN_FIELDS.has(field)) break;
            }
        }
    }

    // Columns the headers didn't settle: recognise dates and IBANs.
    headers.forEach((_, index) => {
        if (mapping[index] !== null) return;
        const values = columnValues(index);
        if (!taken.has('date') && isMostly(values, isDateValue)) {
            mapping[index] = 'date';
            taken.add('date');
        } else if (!taken.has('payeeIban') && isMostly(values, looksLikeIban)) {
            mapping[index] = 'payeeIban';
            taken.add('payeeIban');
        }
    });

    // A plain amount column makes separate in/out columns unnecessary and
    // vice versa; keep whichever the headers found, preferring in/out.
    if (taken.has('amount') && (taken.has('inflow') || taken.has('outflow'))) {
        const amountIndex = mapping.indexOf('amount');
        mapping[amountIndex] = null;
    }

    return mapping;
}

export type MappingProblem = string;

/** What still stops the mapping from being usable, as sentences. */
export function validateMapping(mapping: ColumnMapping): MappingProblem[] {
    const problems: MappingProblem[] = [];
    const count = (field: ImportField) =>
        mapping.filter((value) => value === field).length;

    if (count('date') === 0) problems.push('Choose the date column.');
    if (
        count('amount') === 0 &&
        count('inflow') === 0 &&
        count('outflow') === 0
    ) {
        problems.push(
            'Choose the amount column, or the money in and money out columns.',
        );
    }
    if (count('amount') > 0 && (count('inflow') > 0 || count('outflow') > 0)) {
        problems.push(
            'Use either one amount column or money in and money out columns, not both.',
        );
    }
    for (const field of SINGLE_COLUMN_FIELDS) {
        if (count(field) > 1) {
            problems.push(
                `Only one column can be ${IMPORT_FIELD_LABELS[field]}.`,
            );
        }
    }
    return problems;
}

/** A key for remembering a mapping: the file's headers, normalised. */
export const mappingSignature = (headers: string[]) =>
    headers.map((header) => normalizeHeader(header ?? '')).join('|');

const joinColumns = (row: string[], indexes: number[]) => {
    const text = indexes
        .map((index) => row[index]?.trim())
        .filter(Boolean)
        .join(' ')
        .trim();
    return text || null;
};

const EMPTY_VALUES = new Set(['-', '—', 'n/a', 'na', 'null', 'none']);
const cellValue = (value: string | undefined) => {
    const trimmed = value?.trim() ?? '';
    return EMPTY_VALUES.has(trimmed.toLowerCase()) ? '' : trimmed;
};

/**
 * The data rows below the header → `ImportRow`s. Fully empty rows are
 * dropped; rows with an unreadable date or amount keep an error so the
 * Review step can show them.
 */
export function buildCsvRows(
    data: string[][],
    headerRowIndex: number,
    mapping: ColumnMapping,
): ImportRow[] {
    const columnsFor = (field: ImportField) =>
        mapping.flatMap((value, index) => (value === field ? [index] : []));
    const dateColumn = columnsFor('date')[0];
    const amountColumn = columnsFor('amount')[0];
    const inflowColumn = columnsFor('inflow')[0];
    const outflowColumn = columnsFor('outflow')[0];
    const ibanColumn = columnsFor('payeeIban')[0];
    const payeeColumns = columnsFor('payee');
    const notesColumns = columnsFor('notes');
    const referenceColumns = columnsFor('reference');

    const body = data
        .map((row, index) => ({ row: row.map(cellValue), line: index + 1 }))
        .slice(headerRowIndex + 1)
        .filter(({ row }) => row.some((cell) => cell !== ''));

    const valuesOf = (column: number | undefined) =>
        column === undefined ? [] : body.map(({ row }) => row[column] ?? '');
    const dateOrder = detectDateOrder(valuesOf(dateColumn));
    const decimal = detectDecimalSeparator([
        ...valuesOf(amountColumn),
        ...valuesOf(inflowColumn),
        ...valuesOf(outflowColumn),
    ]);

    return body.map(({ row, line }) => {
        const errors: string[] = [];

        const rawDate = dateColumn === undefined ? '' : row[dateColumn];
        const date = parseImportDate(rawDate, dateOrder);
        if (!date) {
            errors.push(
                rawDate ? `Can't read the date "${rawDate}".` : 'No date.',
            );
        }

        let amount: number | null = null;
        if (amountColumn !== undefined) {
            const rawAmount = row[amountColumn];
            const value = parseImportAmount(rawAmount, decimal);
            if (value === null) {
                errors.push(
                    rawAmount
                        ? `Can't read the amount "${rawAmount}".`
                        : 'No amount.',
                );
            } else {
                amount = toMiliunits(value);
            }
        } else {
            const rawIn = inflowColumn === undefined ? '' : row[inflowColumn];
            const rawOut =
                outflowColumn === undefined ? '' : row[outflowColumn];
            const inflow = rawIn ? parseImportAmount(rawIn, decimal) : 0;
            const outflow = rawOut ? parseImportAmount(rawOut, decimal) : 0;
            if (inflow === null || outflow === null) {
                errors.push(
                    `Can't read the amount "${inflow === null ? rawIn : rawOut}".`,
                );
            } else {
                // Both columns hold positive numbers; out is money leaving.
                amount = toMiliunits(Math.abs(inflow) - Math.abs(outflow));
            }
        }
        if (amount === 0) {
            errors.push('The amount is 0.');
        }

        const rawIban = ibanColumn === undefined ? '' : row[ibanColumn];
        const payeeIban =
            rawIban && looksLikeIban(rawIban) ? normalizeIban(rawIban) : null;

        return {
            key: `csv-${line}`,
            date,
            amount,
            payee: joinColumns(row, payeeColumns),
            payeeIban,
            notes: joinColumns(row, notesColumns),
            externalRef: joinColumns(row, referenceColumns),
            errors,
            source: { line },
        };
    });
}
