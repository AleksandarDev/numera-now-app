import {
    aliasedTable,
    and,
    count,
    eq,
    inArray,
    isNotNull,
    isNull,
    min,
    sql,
} from 'drizzle-orm';

import { db } from '@/db/drizzle';
import {
    accounts,
    auditEvents,
    bankConnections,
    documentTypes,
    settings,
    stripeSettings,
    transactions,
} from '@/db/schema';
import type { OnboardingFacts } from '@/lib/onboarding';
import { createTransactionAccessFilter } from '@/lib/services/finance-entities';

// A bank whose access ran out was still connected; Settings and Needs
// attention say what to do about it. `pending` never finished and `error`
// may never have worked.
const CONNECTED_BANK_STATUSES = [
    'linked',
    'expired',
    'revoked',
    'suspended',
] as const;

const earliest = (dates: (Date | null | undefined)[]) =>
    dates.reduce<Date | null>(
        (first, date) => (date && (!first || date < first) ? date : first),
        null,
    );

/** What the setup checklist needs to know, all for one user. */
export async function getOnboardingFacts(
    userId: string,
): Promise<OnboardingFacts> {
    const creditAccounts = aliasedTable(accounts, 'creditAccounts');
    const debitAccounts = aliasedTable(accounts, 'debitAccounts');

    const [
        [userSettings],
        [accountTotals],
        [transactionTotals],
        [documentTypeTotals],
        [bank],
        [stripe],
        [audit],
    ] = await Promise.all([
        db
            .select({
                doubleEntryMode: settings.doubleEntryMode,
                bookkeepingModeConfirmedAt: settings.bookkeepingModeConfirmedAt,
                onboardingDismissedAt: settings.onboardingDismissedAt,
            })
            .from(settings)
            .where(eq(settings.userId, userId)),
        db
            .select({ count: count() })
            .from(accounts)
            .where(
                and(eq(accounts.userId, userId), isNull(accounts.systemRole)),
            ),
        db
            .select({
                count: count(),
                firstAt: min(transactions.statusChangedAt),
            })
            .from(transactions)
            .leftJoin(accounts, eq(transactions.accountId, accounts.id))
            .leftJoin(
                creditAccounts,
                eq(transactions.creditAccountId, creditAccounts.id),
            )
            .leftJoin(
                debitAccounts,
                eq(transactions.debitAccountId, debitAccounts.id),
            )
            .where(
                and(
                    createTransactionAccessFilter(
                        userId,
                        creditAccounts,
                        debitAccounts,
                    ),
                    isNull(transactions.deletedAt),
                ),
            ),
        db
            .select({ count: count() })
            .from(documentTypes)
            .where(eq(documentTypes.userId, userId)),
        db
            .select({ found: sql<number>`1` })
            .from(bankConnections)
            .where(
                and(
                    eq(bankConnections.userId, userId),
                    inArray(bankConnections.status, [
                        ...CONNECTED_BANK_STATUSES,
                    ]),
                ),
            )
            .limit(1),
        db
            .select({ found: sql<number>`1` })
            .from(stripeSettings)
            .where(
                and(
                    eq(stripeSettings.userId, userId),
                    eq(stripeSettings.isEnabled, true),
                    isNotNull(stripeSettings.stripeSecretKey),
                ),
            )
            .limit(1),
        // `status_changed_at` moves when a status changes, so on its own it
        // could make old books look new.
        db
            .select({ firstAt: min(auditEvents.createdAt) })
            .from(auditEvents)
            .where(eq(auditEvents.userId, userId)),
    ]);

    return {
        doubleEntryMode: userSettings?.doubleEntryMode ?? false,
        bookkeepingModeConfirmedAt:
            userSettings?.bookkeepingModeConfirmedAt ?? null,
        onboardingDismissedAt: userSettings?.onboardingDismissedAt ?? null,
        accountCount: accountTotals?.count ?? 0,
        transactionCount: transactionTotals?.count ?? 0,
        documentTypeCount: documentTypeTotals?.count ?? 0,
        hasBankConnection: bank !== undefined,
        hasStripeConnection: stripe !== undefined,
        firstActivityAt: earliest([transactionTotals?.firstAt, audit?.firstAt]),
    };
}
