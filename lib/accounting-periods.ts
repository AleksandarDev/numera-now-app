import { and, eq } from 'drizzle-orm';
import { db } from '../db/drizzle.ts';
import { accountingPeriods } from '../db/schema.ts';
import {
    getPeriodDays,
    isInPeriod,
    type PeriodDates,
} from './accounting-period-days.ts';

type ClosedPeriod = PeriodDates & { id: string };

/**
 * A user's closed accounting periods. There are a handful at most, so callers
 * compare dates with `isInPeriod` instead of repeating its rule in SQL.
 */
export async function getClosedPeriods(
    userId: string,
): Promise<ClosedPeriod[]> {
    return db
        .select({
            id: accountingPeriods.id,
            startDate: accountingPeriods.startDate,
            endDate: accountingPeriods.endDate,
        })
        .from(accountingPeriods)
        .where(
            and(
                eq(accountingPeriods.userId, userId),
                eq(accountingPeriods.status, 'closed'),
            ),
        );
}

/**
 * Check if a date falls within any closed accounting period for a user
 * @param date The date to check
 * @param userId The user ID to check periods for
 * @returns The closed period if found, null otherwise
 */
export async function getClosedPeriodForDate(
    date: Date,
    userId: string,
): Promise<ClosedPeriod | null> {
    const closedPeriods = await getClosedPeriods(userId);
    return closedPeriods.find((period) => isInPeriod(date, period)) ?? null;
}

/**
 * Check if a date is in a closed period and return an error if it is
 * @param date The date to check
 * @param userId The user ID to check periods for
 * @returns Error message if date is in a closed period, null otherwise
 */
export async function validateDateNotInClosedPeriod(
    date: Date,
    userId: string,
): Promise<string | null> {
    const closedPeriod = await getClosedPeriodForDate(date, userId);

    if (closedPeriod) {
        const { from, to } = getPeriodDays(closedPeriod);
        return `This date falls within a closed accounting period (${from} to ${to}). Transactions in closed periods cannot be created or modified.`;
    }

    return null;
}
