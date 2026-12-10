/**
 * Date period helpers shared by the period store, the date filter and the
 * data hooks. Pure and dependency-free so `node --test` can import it.
 *
 * A "day" is a `yyyy-MM-dd` string. Arithmetic runs on UTC midnights so it
 * never drifts across daylight-saving changes. The only local-time input is
 * `now`, which `todayFrom` turns into the user's calendar day.
 */

export type PeriodRange = {
    from: string;
    to: string;
};

const DAY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 24 * 60 * 60 * 1000;
const MONTHS = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
] as const;

const pad = (value: number, length = 2) => String(value).padStart(length, '0');

/** Parses a `yyyy-MM-dd` day into a UTC midnight, or null if it is not a real day. */
export function parseDay(value: string | null | undefined): Date | null {
    if (typeof value !== 'string') return null;

    const match = DAY_PATTERN.exec(value);
    if (!match) return null;

    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const date = new Date(Date.UTC(year, month - 1, day));

    if (
        date.getUTCFullYear() !== year ||
        date.getUTCMonth() !== month - 1 ||
        date.getUTCDate() !== day
    ) {
        return null;
    }

    return date;
}

/** Formats a date's UTC calendar day as `yyyy-MM-dd`. */
export function formatDay(date: Date): string {
    return `${pad(date.getUTCFullYear(), 4)}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

export function isDay(value: unknown): value is string {
    return typeof value === 'string' && parseDay(value) !== null;
}

/** The user's local calendar day for `now`. */
export function todayFrom(now: Date): string {
    return `${pad(now.getFullYear(), 4)}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** A local-midnight Date for a day, for UI widgets such as the calendar. */
export function dayToLocalDate(day: string): Date {
    const [year, month, date] = day.split('-').map(Number);
    return new Date(year, month - 1, date);
}

/** The local calendar day of a Date picked in a UI widget. */
export function localDateToDay(date: Date): string {
    return todayFrom(date);
}

const requireDay = (day: string) => {
    const date = parseDay(day);
    if (!date) throw new RangeError(`Invalid day: ${day}`);
    return date;
};

export function yearOf(day: string): number {
    return requireDay(day).getUTCFullYear();
}

export function addDays(day: string, amount: number): string {
    return formatDay(new Date(requireDay(day).getTime() + amount * MS_PER_DAY));
}

/** Whole days from `from` to `to` (negative when `to` is earlier). */
export function daysBetween(from: string, to: string): number {
    return Math.round(
        (requireDay(to).getTime() - requireDay(from).getTime()) / MS_PER_DAY,
    );
}

export function startOfMonth(day: string): string {
    const date = requireDay(day);
    return formatDay(
        new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1)),
    );
}

export function endOfMonth(day: string): string {
    const date = requireDay(day);
    return formatDay(
        new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)),
    );
}

/** The same calendar month shifted by `amount` months, as its first day. */
export function addMonthsToMonthStart(day: string, amount: number): string {
    const date = requireDay(day);
    return formatDay(
        new Date(
            Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + amount, 1),
        ),
    );
}

export function startOfYear(day: string): string {
    return `${pad(yearOf(day), 4)}-01-01`;
}

export function endOfYear(day: string): string {
    return `${pad(yearOf(day), 4)}-12-31`;
}

/** Monday of the day's week. */
export function startOfWeek(day: string): string {
    const weekday = requireDay(day).getUTCDay();
    return addDays(day, -((weekday + 6) % 7));
}

/**
 * A valid range from two days, swapped into order when reversed.
 * Returns null unless both are real `yyyy-MM-dd` days.
 */
export function normalizeRange(
    from: string | null | undefined,
    to: string | null | undefined,
): PeriodRange | null {
    if (!isDay(from) || !isDay(to)) return null;
    return from <= to ? { from, to } : { from: to, to: from };
}

export function isSameRange(
    a: PeriodRange | null | undefined,
    b: PeriodRange | null | undefined,
): boolean {
    return !!a && !!b && a.from === b.from && a.to === b.to;
}

export type PeriodPresetKey =
    | 'this-week'
    | 'this-month'
    | 'last-30-days'
    | 'last-month'
    | 'this-year'
    | 'last-365-days'
    | 'last-year';

export type PeriodPreset = {
    key: PeriodPresetKey;
    label: string;
    resolve: (today: string) => PeriodRange;
};

export const PERIOD_PRESETS: readonly PeriodPreset[] = [
    {
        key: 'this-week',
        label: 'This week',
        resolve: (today) => ({ from: startOfWeek(today), to: today }),
    },
    {
        key: 'this-month',
        label: 'This month',
        resolve: (today) => ({ from: startOfMonth(today), to: today }),
    },
    {
        key: 'last-30-days',
        label: 'Last 30 days',
        resolve: (today) => ({ from: addDays(today, -29), to: today }),
    },
    {
        key: 'last-month',
        label: 'Last month',
        resolve: (today) => {
            const from = addMonthsToMonthStart(today, -1);
            return { from, to: endOfMonth(from) };
        },
    },
    {
        key: 'this-year',
        label: 'This year',
        resolve: (today) => ({ from: startOfYear(today), to: today }),
    },
    {
        key: 'last-365-days',
        label: 'Last 365 days',
        resolve: (today) => ({ from: addDays(today, -364), to: today }),
    },
    {
        key: 'last-year',
        label: 'Last year',
        resolve: (today) => {
            const year = yearOf(today) - 1;
            return {
                from: `${pad(year, 4)}-01-01`,
                to: `${pad(year, 4)}-12-31`,
            };
        },
    },
];

export function isPeriodPresetKey(value: unknown): value is PeriodPresetKey {
    return PERIOD_PRESETS.some((preset) => preset.key === value);
}

export function getPeriodPreset(key: PeriodPresetKey): PeriodPreset {
    const preset = PERIOD_PRESETS.find((item) => item.key === key);
    if (!preset) throw new RangeError(`Unknown period preset: ${key}`);
    return preset;
}

export function resolvePreset(
    key: PeriodPresetKey,
    today: string,
): PeriodRange {
    return getPeriodPreset(key).resolve(today);
}

/** The first preset that resolves to exactly this range today, if any. */
export function findMatchingPreset(
    range: PeriodRange,
    today: string,
): PeriodPresetKey | null {
    return (
        PERIOD_PRESETS.find((preset) =>
            isSameRange(preset.resolve(today), range),
        )?.key ?? null
    );
}

export type DefaultPeriod = PeriodRange & {
    /** `fallback` when the current year has no transactions but an earlier one does. */
    reason: 'current-year' | 'fallback';
    /** The year the range covers. */
    year: number;
    currentYear: number;
    latest: string | null;
};

/**
 * The period to show when neither the URL nor a saved choice sets one:
 * the current year (1 Jan → today) when the latest transaction falls in it,
 * otherwise the whole calendar year of the latest transaction.
 * With no transactions at all, the current year.
 */
export function resolveDefaultPeriod(
    now: Date,
    latestTransactionDate: string | null | undefined,
): DefaultPeriod {
    const today = todayFrom(now);
    const currentYear = yearOf(today);
    const latest = isDay(latestTransactionDate) ? latestTransactionDate : null;
    const currentYearStart = startOfYear(today);

    if (!latest || latest >= currentYearStart) {
        return {
            from: currentYearStart,
            to: today,
            reason: 'current-year',
            year: currentYear,
            currentYear,
            latest,
        };
    }

    return {
        from: startOfYear(latest),
        to: endOfYear(latest),
        reason: 'fallback',
        year: yearOf(latest),
        currentYear,
        latest,
    };
}

const isMonthAligned = (range: PeriodRange) =>
    range.from === startOfMonth(range.from) &&
    range.to === endOfMonth(range.to);

/**
 * The adjacent period of the same length. Whole calendar months (and so whole
 * years) step by months so they stay aligned; anything else steps by days.
 */
export function shiftPeriod(
    range: PeriodRange,
    direction: -1 | 1,
): PeriodRange {
    if (isMonthAligned(range)) {
        const fromDate = requireDay(range.from);
        const toDate = requireDay(range.to);
        const months =
            (toDate.getUTCFullYear() - fromDate.getUTCFullYear()) * 12 +
            (toDate.getUTCMonth() - fromDate.getUTCMonth()) +
            1;
        const from = addMonthsToMonthStart(range.from, direction * months);
        const lastMonth = addMonthsToMonthStart(from, months - 1);
        return { from, to: endOfMonth(lastMonth) };
    }

    const length = daysBetween(range.from, range.to) + 1;

    if (direction === 1) {
        const from = addDays(range.to, 1);
        return { from, to: addDays(from, length - 1) };
    }

    const to = addDays(range.from, -1);
    return { from: addDays(to, -(length - 1)), to };
}

const formatMonthDay = (date: Date) =>
    `${MONTHS[date.getUTCMonth()]} ${pad(date.getUTCDate())}`;

/** `Jan 01 – Dec 31, 2025`, or `Dec 01, 2025 – Jan 31, 2026` across years. */
export function formatPeriodLabel(range: PeriodRange): string {
    const from = requireDay(range.from);
    const to = requireDay(range.to);
    const toLabel = `${formatMonthDay(to)}, ${to.getUTCFullYear()}`;

    if (range.from === range.to) return toLabel;

    if (from.getUTCFullYear() === to.getUTCFullYear()) {
        return `${formatMonthDay(from)} – ${toLabel}`;
    }

    return `${formatMonthDay(from)}, ${from.getUTCFullYear()} – ${toLabel}`;
}

/** `3 Nov 2025` */
export function formatDayLong(day: string): string {
    const date = requireDay(day);
    return `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

/** The one-line note shown when the default period fell back to an earlier year. */
export function describeFallback(period: DefaultPeriod): string | null {
    if (period.reason !== 'fallback' || !period.latest) return null;
    return `No activity in ${period.currentYear} · showing ${period.year} (latest ${formatDayLong(period.latest)})`;
}
