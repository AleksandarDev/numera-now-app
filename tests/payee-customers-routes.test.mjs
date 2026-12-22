/**
 * Customers from payees against a real Postgres (PGlite, every migration
 * applied), through the audit middleware as in the app:
 * - `/customers/payee-candidates` lists only the user's own open payees;
 * - `/customers/from-payees` links the right transactions, respects locks,
 *   never reaches another user's rows, and leaves nothing behind when any
 *   part of it fails.
 */

import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { after, before, beforeEach, test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { Hono } from 'hono';
import {
    formatAuditEvent,
    groupAuditRequests,
    summarizeAuditRequest,
} from '../lib/audit-format.ts';

const pg = new PGlite();
const db = drizzle(pg);
// Neon runs a batch as one transaction; do the same on PGlite.
db.batch = (statements) =>
    db.transaction(async (tx) => {
        const results = [];
        for (const statement of statements)
            results.push(await tx.execute(statement.getSQL()));
        return results;
    });

const hooks = registerHooks({
    resolve(specifier, context, next) {
        if (
            specifier.endsWith('/db/drizzle') ||
            specifier.endsWith('/db/drizzle.ts')
        ) {
            return {
                shortCircuit: true,
                url: 'data:text/javascript,export const db=globalThis.payeesFixtureDb',
            };
        }
        if (specifier === '@hono/clerk-auth') {
            return {
                shortCircuit: true,
                url: `data:text/javascript,${encodeURIComponent(
                    'export const clerkMiddleware=()=>async(c,next)=>next();export const getAuth=()=>({userId:globalThis.payeesFixtureUser});',
                )}`,
            };
        }
        // Only names people in the audit log; it needs Next to load.
        if (specifier === '@clerk/nextjs/server') {
            return {
                shortCircuit: true,
                url: 'data:text/javascript,export const clerkClient=async()=>({})',
            };
        }
        if (specifier.startsWith('@/')) {
            return {
                shortCircuit: true,
                url: new URL(`../${specifier.slice(2)}.ts`, import.meta.url)
                    .href,
            };
        }
        return next(specifier, context);
    },
});

const IBAN_HEP = 'HR1210010051863000160';
const IBAN_VERCEL = 'DE89370400440532013000';
const IBAN_OWN = 'HR6323400091110000001';

let app;

before(async () => {
    globalThis.payeesFixtureDb = db;
    await migrate(db, { migrationsFolder: './drizzle' });
    const { default: customersRoutes } = await import(
        '../app/api/[[...route]]/customersRoutes.ts'
    );
    const { auditMutationMiddleware } = await import('../lib/audit-hono.ts');
    app = new Hono()
        .basePath('/api')
        .use('*', auditMutationMiddleware)
        .route('/customers', customersRoutes);
    // The tests below make it fail on purpose; keep the output readable.
    app.onError((_error, ctx) => ctx.json({ error: 'Failed.' }, 500));
});

after(async () => {
    hooks.deregister();
    await pg.close();
});

beforeEach(async () => {
    globalThis.payeesFixtureUser = 'u';
    await pg.exec(`
    drop trigger if exists fail_audit on audit_events;
    truncate accounts, customers, customer_ibans, transactions, documents,
        document_transaction_links, document_types, accounting_periods,
        bank_connections, bank_accounts, audit_events cascade;

    insert into accounts(id, name, user_id, code, account_class) values
        ('bank',  'Bank',       'u', '100', 'asset'),
        ('costs', 'Costs',      'u', '400', 'expense'),
        ('vbank', 'Their bank', 'v', '100', 'asset');
    insert into accounting_periods(id, user_id, start_date, end_date, status) values
        ('closed', 'u', '2025-01-01', '2025-12-31', 'closed'),
        ('open',   'u', '2026-01-01', '2026-12-31', 'open'),
        ('theirs', 'v', '2026-01-01', '2026-12-31', 'closed');
    insert into bank_connections(id, user_id, requisition_id, institution_id, institution_name, status) values
        ('conn', 'u', 'r', 'i', 'Bank', 'linked');
    insert into bank_accounts(id, connection_id, user_id, gocardless_account_id, iban) values
        ('ba', 'conn', 'u', 'g', '${IBAN_OWN}');
    insert into customers(id, name, user_id, is_deleted) values
        ('acme',   'Acme d.o.o.', 'u', false),
        ('gone',   'Vercel',      'u', true),
        ('theirs', 'Konzum',      'v', false);

    insert into transactions(id, date, amount, payee, payee_customer_id, status, account_id, debit_account_id, credit_account_id, status_changed_by, notes, closing_period_id, deleted_at) values
        -- Konzum: two to link, and three locked ones.
        ('k1', '2026-01-10', 1000, 'Konzum d.d.', null, 'pending',    null, 'costs', 'bank', 'u', null, null, null),
        ('k2', '2026-02-10', 1000, 'KONZUM D.D.', null, 'draft',      null, 'costs', 'bank', 'u', null, null, null),
        ('k3', '2026-03-10', 1000, 'Konzum d.d.', null, 'completed',  null, 'costs', 'bank', 'u', null, null, null),
        ('k4', '2026-03-11', 1000, 'Konzum d.d.', null, 'reconciled', null, 'costs', 'bank', 'u', null, null, null),
        ('k5', '2025-06-10', 1000, 'Konzum d.d.', null, 'pending',    null, 'costs', 'bank', 'u', null, null, null),
        -- HEP: a receipt import with the IBAN in its notes.
        ('h1', '2026-01-15', 2000, 'HEP Elektra', null, 'draft', null, null, null, 'u', 'From: HEP | IBAN: ${IBAN_HEP}', null, null),
        -- Vercel: the IBAN is on its document. The old customer is deleted.
        ('v1', '2026-01-20', 3000, 'Vercel Inc.', null, 'pending', 'bank', null, null, 'u', 'IBAN: ${IBAN_OWN}', null, null),
        -- Not on offer: a customer already, linked, deleted, a year closing
        -- entry, a sync without a name.
        ('a1', '2026-01-21', 1000, 'ACME',        null,   'pending', null, 'costs', 'bank', 'u', null, null, null),
        ('a2', '2026-01-21', 1000, 'Linked',      'acme', 'pending', null, 'costs', 'bank', 'u', null, null, null),
        ('d1', '2026-01-22', 1000, 'Deleted',     null,   'pending', null, 'costs', 'bank', 'u', null, null, '2026-01-23'),
        ('y1', '2026-01-23', 1000, 'Year closing', null,  'pending', null, 'costs', 'bank', 'u', null, 'open', null),
        ('b1', '2026-01-24', 1000, 'Bank Transfer In', null, 'pending', null, 'bank', null, 'u', null, null, null),
        -- User v: their own, one with no account, and one that somehow
        -- shares an account with u.
        ('x1', '2026-01-25', 1000, 'Konzum d.d.', null, 'pending', null, 'vbank', null, 'v', null, null, null),
        ('x2', '2026-01-26', 1000, 'Konzum d.d.', null, 'draft',   null, null,    null, 'v', null, null, null),
        ('x3', '2026-01-27', 1000, 'Konzum d.d.', null, 'pending', null, 'vbank', 'bank', 'v', null, null, null);

    insert into document_types(id, user_id, name) values ('inv', 'u', 'Invoice');
    insert into documents(id, file_name, file_size, mime_type, document_type_id, uploaded_by, storage_path, issuer_name, issuer_iban) values
        ('doc',  'a.pdf', 1, 'application/pdf', 'inv', 'u', 'x/a', 'Vercel', '${IBAN_VERCEL}'),
        ('vdoc', 'b.pdf', 1, 'application/pdf', 'inv', 'v', 'x/b', 'Vercel', 'GB29NWBK60161331926819');
    insert into document_transaction_links(id, document_id, transaction_id) values
        ('l1', 'doc', 'v1'), ('l2', 'vdoc', 'v1');
    `);
});

const query = async (text, params) => (await pg.query(text, params)).rows;
const getCandidates = async () => {
    const response = await app.request('/api/customers/payee-candidates');
    assert.equal(response.status, 200, await response.clone().text());
    return (await response.json()).data;
};
const createFrom = (payees) =>
    app.request('/api/customers/from-payees', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ payees }),
    });
const links = async () =>
    Object.fromEntries(
        (
            await query(`
            select t.id, c.name from transactions t
            left join customers c on c.id = t.payee_customer_id
            order by t.id`)
        ).map(({ id, name }) => [id, name]),
    );
/** Everything the request could change, to compare before and after. */
const snapshot = async () => ({
    customers: await query('select * from customers order by id'),
    ibans: await query('select * from customer_ibans order by id'),
    transactions: await query('select * from transactions order by id'),
    audit: await query('select * from audit_events order by id'),
});

test('both routes need a signed-in user', async () => {
    globalThis.payeesFixtureUser = null;
    const list = await app.request('/api/customers/payee-candidates');
    assert.equal(list.status, 401);
    assert.equal((await createFrom(['konzum'])).status, 401);
});

test('candidates: open payees of the user, with counts and IBANs', async () => {
    assert.deepEqual(await getCandidates(), [
        {
            key: 'konzum',
            name: 'Konzum d.d.',
            otherNames: ['KONZUM D.D.'],
            transactionCount: 2,
            lockedCount: 3,
            ibans: [],
            lastDate: '2026-03-11',
        },
        {
            key: 'hep elektra',
            name: 'HEP Elektra',
            otherNames: [],
            transactionCount: 1,
            lockedCount: 0,
            ibans: [IBAN_HEP],
            lastDate: '2026-01-15',
        },
        {
            key: 'vercel',
            name: 'Vercel Inc.',
            otherNames: [],
            transactionCount: 1,
            lockedCount: 0,
            ibans: [IBAN_VERCEL],
            lastDate: '2026-01-20',
        },
    ]);

    // User v's closed period holds back all of theirs but no one else's.
    globalThis.payeesFixtureUser = 'v';
    assert.deepEqual(await getCandidates(), []);
});

test('creating links the chosen payees’ open transactions only', async () => {
    const before = await snapshot();
    const response = await createFrom(['konzum', 'hep elektra', 'konzum']);
    assert.equal(response.status, 200, await response.clone().text());
    const { data } = await response.json();
    assert.deepEqual(
        data.customers.map(({ name }) => name),
        ['HEP Elektra', 'Konzum d.d.'],
    );
    assert.equal(data.linkedTransactionCount, 3);

    assert.deepEqual(await links(), {
        a1: null,
        a2: 'Acme d.o.o.',
        b1: null,
        d1: null,
        h1: 'HEP Elektra',
        k1: 'Konzum d.d.',
        k2: 'Konzum d.d.',
        k3: null,
        k4: null,
        k5: null,
        v1: null,
        x1: null,
        x2: null,
        x3: null,
        y1: null,
    });

    // Only the link changed: payee, status and the rest stay.
    const after = await snapshot();
    const withoutLink = (rows) =>
        rows.map(({ payee_customer_id: _, ...row }) => row);
    assert.deepEqual(
        withoutLink(after.transactions),
        withoutLink(before.transactions),
    );

    const created = after.customers.filter(
        ({ id }) => !['acme', 'gone', 'theirs'].includes(id),
    );
    assert.ok(created.every((row) => row.user_id === 'u' && !row.is_complete));
    const hep = created.find(({ name }) => name === 'HEP Elektra');
    assert.deepEqual(
        after.ibans.map((row) => [row.customer_id, row.iban]),
        [[hep.id, IBAN_HEP]],
    );
    // The ones that were there are untouched.
    assert.deepEqual(
        after.customers.filter(({ id }) =>
            ['acme', 'gone', 'theirs'].includes(id),
        ),
        before.customers,
    );

    // Done payees are off the list; the others are still on it.
    assert.deepEqual(
        (await getCandidates()).map(({ key }) => key),
        ['vercel'],
    );
});

test('the audit log reads as one change', async () => {
    assert.equal((await createFrom(['konzum', 'hep elektra'])).status, 200);
    const events = (
        await query(
            'select * from audit_events order by created_at desc, id desc',
        )
    ).map((row) => ({
        id: row.id,
        userId: row.user_id,
        actorType: row.actor_type,
        actor: { name: 'Ana', isYou: true },
        action: row.action,
        resourceType: row.resource_type,
        resourceId: row.resource_id,
        resourceLabel: row.resource_label,
        before: row.before,
        after: row.after,
        fieldDelta: row.field_delta,
        sourceMetadata: row.source_metadata,
        requestId: row.request_id,
        createdAt: row.created_at,
    }));
    assert.ok(events.every((event) => event.userId === 'u'));

    const groups = groupAuditRequests(events);
    assert.equal(groups.length, 1);
    assert.equal(
        summarizeAuditRequest(groups[0].events),
        '2 customers created from payees by you, 3 transactions linked',
    );
    assert.deepEqual(
        groups[0].events.map(({ resourceType }) => resourceType),
        [
            'customer',
            'customer',
            'customer_iban',
            'transaction',
            'transaction',
            'transaction',
        ],
    );

    const customers = await query(
        `select id from customers where name = 'Konzum d.d.'`,
    );
    const link = groups[0].events.find(({ resourceId }) => resourceId === 'k1');
    const formatted = formatAuditEvent(link, {
        references: { [customers[0].id]: 'Konzum d.d.' },
    });
    assert.equal(
        formatted.sentence.text,
        'Transaction ‘Konzum d.d.’ linked to a customer by you',
    );
    assert.deepEqual(formatted.changes, [
        {
            field: 'payeeCustomerId',
            label: 'Customer',
            before: null,
            after: 'Konzum d.d.',
        },
    ]);
});

test('a customer made from a payee can be reverted from its history', async () => {
    const { data } = await (await createFrom(['konzum'])).json();
    const [{ id }] = data.customers;
    const [event] = await query(
        `select id from audit_events where resource_id = $1 and action = 'create'`,
        [id],
    );
    // Reverting compares the logged customer with the row, column by column.
    const response = await app.request(`/api/customers/${id}/revert`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ auditEventId: event.id }),
    });
    assert.equal(response.status, 200, await response.clone().text());
    const [row] = await query(
        'select is_deleted from customers where id = $1',
        [id],
    );
    assert.equal(row.is_deleted, true);
});

test('another user’s payees and rows are out of reach', async () => {
    await pg.exec(`
    insert into transactions(id, date, amount, payee, status, debit_account_id, status_changed_by) values
        ('x4', '2027-01-25', 1000, 'Only theirs', 'pending', 'vbank', 'v'),
        ('x5', '2027-01-26', 1000, 'Konzum d.d.', 'pending', 'vbank', 'v');
    `);
    const before = await snapshot();
    assert.equal((await createFrom(['only theirs'])).status, 409);
    assert.deepEqual(await snapshot(), before);

    assert.equal((await createFrom(['konzum'])).status, 200);
    const after = await snapshot();
    const theirs = (rows) => rows.filter(({ id }) => id.startsWith('x'));
    assert.deepEqual(theirs(after.transactions), theirs(before.transactions));

    // They have a customer called Konzum, so it isn't on offer to them.
    globalThis.payeesFixtureUser = 'v';
    assert.deepEqual(
        (await getCandidates()).map(({ key }) => key),
        ['only theirs'],
    );
});

test('a payee that is gone stops the whole request', async () => {
    const before = await snapshot();
    const response = await createFrom(['konzum', 'nobody']);
    assert.equal(response.status, 409);
    assert.match((await response.json()).error, /have changed/);
    assert.deepEqual(await snapshot(), before);
});

test('an empty choice is refused', async () => {
    assert.equal((await createFrom([])).status, 400);
});

test('submitting twice at once makes each customer once', async () => {
    const responses = await Promise.all([
        createFrom(['konzum', 'vercel']),
        createFrom(['konzum', 'vercel']),
    ]);
    assert.deepEqual(responses.map(({ status }) => status).sort(), [200, 409]);
    const rows = await query(
        `select name from customers where user_id = 'u' and not is_deleted order by name`,
    );
    assert.deepEqual(
        rows.map(({ name }) => name),
        ['Acme d.o.o.', 'Konzum d.d.', 'Vercel Inc.'],
    );
    assert.equal((await query('select 1 from customer_ibans')).length, 1);
});

for (const [step, condition] of [
    ['a customer', `new.resource_type = 'customer'`],
    ['an IBAN', `new.resource_type = 'customer_iban'`],
    ['the last transaction', `new.resource_id = 'k2'`],
]) {
    test(`a failure while logging ${step} leaves nothing behind`, async () => {
        const before = await snapshot();
        await pg.exec(`
        create or replace function fail_audit() returns trigger language plpgsql as $$
        begin raise exception 'audit is down'; end $$;
        create trigger fail_audit before insert on audit_events
            for each row when (${condition}) execute function fail_audit();
        `);
        const response = await createFrom(['hep elektra', 'konzum']);
        assert.equal(response.status, 500);
        assert.deepEqual(await snapshot(), before);

        // And it works once whatever failed is back.
        await pg.exec('drop trigger fail_audit on audit_events');
        assert.equal((await createFrom(['hep elektra', 'konzum'])).status, 200);
    });
}
