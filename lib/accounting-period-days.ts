/**
 * Which days an accounting period covers. Closing, locking, the import review
 * and the overlap check all read a period through here, so they agree with
 * each other and with the dashboard and the account ledger: whole UTC days,
 * from the start of the first to the end of the last.
 *
 * `startDate` and `endDate` each stand for one day, not for a moment. Periods
 * are saved as the UTC midnights of those days. Older ones hold the local
 * midnights of the wizard's date picker: 1 January in Zagreb is 23:00 UTC on
 * 31 December. A local midnight is at most half a day from the UTC midnight
 * of the same day, so the nearest UTC midnight gives the day for both kinds.
 * Only UTC+13 and UTC+14 are further ahead than that; their local midnights
 * can't be told from Hawaii's and are read a day early.
 *
 * Pure, with no `@/` imports, so the browser and `node --test` can load it.
 */

import { formatDay } from './period.ts';

export type PeriodDates = { startDate: Date; endDate: Date };

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** The UTC midnight of the day a period's date stands for. */
export const toPeriodDate = (date: Date) =>
    new Date(Math.round(date.getTime() / MS_PER_DAY) * MS_PER_DAY);

/** The dates to save for a period. */
export const toPeriodDates = ({
    startDate,
    endDate,
}: PeriodDates): PeriodDates => ({
    startDate: toPeriodDate(startDate),
    endDate: toPeriodDate(endDate),
});

/** The moments a period covers: `start <= date < before`. */
export const getPeriodBounds = (period: PeriodDates) => {
    const { startDate, endDate } = toPeriodDates(period);
    return {
        start: startDate,
        before: new Date(endDate.getTime() + MS_PER_DAY),
    };
};

/** A period's first and last day as `yyyy-MM-dd`. */
export const getPeriodDays = (period: PeriodDates) => {
    const { startDate, endDate } = toPeriodDates(period);
    return { from: formatDay(startDate), to: formatDay(endDate) };
};

export const isInPeriod = (date: Date, period: PeriodDates) => {
    const { start, before } = getPeriodBounds(period);
    return date >= start && date < before;
};

/** Whether two periods share a day. */
export const periodsOverlap = (a: PeriodDates, b: PeriodDates) => {
    const [first, second] = [getPeriodBounds(a), getPeriodBounds(b)];
    return first.start < second.before && second.start < first.before;
};
