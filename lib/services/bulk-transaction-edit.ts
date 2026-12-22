import { createId } from '@paralleldrive/cuid2';
import {
    aliasedTable,
    and,
    eq,
    inArray,
    isNull,
    type SQL,
    sql,
} from 'drizzle-orm';

import { db } from '@/db/drizzle';
import {
    accountingPeriods,
    accounts,
    customers,
    settings,
    transactions,
    transactionTags,
} from '@/db/schema';
import type { AuditEventInput } from '@/lib/audit';
import { insertAuditRows, toAuditRows } from '@/lib/audit-batch';
import {
    type BulkEditPlan,
    type BulkEditResult,
    type BulkEditRow,
    type BulkTransactionChange,
    planBulkEdit,
    summarizeBulkEdit,
} from '@/lib/bulk-transaction-edit';
import { getReconciliationStatuses } from '@/lib/reconciliation';
import { createTransactionAccessFilter } from '@/lib/services/finance-entities';

type LoadedRow = BulkEditRow & {
    splitGroupId: string | null;
    customerName: string | null;
};

const listRows = async (userId: string, filter: SQL | undefined) => {
    const creditAccounts = aliasedTable(accounts, 'creditAccounts');
    const debitAccounts = aliasedTable(accounts, 'debitAccounts');
    return db
        .select({
            id: transactions.id,
            date: transactions.date,
            status: transactions.status,
            payee: transactions.payee,
            payeeCustomerId: transactions.payeeCustomerId,
            customerName: customers.name,
            accountId: transactions.accountId,
            creditAccountId: transactions.creditAccountId,
            debitAccountId: transactions.debitAccountId,
            splitType: transactions.splitType,
            splitGroupId: transactions.splitGroupId,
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
        .leftJoin(customers, eq(transactions.payeeCustomerId, customers.id))
        .where(
            and(
                filter,
                createTransactionAccessFilter(
                    userId,
                    creditAccounts,
                    debitAccounts,
                ),
                isNull(transactions.deletedAt),
            ),
        );
};

/**
 * The transactions a change applies to. A split shows its parts' status and
 * tags, so those changes go to the parts instead of the split itself.
 */
const loadTargets = async (
    userId: string,
    ids: string[],
    change: BulkTransactionChange,
): Promise<{ rows: LoadedRow[]; missing: string[] }> => {
    const selected = await listRows(userId, inArray(transactions.id, ids));
    const found = new Set(selected.map(({ id }) => id));
    const byId = new Map(selected.map((row) => [row.id, row]));

    const splitGroupIds =
        change.type === 'accounts'
            ? []
            : selected.flatMap(({ splitType, splitGroupId }) =>
                  splitType === 'parent' && splitGroupId ? [splitGroupId] : [],
              );
    if (splitGroupIds.length > 0) {
        const parts = await listRows(
            userId,
            and(
                inArray(transactions.splitGroupId, splitGroupIds),
                eq(transactions.splitType, 'child'),
            ),
        );
        const groupsWithParts = new Set(
            parts.map(({ splitGroupId }) => splitGroupId),
        );
        for (const row of selected) {
            if (
                row.splitType === 'parent' &&
                groupsWithParts.has(row.splitGroupId)
            ) {
                byId.delete(row.id);
            }
        }
        for (const part of parts) byId.set(part.id, part);
    }

    const rows = [...byId.values()];
    const [closedPeriods, tagRows] = await Promise.all([
        db
            .select({
                startDate: accountingPeriods.startDate,
                endDate: accountingPeriods.endDate,
            })
            .from(accountingPeriods)
            .where(
                and(
                    eq(accountingPeriods.userId, userId),
                    eq(accountingPeriods.status, 'closed'),
                ),
            ),
        change.type === 'tags' && rows.length > 0
            ? db
                  .select({
                      transactionId: transactionTags.transactionId,
                      tagId: transactionTags.tagId,
                  })
                  .from(transactionTags)
                  .where(
                      inArray(
                          transactionTags.transactionId,
                          rows.map(({ id }) => id),
                      ),
                  )
            : [],
    ]);
    const tagsById = new Map<string, Set<string>>();
    for (const { transactionId, tagId } of tagRows) {
        const tagIds = tagsById.get(transactionId) ?? new Set();
        tagIds.add(tagId);
        tagsById.set(transactionId, tagIds);
    }

    return {
        rows: rows.map(({ date, ...row }) => ({
            ...row,
            tagIds: [...(tagsById.get(row.id) ?? [])],
            isInClosedPeriod: closedPeriods.some(
                ({ startDate, endDate }) =>
                    date >= startDate && date <= endDate,
            ),
        })),
        missing: ids.filter((id) => !found.has(id)),
    };
};

const planChange = async (
    userId: string,
    ids: string[],
    change: BulkTransactionChange,
): Promise<BulkEditPlan<LoadedRow>> => {
    const [{ rows, missing }, [userSettings]] = await Promise.all([
        loadTargets(userId, [...new Set(ids)], change),
        db
            .select({
                doubleEntryMode: settings.doubleEntryMode,
                autoDraftToPending: settings.autoDraftToPending,
            })
            .from(settings)
            .where(eq(settings.userId, userId)),
    ]);

    const reconcilableIds = new Set<string>();
    if (change.type === 'status' && change.status === 'reconciled') {
        const statuses = await getReconciliationStatuses(
            rows
                .filter(({ status }) => status === 'completed')
                .map(({ id }) => id),
            userId,
        );
        for (const [id, { isReconciled }] of statuses) {
            if (isReconciled) reconcilableIds.add(id);
        }
    }

    const plan = planBulkEdit(rows, change, {
        doubleEntryMode: userSettings?.doubleEntryMode ?? false,
        autoDraftToPending: userSettings?.autoDraftToPending ?? false,
        reconcilableIds,
    });
    for (const id of missing) plan.skipped.push({ id, reason: 'missing' });
    return plan;
};

/** What a change would do, without doing it. */
export async function previewBulkEdit({
    userId,
    ids,
    change,
}: {
    userId: string;
    ids: string[];
    change: BulkTransactionChange;
}): Promise<BulkEditResult> {
    return summarizeBulkEdit(await planChange(userId, ids, change), change);
}

const toAuditEvent = (
    { row, values }: BulkEditPlan<LoadedRow>['updates'][number],
    change: BulkTransactionChange,
    userId: string,
    requestId: string,
): AuditEventInput => {
    const fields = Object.keys(values) as (keyof typeof values)[];
    return {
        userId,
        actorUserId: userId,
        actorType: 'user',
        action: change.type === 'status' ? 'status_change' : 'update',
        resourceType: 'transaction',
        resourceId: row.id,
        resourceLabel: row.customerName ?? row.payee,
        before: Object.fromEntries(fields.map((field) => [field, row[field]])),
        after: values,
        sourceMetadata: { source: 'transactions_bulk_update' },
        requestId,
    };
};

/**
 * Applies a change to every transaction it can, and says why the others were
 * skipped. The rows, their status history, tags and audit entries are saved
 * together or not at all. A transaction that changed after it was read is
 * left alone and counted as skipped.
 */
export async function applyBulkEdit({
    userId,
    ids,
    change,
    requestId,
}: {
    userId: string;
    ids: string[];
    change: BulkTransactionChange;
    requestId: string;
}): Promise<BulkEditResult> {
    const plan = await planChange(userId, ids, change);
    if (plan.updates.length === 0) return summarizeBulkEdit(plan, change);

    const now = new Date();
    const at = sql`${now.toISOString()}::timestamp`;
    const rows = plan.updates.map(({ row, values }) => ({
        id: row.id,
        from_status: row.status,
        from_payee: row.payee,
        from_customer: row.payeeCustomerId,
        from_account: row.accountId,
        from_credit: row.creditAccountId,
        from_debit: row.debitAccountId,
        from_tags: values.tagIds ? row.tagIds : null,
        to_status: values.status ?? null,
        to_credit: values.creditAccountId ?? null,
        to_debit: values.debitAccountId ?? null,
        history_id: createId(),
    }));
    const addedTags = plan.updates.flatMap(({ row, values }) =>
        (values.tagIds ?? [])
            .filter((tagId) => !row.tagIds.includes(tagId))
            .map((tagId) => ({
                id: createId(),
                transaction_id: row.id,
                tag_id: tagId,
            })),
    );
    const removedTags = plan.updates.flatMap(({ row, values }) => {
        const { tagIds } = values;
        return tagIds
            ? row.tagIds
                  .filter((tagId) => !tagIds.includes(tagId))
                  .map((tagId) => ({ transaction_id: row.id, tag_id: tagId }))
            : [];
    });
    const auditRows = toAuditRows(
        plan.updates.map((update) =>
            toAuditEvent(update, change, userId, requestId),
        ),
        now,
    );
    const isAutomatic = change.type !== 'status';

    // The lock makes a second submit wait and then see what the first one
    // did, so it can't add the same tag twice.
    const [, written] = await db.batch([
        db.execute(
            sql`SELECT pg_advisory_xact_lock(hashtext('numera.bulk-transaction-edit'), hashtext(${userId}))`,
        ),
        db.execute<{ id: string }>(sql`
            WITH incoming AS (
                SELECT *
                FROM jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) AS r (
                    id text, from_status text, from_payee text,
                    from_customer text, from_account text, from_credit text,
                    from_debit text, from_tags jsonb, to_status text,
                    to_credit text, to_debit text, history_id text
                )
            ), written AS (
                UPDATE transactions AS t
                SET status = coalesce(i.to_status, t.status),
                    status_changed_at = CASE WHEN i.to_status IS NULL
                        THEN t.status_changed_at ELSE ${at} END,
                    status_changed_by = CASE WHEN i.to_status IS NULL
                        THEN t.status_changed_by ELSE ${userId} END,
                    credit_account_id = coalesce(i.to_credit, t.credit_account_id),
                    debit_account_id = coalesce(i.to_debit, t.debit_account_id)
                FROM incoming AS i
                WHERE t.id = i.id
                    AND t.deleted_at IS NULL
                    AND t.status = i.from_status
                    AND t.payee IS NOT DISTINCT FROM i.from_payee
                    AND t.payee_customer_id IS NOT DISTINCT FROM i.from_customer
                    AND t.account_id IS NOT DISTINCT FROM i.from_account
                    AND t.credit_account_id IS NOT DISTINCT FROM i.from_credit
                    AND t.debit_account_id IS NOT DISTINCT FROM i.from_debit
                    AND NOT EXISTS (
                        SELECT 1 FROM accounting_periods AS period
                        WHERE period.user_id = ${userId}
                            AND period.status = 'closed'
                            AND period.start_date <= t.date
                            AND period.end_date >= t.date
                    )
                    AND (jsonb_typeof(i.from_tags) IS DISTINCT FROM 'array' OR (
                        SELECT coalesce(jsonb_agg(tt.tag_id), '[]'::jsonb) @> i.from_tags
                            AND i.from_tags @> coalesce(jsonb_agg(tt.tag_id), '[]'::jsonb)
                        FROM transaction_tags AS tt
                        WHERE tt.transaction_id = t.id
                    ))
                RETURNING t.id
            ), history AS (
                INSERT INTO transaction_status_history (id, transaction_id,
                    from_status, to_status, changed_at, changed_by, notes)
                SELECT i.history_id, i.id, i.from_status, i.to_status, ${at},
                    ${userId}, ${isAutomatic ? 'Automatic status change' : null}::text
                FROM incoming AS i
                JOIN written ON written.id = i.id
                WHERE i.to_status IS NOT NULL
            ), removed AS (
                DELETE FROM transaction_tags AS tt
                USING written, jsonb_to_recordset(${JSON.stringify(removedTags)}::jsonb)
                    AS gone (transaction_id text, tag_id text)
                WHERE written.id = gone.transaction_id
                    AND tt.transaction_id = gone.transaction_id
                    AND tt.tag_id = gone.tag_id
            ), added AS (
                INSERT INTO transaction_tags (id, transaction_id, tag_id, created_at)
                SELECT new.id, new.transaction_id, new.tag_id, ${at}
                FROM jsonb_to_recordset(${JSON.stringify(addedTags)}::jsonb)
                    AS new (id text, transaction_id text, tag_id text)
                JOIN written ON written.id = new.transaction_id
            ), logged AS (${insertAuditRows(userId, auditRows)})
            SELECT id FROM written
        `),
    ]);

    const writtenIds = new Set(written.rows.map(({ id }) => id));
    return summarizeBulkEdit(
        {
            updates: plan.updates.filter(({ row }) => writtenIds.has(row.id)),
            skipped: [
                ...plan.skipped,
                ...plan.updates
                    .filter(({ row }) => !writtenIds.has(row.id))
                    .map(({ row }) => ({
                        id: row.id,
                        reason: 'changed' as const,
                    })),
            ],
        },
        change,
    );
}
