import { zValidator } from '@hono/zod-validator';
import { and, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import { db } from '@/db/drizzle';
import { customerIbans, customers } from '@/db/schema';
import { isInPeriod } from '@/lib/accounting-period-days';
import { getClosedPeriods } from '@/lib/accounting-periods';
import { clerkMiddleware, getAuth } from '@/lib/finance-route-auth';
import {
    type CustomerCandidate,
    type ExistingTransaction,
    findDuplicates,
    matchCustomer,
} from '@/lib/import/match';
import { listTransactions } from '@/lib/services/finance-entities';

const DUPLICATE_WINDOW_DAYS = 3;

const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const checkSchema = z.object({
    /** The bank, cash or payable account the rows will go through. */
    accountId: z.string().optional(),
    rows: z
        .array(
            z.object({
                key: z.string().min(1).max(100),
                date: isoDay,
                amount: z.number().int(),
                payee: z.string().max(500).nullable(),
                payeeIban: z.string().max(64).nullable(),
            }),
        )
        .min(1)
        .max(5000),
});

const shiftDay = (day: string, days: number) => {
    const date = new Date(`${day}T00:00:00.000Z`);
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
};

const toIso = (value: Date | string | null) =>
    value instanceof Date ? value.toISOString() : String(value ?? '');

const app = new Hono().post(
    // Read-only: a POST only because the rows don't fit in a query string.
    // `isReadOnlyPost` in lib/audit-route-core.ts keeps it out of the audit log.
    '/check',
    clerkMiddleware(),
    zValidator('json', checkSchema),
    async (ctx) => {
        const auth = getAuth(ctx);
        if (!auth?.userId) {
            return ctx.json({ error: 'Unauthorized.' }, 401);
        }
        const userId = auth.userId;
        const { accountId, rows } = ctx.req.valid('json');

        const days = rows.map((row) => row.date).sort();
        const from = shiftDay(days[0], -DUPLICATE_WINDOW_DAYS);
        const to = shiftDay(days[days.length - 1], DUPLICATE_WINDOW_DAYS);

        const [transactionRows, customerRows, ibanRows, closedPeriods] =
            await Promise.all([
                listTransactions({ userId, from, to }),
                db
                    .select({
                        id: customers.id,
                        name: customers.name,
                        friendlyName: customers.friendlyName,
                    })
                    .from(customers)
                    .where(
                        and(
                            eq(customers.userId, userId),
                            eq(customers.isDeleted, false),
                        ),
                    ),
                db
                    .select({
                        customerId: customerIbans.customerId,
                        iban: customerIbans.iban,
                    })
                    .from(customerIbans)
                    .innerJoin(
                        customers,
                        eq(customerIbans.customerId, customers.id),
                    )
                    .where(
                        and(
                            eq(customers.userId, userId),
                            eq(customers.isDeleted, false),
                            eq(customerIbans.isDeleted, false),
                        ),
                    ),
                getClosedPeriods(userId),
            ]);

        const existing: ExistingTransaction[] = transactionRows
            .filter((transaction) => !transaction.deletedAt)
            .map((transaction) => ({
                id: transaction.id,
                date: toIso(transaction.date),
                amount: transaction.amount,
                payee: transaction.payee,
                payeeCustomerId: transaction.payeeCustomerId,
                payeeCustomerName: transaction.payeeCustomerName,
                notes: transaction.notes,
                accountId: transaction.accountId,
                creditAccountId: transaction.creditAccountId,
                debitAccountId: transaction.debitAccountId,
                splitType: transaction.splitType,
                status: transaction.status,
            }));

        const ibansByCustomer = new Map<string, string[]>();
        for (const { customerId, iban } of ibanRows) {
            ibansByCustomer.set(customerId, [
                ...(ibansByCustomer.get(customerId) ?? []),
                iban,
            ]);
        }
        const candidates: CustomerCandidate[] = customerRows.map(
            (customer) => ({
                ...customer,
                ibans: ibansByCustomer.get(customer.id) ?? [],
            }),
        );

        const duplicates = findDuplicates(rows, existing, {
            accountId,
            windowDays: DUPLICATE_WINDOW_DAYS,
        });

        return ctx.json({
            data: rows.map((row) => ({
                key: row.key,
                duplicates: (duplicates.get(row.key) ?? []).map((match) => ({
                    ...match.transaction,
                    daysApart: match.daysApart,
                })),
                customer: matchCustomer(row, candidates),
                inClosedPeriod: closedPeriods.some((period) =>
                    isInPeriod(new Date(row.date), period),
                ),
            })),
        });
    },
);

export default app;
