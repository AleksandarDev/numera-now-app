/**
 * Transaction dates between the server and the date widgets. No React and no
 * `@/` imports, so `node --test` can load it.
 *
 * A transaction's day is stored as that day's UTC midnight, and filters,
 * reports and accounting periods all read the UTC day. Calendars and `format`
 * work in the browser's time zone, where the same instant can be another day.
 */

import { dayToLocalDate, formatDay, localDateToDay } from './period.ts';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** The date to store for the day picked in a calendar. */
export function fromPickedDate(date: Date): Date {
    return new Date(`${localDateToDay(date)}T00:00:00.000Z`);
}

/**
 * A stored date as the local date a calendar or `format` shows it by. One
 * with a time of day, like a Stripe payment's, is a moment rather than a day
 * and keeps the day it had in the browser's time zone.
 */
export function toDisplayDate(date: Date | string): Date {
    const stored = new Date(date);

    return stored.getTime() % MS_PER_DAY === 0
        ? dayToLocalDate(formatDay(stored))
        : stored;
}

/** Whether a picked date is still the day the stored date shows. */
export function isSameTransactionDay(
    picked: Date,
    stored: Date | string,
): boolean {
    return localDateToDay(picked) === localDateToDay(toDisplayDate(stored));
}
