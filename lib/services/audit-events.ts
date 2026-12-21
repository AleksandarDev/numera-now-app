import { clerkClient } from '@clerk/nextjs/server';
import {
    aliasedTable,
    and,
    desc,
    eq,
    getTableColumns,
    inArray,
    isNull,
    or,
    sql,
} from 'drizzle-orm';

import { db } from '@/db/drizzle';
import {
    accounts,
    apiKeys,
    auditEvents,
    bankAccounts,
    customerIbans,
    customers,
    documents,
    documentTypes,
    tags,
    transactions,
} from '@/db/schema';
import {
    type AuditActor,
    collectAuditReferenceIds,
    getAuditSnapshotLabel,
    resolveAuditResourceKind,
} from '@/lib/audit-format';
import {
    AUDIT_EVENT_PAGE_SIZE,
    decodeAuditCursor,
    encodeAuditCursor,
    MAX_AUDIT_EVENT_LIMIT,
} from '@/lib/audit-query';
import {
    buildAuditEventConditions,
    type ListAuditEventsInput,
} from '@/lib/services/finance-entities';

type Database = typeof db;
type AuditEventRow = typeof auditEvents.$inferSelect;

/** An audit event as the API returns it: names instead of Clerk user ids. */
export type ReadableAuditEvent = Omit<AuditEventRow, 'actorUserId'> & {
    actor: AuditActor;
};

/**
 * One page of the user's audit events, newest first. Pass the returned
 * `nextCursor` back as `cursor` for the next page; it's `null` on the last.
 */
export const listAuditEventsPage = async (
    input: Omit<ListAuditEventsInput, 'offset' | 'lookahead'> & {
        cursor?: string | null;
    },
    database: Database = db,
) => {
    const limit = Math.min(
        Math.max(Math.floor(input.limit ?? AUDIT_EVENT_PAGE_SIZE), 1),
        MAX_AUDIT_EVENT_LIMIT,
    );
    const conditions = buildAuditEventConditions(input);
    const cursor = decodeAuditCursor(input.cursor);

    if (cursor) {
        conditions.push(
            sql`(${auditEvents.createdAt}, ${auditEvents.id}) < (${cursor.createdAt}::timestamp, ${cursor.id})`,
        );
    }

    const rows = await database
        .select({
            ...getTableColumns(auditEvents),
            // Microseconds, which a Date would drop, for the next cursor.
            cursorAt: sql<string>`to_char(${auditEvents.createdAt}, 'YYYY-MM-DD"T"HH24:MI:SS.US')`,
        })
        .from(auditEvents)
        .where(and(...conditions))
        .orderBy(desc(auditEvents.createdAt), desc(auditEvents.id))
        .limit(limit + 1);

    const page = rows.slice(0, limit);
    const last = page.at(-1);
    const nextCursor =
        rows.length > limit && last
            ? encodeAuditCursor({ createdAt: last.cursorAt, id: last.id })
            : null;

    return {
        events: page.map(({ cursorAt: _cursorAt, ...event }) => event),
        nextCursor,
    };
};

// Actor names

const ACTOR_CACHE_TTL_MS = 5 * 60 * 1000;
const ACTOR_CACHE_MAX = 500;
const actorNameCache = new Map<
    string,
    { name: string | null; expiresAt: number }
>();

type ClerkUserName = {
    fullName: string | null;
    firstName: string | null;
    lastName: string | null;
    username: string | null;
    primaryEmailAddress?: { emailAddress: string } | null;
};

const getUserDisplayName = (user: ClerkUserName) =>
    user.fullName?.trim() ||
    [user.firstName, user.lastName].filter(Boolean).join(' ').trim() ||
    user.username ||
    user.primaryEmailAddress?.emailAddress ||
    null;

/**
 * Names for Clerk user ids, cached for a few minutes. A Clerk failure leaves
 * the names empty rather than failing the audit log.
 */
const resolveActorNames = async (userIds: string[]) => {
    const now = Date.now();
    const missing = userIds.filter(
        (id) => (actorNameCache.get(id)?.expiresAt ?? 0) <= now,
    );

    if (missing.length > 0) {
        try {
            const client = await clerkClient();
            const { data } = await client.users.getUserList({
                userId: missing,
                limit: missing.length,
            });
            const expiresAt = now + ACTOR_CACHE_TTL_MS;

            if (actorNameCache.size + missing.length > ACTOR_CACHE_MAX) {
                actorNameCache.clear();
            }
            for (const id of missing) {
                actorNameCache.set(id, { name: null, expiresAt });
            }
            for (const user of data) {
                actorNameCache.set(user.id, {
                    name: getUserDisplayName(user),
                    expiresAt,
                });
            }
        } catch (error) {
            console.error('Failed to resolve audit actor names', error);
        }
    }

    return new Map(
        userIds.map((id) => [id, actorNameCache.get(id)?.name ?? null]),
    );
};

// Record names

const LOOKUP_LIMIT = 500;

type LabelRow = { id: string; label: string | null };

const lookupLabels = async (
    kind: string,
    ids: string[],
    userId: string,
    database: Database,
): Promise<LabelRow[]> => {
    if (ids.length === 0) return [];
    const batch = ids.slice(0, LOOKUP_LIMIT);

    switch (kind) {
        case 'customer':
            return database
                .select({
                    id: customers.id,
                    label: sql<string>`coalesce(${customers.friendlyName}, ${customers.name})`,
                })
                .from(customers)
                .where(
                    and(
                        eq(customers.userId, userId),
                        inArray(customers.id, batch),
                    ),
                );
        case 'customer_iban':
            return database
                .select({ id: customerIbans.id, label: customerIbans.iban })
                .from(customerIbans)
                .innerJoin(
                    customers,
                    eq(customerIbans.customerId, customers.id),
                )
                .where(
                    and(
                        eq(customers.userId, userId),
                        inArray(customerIbans.id, batch),
                    ),
                );
        case 'account':
            return database
                .select({
                    id: accounts.id,
                    label: sql<string>`case when ${accounts.code} is null or ${accounts.code} = '' then ${accounts.name} else ${accounts.code} || ' ' || ${accounts.name} end`,
                })
                .from(accounts)
                .where(
                    and(
                        eq(accounts.userId, userId),
                        inArray(accounts.id, batch),
                    ),
                );
        case 'document':
            return database
                .select({ id: documents.id, label: documents.fileName })
                .from(documents)
                .where(
                    and(
                        eq(documents.uploadedBy, userId),
                        inArray(documents.id, batch),
                    ),
                );
        case 'document_type':
            return database
                .select({ id: documentTypes.id, label: documentTypes.name })
                .from(documentTypes)
                .where(
                    and(
                        eq(documentTypes.userId, userId),
                        inArray(documentTypes.id, batch),
                    ),
                );
        case 'tag':
            return database
                .select({ id: tags.id, label: tags.name })
                .from(tags)
                .where(and(eq(tags.userId, userId), inArray(tags.id, batch)));
        case 'api_key':
            return database
                .select({ id: apiKeys.id, label: apiKeys.name })
                .from(apiKeys)
                .where(
                    and(eq(apiKeys.userId, userId), inArray(apiKeys.id, batch)),
                );
        case 'bank_account':
            return database
                .select({
                    id: bankAccounts.id,
                    label: sql<string>`coalesce(${bankAccounts.name}, ${bankAccounts.iban})`,
                })
                .from(bankAccounts)
                .where(
                    and(
                        eq(bankAccounts.userId, userId),
                        inArray(bankAccounts.id, batch),
                    ),
                );
        case 'transaction': {
            const credit = aliasedTable(accounts, 'auditCreditAccounts');
            const debit = aliasedTable(accounts, 'auditDebitAccounts');
            return database
                .select({
                    id: transactions.id,
                    label: sql<string>`coalesce(${transactions.payee}, ${customers.friendlyName}, ${customers.name})`,
                })
                .from(transactions)
                .leftJoin(
                    customers,
                    eq(transactions.payeeCustomerId, customers.id),
                )
                .leftJoin(accounts, eq(transactions.accountId, accounts.id))
                .leftJoin(credit, eq(transactions.creditAccountId, credit.id))
                .leftJoin(debit, eq(transactions.debitAccountId, debit.id))
                .where(
                    and(
                        inArray(transactions.id, batch),
                        // The same ownership rule as the transactions list.
                        or(
                            eq(accounts.userId, userId),
                            eq(credit.userId, userId),
                            eq(debit.userId, userId),
                            and(
                                isNull(transactions.accountId),
                                isNull(transactions.creditAccountId),
                                isNull(transactions.debitAccountId),
                                eq(transactions.statusChangedBy, userId),
                            ),
                        ),
                    ),
                );
        }
        default:
            return [];
    }
};

/**
 * Makes events readable: actors become `{ name, isYou }` instead of Clerk
 * ids, a missing `resourceLabel` is filled from the event's snapshot or the
 * record itself (one query per resource type), and `references` names the
 * records that field values point to (accounts, customers…).
 */
export const enrichAuditEvents = async (
    events: AuditEventRow[],
    { userId }: { userId: string },
    database: Database = db,
) => {
    const labels = new Map<string, string>();
    const wanted = new Map<string, Set<string>>();
    const want = (kind: string, id: string) => {
        const set = wanted.get(kind) ?? new Set<string>();
        set.add(id);
        wanted.set(kind, set);
    };

    for (const event of events) {
        if (event.resourceLabel) continue;
        const kind = resolveAuditResourceKind(event);
        const label =
            getAuditSnapshotLabel(kind, event.after) ??
            getAuditSnapshotLabel(kind, event.before);
        if (label) {
            labels.set(event.id, label);
        } else if (!event.resourceId.startsWith('operation:')) {
            want(kind, event.resourceId);
        }
    }

    for (const [kind, ids] of collectAuditReferenceIds(events)) {
        for (const id of ids) want(kind, id);
    }

    const actorIds = [
        ...new Set(
            events
                .map((event) => event.actorUserId)
                .filter((id): id is string => Boolean(id)),
        ),
    ];

    const [lookups, actorNames] = await Promise.all([
        Promise.all(
            [...wanted].map(([kind, ids]) =>
                lookupLabels(kind, [...ids], userId, database),
            ),
        ),
        resolveActorNames(actorIds),
    ]);

    const references: Record<string, string> = {};
    for (const rows of lookups) {
        for (const row of rows) {
            if (row.label) references[row.id] = row.label;
        }
    }

    const readable: ReadableAuditEvent[] = events.map(
        ({ actorUserId, ...event }) => ({
            ...event,
            resourceLabel:
                event.resourceLabel ??
                labels.get(event.id) ??
                references[event.resourceId] ??
                null,
            actor: {
                name: actorUserId
                    ? (actorNames.get(actorUserId) ?? null)
                    : null,
                isYou: actorUserId === userId,
            },
        }),
    );

    return { events: readable, references };
};
