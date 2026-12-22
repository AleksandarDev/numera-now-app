import { createId } from '@paralleldrive/cuid2';
import { and, eq, isNotNull, sql } from 'drizzle-orm';

import { db } from '@/db/drizzle';
import {
    bankAccounts,
    customerIbans,
    customers,
    documents,
    documentTransactionLinks,
} from '@/db/schema';
import { type AuditEventInput, buildAuditEventValues } from '@/lib/audit';
import { CUSTOMERS_FROM_PAYEES_SOURCE } from '@/lib/audit-format';
import type { CustomerCandidate } from '@/lib/import/match';
import {
    type DocumentIban,
    groupPayees,
    type PayeeGroup,
} from '@/lib/payee-candidates';

/**
 * The transactions `t` whose payee could become a customer: the user's own,
 * live, without a customer, and not a year-end closing entry.
 *
 * Transactions carry no user id. One is the user's when every account on it
 * is theirs, or when it has no account yet and they made it.
 */
const isUnlinkedPayee = (userId: string) => {
    const own = sql`(SELECT id FROM accounts WHERE user_id = ${userId})`;
    return sql`
        t.payee_customer_id IS NULL
        AND t.deleted_at IS NULL
        AND t.closing_period_id IS NULL
        AND btrim(t.payee) <> ''
        AND (t.account_id IS NULL OR t.account_id IN ${own})
        AND (t.credit_account_id IS NULL OR t.credit_account_id IN ${own})
        AND (t.debit_account_id IS NULL OR t.debit_account_id IN ${own})
        AND (
            coalesce(t.account_id, t.credit_account_id, t.debit_account_id) IS NOT NULL
            OR t.status_changed_by = ${userId}
        )`;
};

/** The same locks as editing a transaction: its status, or a closed period. */
const isLocked = (userId: string) => sql`(
    t.status NOT IN ('draft', 'pending')
    OR EXISTS (
        SELECT 1 FROM accounting_periods AS period
        WHERE period.user_id = ${userId}
            AND period.status = 'closed'
            AND period.start_date <= t.date
            AND period.end_date >= t.date
    )
)`;

/** The payees that aren't a customer yet, with what creating them would do. */
export async function listPayeeGroups(userId: string): Promise<PayeeGroup[]> {
    const [transactionRows, customerRows, ibanRows, bankRows, documentRows] =
        await Promise.all([
            db.execute<{
                id: string;
                payee: string;
                day: string;
                notes: string | null;
                isLocked: boolean;
            }>(sql`
                SELECT t.id, t.payee, to_char(t.date, 'YYYY-MM-DD') AS day,
                    t.notes, ${isLocked(userId)} AS "isLocked"
                FROM transactions AS t
                WHERE ${isUnlinkedPayee(userId)}
                ORDER BY t.date, t.id
            `),
            db
                .select({
                    id: customers.id,
                    name: customers.name,
                    friendlyName: customers.friendlyName,
                    isOwnFirm: customers.isOwnFirm,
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
            db
                .select({ iban: bankAccounts.iban })
                .from(bankAccounts)
                .where(
                    and(
                        eq(bankAccounts.userId, userId),
                        isNotNull(bankAccounts.iban),
                    ),
                ),
            db
                .select({
                    transactionId: documents.transactionId,
                    linkedTransactionId: documentTransactionLinks.transactionId,
                    issuerName: documents.issuerName,
                    iban: documents.issuerIban,
                })
                .from(documents)
                .leftJoin(
                    documentTransactionLinks,
                    eq(documentTransactionLinks.documentId, documents.id),
                )
                .where(
                    and(
                        eq(documents.uploadedBy, userId),
                        eq(documents.isDeleted, false),
                        isNotNull(documents.issuerIban),
                    ),
                ),
        ]);

    const ibansByCustomer = new Map<string, string[]>();
    for (const { customerId, iban } of ibanRows) {
        const list = ibansByCustomer.get(customerId) ?? [];
        list.push(iban);
        ibansByCustomer.set(customerId, list);
    }
    const candidates: CustomerCandidate[] = customerRows.map((customer) => ({
        id: customer.id,
        name: customer.name,
        friendlyName: customer.friendlyName,
        ibans: ibansByCustomer.get(customer.id) ?? [],
    }));

    const documentIbans = documentRows.flatMap(
        ({ transactionId, linkedTransactionId, issuerName, iban }) =>
            [transactionId, linkedTransactionId].flatMap(
                (id): DocumentIban[] =>
                    id && iban ? [{ transactionId: id, issuerName, iban }] : [],
            ),
    );

    return groupPayees({
        transactions: transactionRows.rows.map(({ day, ...transaction }) => ({
            ...transaction,
            date: day,
        })),
        customers: candidates,
        documentIbans,
        ownIbans: [
            ...bankRows.flatMap(({ iban }) => (iban ? [iban] : [])),
            ...customerRows
                .filter(({ isOwnFirm }) => isOwnFirm)
                .flatMap(({ id }) => ibansByCustomer.get(id) ?? []),
        ],
    });
}

/** Audit events as rows for `jsonb_to_recordset`, with a time to sort by. */
const toAuditRows = (events: AuditEventInput[], createdAt: Date) =>
    JSON.stringify(
        events.map((event) => {
            const values = buildAuditEventValues(event);
            return {
                id: values.id,
                action: values.action,
                resource_type: values.resourceType,
                resource_id: values.resourceId,
                resource_label: values.resourceLabel,
                before: values.before,
                after: values.after,
                field_delta: values.fieldDelta,
                source_metadata: values.sourceMetadata,
                request_id: values.requestId,
                created_at: createdAt.toISOString(),
            };
        }),
    );

/** Logs the events whose record is in `written`, a CTE with an `id`. */
const insertAuditRows = (userId: string, rows: string) => sql`
    INSERT INTO audit_events (id, user_id, actor_user_id, actor_type, action,
        resource_type, resource_id, resource_label, "before", "after",
        field_delta, source_metadata, request_id, created_at)
    SELECT event.id, ${userId}, ${userId}, 'user', event.action,
        event.resource_type, event.resource_id, event.resource_label,
        event."before", event."after", event.field_delta,
        event.source_metadata, event.request_id, event.created_at
    FROM jsonb_to_recordset(${rows}::jsonb) AS event (
        id text, action text, resource_type text, resource_id text,
        resource_label text, "before" jsonb, "after" jsonb, field_delta jsonb,
        source_metadata jsonb, request_id text, created_at timestamp
    )
    JOIN written ON written.id = event.resource_id`;

export type CreateCustomersFromPayeesResult =
    | { ok: false; reason: 'changed' }
    | {
          ok: true;
          customers: { id: string; name: string }[];
          linkedTransactionCount: number;
      };

/**
 * Creates a customer for each chosen payee, with its IBANs, and links the
 * payee's transactions. One database transaction: a failure anywhere leaves
 * nothing behind. The payee text on the transactions stays.
 *
 * `payees` are candidate keys. Everything else is worked out again here, so
 * a caller can't name transactions or IBANs, and a payee that has changed
 * since it was listed stops the whole request.
 */
export async function createCustomersFromPayees({
    userId,
    payees,
    requestId,
}: {
    userId: string;
    payees: string[];
    requestId: string;
}): Promise<CreateCustomersFromPayeesResult> {
    const groups = await listPayeeGroups(userId);
    const groupByKey = new Map(groups.map((group) => [group.key, group]));
    const chosen = [...new Set(payees)].map((key) => groupByKey.get(key));
    if (!chosen.every((group) => group !== undefined)) {
        return { ok: false, reason: 'changed' };
    }

    const now = new Date();
    const audit = (
        event: Pick<
            AuditEventInput,
            | 'action'
            | 'resourceType'
            | 'resourceId'
            | 'resourceLabel'
            | 'before'
            | 'after'
        >,
        customerId?: string,
    ): AuditEventInput => ({
        ...event,
        userId,
        actorUserId: userId,
        actorType: 'user',
        sourceMetadata: {
            source: CUSTOMERS_FROM_PAYEES_SOURCE,
            ...(customerId ? { customerId } : {}),
        },
        requestId,
    });

    const deletable = {
        isDeleted: false,
        deletedAt: null,
        deletedBy: null,
        deleteReason: null,
        restoredAt: null,
        restoredBy: null,
        restoreReason: null,
    };
    const planned = chosen.map((group) => {
        // Whole rows: undoing the creation compares every column.
        const customer: typeof customers.$inferSelect = {
            id: createId(),
            name: group.name,
            friendlyName: null,
            website: null,
            avatarImage: null,
            vatNumber: null,
            address: null,
            contactEmail: null,
            contactTelephone: null,
            country: null,
            userId,
            isComplete: false,
            isOwnFirm: false,
            ...deletable,
        };
        const ibans: (typeof customerIbans.$inferSelect)[] = group.ibans.map(
            (iban) => ({
                id: createId(),
                customerId: customer.id,
                iban,
                bankName: null,
                createdAt: now,
                ...deletable,
            }),
        );
        return { customer, ibans, transactions: group.transactions };
    });

    const customerRows = planned.map(({ customer }) => ({
        id: customer.id,
        name: customer.name,
    }));
    const ibanRows = planned.flatMap(({ ibans }) =>
        ibans.map(({ id, customerId, iban }) => ({
            id,
            customer_id: customerId,
            iban,
        })),
    );
    const transactionRows = planned.flatMap(({ customer, transactions }) =>
        transactions.map(({ id, payee }) => ({
            id,
            payee,
            customer_id: customer.id,
        })),
    );

    // The log lists the newest first: customers, their IBANs, then links.
    const at = (offset: number) => new Date(now.getTime() + offset);
    const customerAudit = toAuditRows(
        planned.map(({ customer }) =>
            audit({
                action: 'create',
                resourceType: 'customer',
                resourceId: customer.id,
                resourceLabel: customer.name,
                before: null,
                after: customer,
            }),
        ),
        at(2),
    );
    const ibanAudit = toAuditRows(
        planned.flatMap(({ customer, ibans }) =>
            ibans.map((iban) =>
                audit(
                    {
                        action: 'create',
                        resourceType: 'customer_iban',
                        resourceId: iban.id,
                        resourceLabel: iban.iban,
                        before: null,
                        after: iban,
                    },
                    customer.id,
                ),
            ),
        ),
        at(1),
    );
    const transactionAudit = toAuditRows(
        planned.flatMap(({ customer, transactions }) =>
            transactions.map(({ id, payee }) =>
                audit(
                    {
                        action: 'link',
                        resourceType: 'transaction',
                        resourceId: id,
                        resourceLabel: payee.trim(),
                        before: { payeeCustomerId: null },
                        after: { payeeCustomerId: customer.id },
                    },
                    customer.id,
                ),
            ),
        ),
        now,
    );

    // The lock makes a second submit wait; it then finds the names taken and
    // creates nothing. IBANs and links only follow customers that were made.
    const [, created, , linked] = await db.batch([
        db.execute(
            sql`SELECT pg_advisory_xact_lock(hashtext('numera.customers-from-payees'), hashtext(${userId}))`,
        ),
        db.execute<{ id: string; name: string }>(sql`
            WITH written AS (
                INSERT INTO customers (id, user_id, name)
                SELECT incoming.id, ${userId}, incoming.name
                FROM jsonb_to_recordset(${JSON.stringify(customerRows)}::jsonb)
                    AS incoming (id text, name text)
                WHERE NOT EXISTS (
                    SELECT 1 FROM customers AS existing
                    WHERE existing.user_id = ${userId}
                        AND NOT existing.is_deleted
                        AND lower(btrim(existing.name)) = lower(incoming.name)
                )
                RETURNING id, name
            ), logged AS (${insertAuditRows(userId, customerAudit)})
            SELECT id, name FROM written ORDER BY name
        `),
        db.execute(sql`
            WITH written AS (
                INSERT INTO customer_ibans (id, customer_id, iban, created_at)
                SELECT incoming.id, incoming.customer_id, incoming.iban,
                    ${now.toISOString()}::timestamp
                FROM jsonb_to_recordset(${JSON.stringify(ibanRows)}::jsonb)
                    AS incoming (id text, customer_id text, iban text)
                JOIN customers ON customers.id = incoming.customer_id
                    AND customers.user_id = ${userId}
                RETURNING id
            )
            ${insertAuditRows(userId, ibanAudit)}
        `),
        db.execute<{ count: number }>(sql`
            WITH written AS (
                UPDATE transactions AS t
                SET payee_customer_id = incoming.customer_id
                FROM jsonb_to_recordset(${JSON.stringify(transactionRows)}::jsonb)
                    AS incoming (id text, payee text, customer_id text)
                JOIN customers ON customers.id = incoming.customer_id
                    AND customers.user_id = ${userId}
                WHERE t.id = incoming.id
                    AND t.payee = incoming.payee
                    AND ${isUnlinkedPayee(userId)}
                    AND NOT ${isLocked(userId)}
                RETURNING t.id
            ), logged AS (${insertAuditRows(userId, transactionAudit)})
            SELECT count(*)::int AS count FROM written
        `),
    ]);

    if (created.rows.length === 0) return { ok: false, reason: 'changed' };
    return {
        ok: true,
        customers: created.rows,
        linkedTransactionCount: linked.rows[0]?.count ?? 0,
    };
}
