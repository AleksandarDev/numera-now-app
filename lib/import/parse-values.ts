/**
 * Reading dates and amounts out of bank exports. A value that can't be read
 * returns null, so the caller can show it as a row error. The old import
 * turned unreadable dates into today and unreadable amounts into 0.
 *
 * Bank files are consistent within a column but not between banks, so the
 * ambiguous cases (is `03/04/2026` March or April? is `1.234` a thousand?)
 * are settled once per column from all of its values.
 */

export type DateOrder = 'dmy' | 'mdy' | 'ymd';

const pad = (value: number) => String(value).padStart(2, '0');

const toIsoDay = (year: number, month: number, day: number) => {
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    const date = new Date(Date.UTC(year, month - 1, day));
    // Reject 31 April, 29 February in a common year and so on.
    if (
        date.getUTCFullYear() !== year ||
        date.getUTCMonth() !== month - 1 ||
        date.getUTCDate() !== day
    ) {
        return null;
    }
    return `${year}-${pad(month)}-${pad(day)}`;
};

const expandYear = (year: string) => {
    const value = Number.parseInt(year, 10);
    return year.length === 2 ? 2000 + value : value;
};

// 2026-03-05, 2026-03-05T10:00:00Z, 2026-03-05 10:00, 2026/03/05
const YMD = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T\s].*)?$/;
// 05.03.2026, 5.3.2026., 05/03/2026, 05-03-26, with an optional time
const PARTS = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4}|\d{2})\.?(?:\s.*)?$/;

/**
 * The day order a column uses: a first part above 12 means day-first, a
 * second part above 12 means month-first. Day-first wins when nothing
 * settles it, as most European bank exports use it.
 */
export function detectDateOrder(values: string[]): DateOrder {
    let dayFirst = false;
    let monthFirst = false;
    let isoLike = 0;
    let other = 0;

    for (const raw of values) {
        const value = raw?.trim();
        if (!value) continue;
        if (YMD.test(value)) {
            isoLike++;
            continue;
        }
        const match = value.match(PARTS);
        if (!match) continue;
        other++;
        const first = Number.parseInt(match[1], 10);
        const second = Number.parseInt(match[2], 10);
        if (first > 12) dayFirst = true;
        if (second > 12) monthFirst = true;
    }

    if (isoLike > 0 && other === 0) return 'ymd';
    if (monthFirst && !dayFirst) return 'mdy';
    return 'dmy';
}

/** One date value → `yyyy-MM-dd`, or null when it can't be read. */
export function parseImportDate(
    raw: string | null | undefined,
    order: DateOrder = 'dmy',
): string | null {
    const value = raw?.trim();
    if (!value) return null;

    const ymd = value.match(YMD);
    if (ymd) {
        return toIsoDay(
            Number.parseInt(ymd[1], 10),
            Number.parseInt(ymd[2], 10),
            Number.parseInt(ymd[3], 10),
        );
    }

    const parts = value.match(PARTS);
    if (parts) {
        const first = Number.parseInt(parts[1], 10);
        const second = Number.parseInt(parts[2], 10);
        const year = expandYear(parts[3]);
        return order === 'mdy'
            ? toIsoDay(year, first, second)
            : toIsoDay(year, second, first);
    }

    return null;
}

export type DecimalSeparator = ',' | '.';

const AMOUNT_NOISE = /(?:EUR|USD|GBP|CHF|HRK|kn|€|\$|£)/gi;

const cleanAmount = (raw: string) =>
    raw
        .replace(AMOUNT_NOISE, '')
        // Spaces, non-breaking spaces and apostrophes group thousands.
        .replace(/[\s\u00a0\u202f']/g, '')
        .trim();

/**
 * The decimal separator a column uses. A value with both separators settles
 * it (the last one is the decimal); otherwise a separator followed by one or
 * two digits does. Comma wins when nothing settles it.
 */
export function detectDecimalSeparator(values: string[]): DecimalSeparator {
    let comma = 0;
    let dot = 0;

    for (const raw of values) {
        if (!raw) continue;
        const value = cleanAmount(raw);
        const lastComma = value.lastIndexOf(',');
        const lastDot = value.lastIndexOf('.');
        if (lastComma >= 0 && lastDot >= 0) {
            if (lastComma > lastDot) comma++;
            else dot++;
            continue;
        }
        if (/,\d{1,2}(?:\D*)$/.test(value)) comma++;
        else if (/\.\d{1,2}(?:\D*)$/.test(value)) dot++;
    }

    return dot > comma ? '.' : ',';
}

/**
 * One amount value → a signed decimal number, or null when it can't be read.
 * Handles thousands separators, currency codes and symbols, a leading or
 * trailing minus, and accounting-style parentheses for negatives.
 */
export function parseImportAmount(
    raw: string | null | undefined,
    decimal: DecimalSeparator = ',',
): number | null {
    if (raw === null || raw === undefined) return null;
    let value = cleanAmount(String(raw));
    if (!value) return null;

    let negative = false;
    if (/^\(.*\)$/.test(value)) {
        negative = true;
        value = value.slice(1, -1);
    }
    if (value.startsWith('-') || value.startsWith('\u2212')) {
        negative = !negative;
        value = value.slice(1);
    } else if (value.startsWith('+')) {
        value = value.slice(1);
    }
    if (value.endsWith('-')) {
        negative = !negative;
        value = value.slice(0, -1);
    }

    const thousands = decimal === ',' ? '.' : ',';
    const lastSeparator = Math.max(
        value.lastIndexOf(','),
        value.lastIndexOf('.'),
    );
    let normalized: string;
    if (value.includes(',') && value.includes('.')) {
        // Both present: the last one is the decimal, whatever the column says.
        const decimalChar = value[lastSeparator];
        const groupChar = decimalChar === ',' ? '.' : ',';
        normalized = value.split(groupChar).join('').replace(decimalChar, '.');
    } else if (value.includes(thousands) && !value.includes(decimal)) {
        // Only the column's thousands separator: `1.234` in a comma column.
        // Groups after the first must be exactly three digits.
        const groups = value.split(thousands);
        const grouped = groups.slice(1).every((group) => /^\d{3}$/.test(group));
        normalized = grouped ? groups.join('') : value.replace(thousands, '.');
    } else {
        normalized = value.replace(decimal, '.');
    }

    if (!/^\d+(?:\.\d+)?$/.test(normalized)) return null;
    const amount = Number.parseFloat(normalized);
    if (!Number.isFinite(amount)) return null;
    return negative ? -amount : amount;
}

/** Decimal amount → integer miliunits, as the API stores them. */
export const toMiliunits = (amount: number) => Math.round(amount * 1000);
