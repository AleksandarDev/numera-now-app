import { createId } from '@paralleldrive/cuid2';
import { sql } from 'drizzle-orm';
import type { z } from 'zod';

import { db } from '@/db/drizzle';
import type { accounts, insertAccountSchema } from '@/db/schema';

type NewAccount = Omit<z.input<typeof insertAccountSchema>, 'id' | 'userId'>;

/**
 * Creates the accounts whose code the user doesn't have yet, closed accounts
 * included, and leaves the others alone. The lock makes a second call (a
 * double click, another tab) wait and then find the codes taken. Everything
 * is one database transaction.
 */
export async function createAccountsWithNewCodes(
    userId: string,
    values: NewAccount[],
) {
    const rows = values.map((value) => ({
        id: createId(),
        name: value.name,
        code: value.code?.trim() || null,
        is_open: value.isOpen ?? true,
        is_read_only: value.isReadOnly ?? false,
        account_type: value.accountType ?? 'neutral',
        account_class: value.accountClass ?? null,
        opening_balance: value.openingBalance ?? 0,
    }));

    const [, result] = await db.batch([
        db.execute(
            sql`SELECT pg_advisory_xact_lock(hashtext('numera.accounts'),hashtext(${userId}))`,
        ),
        db.execute<typeof accounts.$inferSelect>(sql`
            INSERT INTO accounts (id,name,user_id,code,is_open,is_read_only,
                account_type,account_class,opening_balance)
            SELECT id,name,${userId},code,is_open,is_read_only,
                account_type,account_class,opening_balance
            FROM (
                SELECT *, row_number() OVER (PARTITION BY code ORDER BY position) AS copy
                FROM ROWS FROM (
                    jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) AS (
                        id text, name text, code text, is_open boolean,
                        is_read_only boolean, account_type text,
                        account_class text, opening_balance integer
                    )
                ) WITH ORDINALITY AS template (id,name,code,is_open,is_read_only,
                    account_type,account_class,opening_balance,position)
            ) AS incoming
            WHERE code IS NULL OR (copy = 1 AND NOT EXISTS (
                SELECT 1 FROM accounts AS existing
                WHERE existing.user_id = ${userId}
                    AND btrim(existing.code) = incoming.code
            ))
            RETURNING id, plaid_id AS "plaidId", name, user_id AS "userId", code,
                is_open AS "isOpen", is_read_only AS "isReadOnly",
                account_type AS "accountType", account_class AS "accountClass",
                system_role AS "systemRole", opening_balance AS "openingBalance"
        `),
    ]);

    return result.rows;
}
