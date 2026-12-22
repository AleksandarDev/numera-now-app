/**
 * Changing many transactions at once, against a real Postgres (PGlite, every
 * migration applied) and through the audit middleware as in the app:
 * - the preview counts what the change then does, and saves nothing;
 * - each transaction ends up as a single edit would leave it;
 * - other users' transactions, tags and accounts are out of reach;
 * - a failure anywhere saves nothing.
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
let beforeBatch = null;
db.batch = async (statements) => {
    await beforeBatch?.();
    return db.transaction(async (tx) => {
        const results = [];
        for (const statement of statements)
            results.push(await tx.execute(statement.getSQL()));
        return results;
    });
};

const hooks = registerHooks({
    resolve(specifier, context, next) {
        if (
            specifier.endsWith('/db/drizzle') ||
            specifier.endsWith('/db/drizzle.ts')
        ) {
            return {
                shortCircuit: true,
                url: 'data:text/javascript,export const db=globalThis.bulkFixtureDb',
            };
        }
        if (specifier === '@hono/clerk-auth') {
            return {
                shortCircuit: true,
                url: `data:text/javascript,${encodeURIComponent(
                    'export const clerkMiddleware=()=>async(c,next)=>next();export const getAuth=()=>({userId:globalThis.bulkFixtureUser});',
                )}`,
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

let app;

before(async () => {
    globalThis.bulkFixtureDb = db;
    await migrate(db, { migrationsFolder: './drizzle' });
    const { default: transactionsRoutes } = await import(
        '../app/api/[[...route]]/transactionsRoutes.ts'
    );
    const { auditMutationMiddleware } = await import('../lib/audit-hono.ts');
    app = new Hono()
        .basePath('/api')
        .use('*', auditMutationMiddleware)
        .route('/transactions', transactionsRoutes);
    // A test below makes it fail on purpose; keep the output readable.
    app.onError((_error, ctx) => ctx.json({ error: 'Failed.' }, 500));
});

after(async () => {
    hooks.deregister();
    await pg.close();
});

beforeEach(async () => {
    globalThis.bulkFixtureUser = 'u';
    beforeBatch = null;
    await pg.exec(`
    drop trigger if exists fail_audit on audit_events;
    truncate accounts, customers, transactions, tags, transaction_tags,
        transaction_status_history, documents, document_transaction_links,
        document_types, accounting_periods, settings, audit_events cascade;

    insert into settings(user_id, double_entry_mode) values ('u', true);
    insert into accounts(id, name, user_id, code, account_class, account_type, is_read_only) values
        ('bank',   'Bank',       'u', '100', 'asset',   'neutral', false),
        ('costs',  'Costs',      'u', '400', 'expense', 'neutral', false),
        ('travel', 'Travel',     'u', '410', 'expense', 'debit',   false),
        ('group',  'Expenses',   'u', '4',   'expense', 'neutral', true),
        ('vbank',  'Their bank', 'v', '100', 'asset',   'neutral', false);
    insert into accounting_periods(id, user_id, start_date, end_date, status) values
        ('closed', 'u', '2025-01-01', '2025-12-31', 'closed'),
        ('theirs', 'v', '2026-01-01', '2026-12-31', 'closed');
    insert into customers(id, name, user_id) values ('acme', 'Acme d.o.o.', 'u');
    insert into tags(id, name, user_id) values
        ('fuel', 'Fuel', 'u'), ('car', 'Car', 'u'), ('vtag', 'Theirs', 'v');

    insert into transactions(id, date, amount, payee, payee_customer_id, status, account_id, debit_account_id, credit_account_id, split_group_id, split_type, status_changed_by, deleted_at) values
        ('d1', '2026-01-10', 1000, 'Konzum', null,   'draft',      null, null,    'bank', null, null, 'u', null),
        ('p1', '2026-01-11', 1000, 'Konzum', null,   'pending',    null, 'costs', 'bank', null, null, 'u', null),
        ('p2', '2026-01-12', 1000, null,     'acme', 'pending',    null, 'costs', 'bank', null, null, 'u', null),
        ('p3', '2026-01-13', 1000, null,     null,   'pending',    null, 'costs', 'bank', null, null, 'u', null),
        ('c1', '2026-01-14', 1000, 'Konzum', null,   'completed',  null, 'costs', 'bank', null, null, 'u', null),
        ('c2', '2026-01-15', 1000, 'Konzum', null,   'completed',  null, 'costs', 'bank', null, null, 'u', null),
        ('r1', '2026-01-16', 1000, 'Konzum', null,   'reconciled', null, 'costs', 'bank', null, null, 'u', null),
        ('o1', '2025-06-10', 1000, 'Konzum', null,   'pending',    null, 'costs', 'bank', null, null, 'u', null),
        ('a1', '2026-01-17', -500, 'Konzum', null,   'pending',    'bank', null,  null,   null, null, 'u', null),
        ('x1', '2026-01-18', 1000, 'Konzum', null,   'pending',    null, 'costs', 'bank', null, null, 'u', '2026-01-19'),
        ('s0', '2026-01-20', 3000, 'Konzum', null,   'pending',    null, null,    'bank', 'g',  'parent', 'u', null),
        ('s1', '2026-01-20', 1000, 'Konzum', null,   'pending',    null, 'costs', 'bank', 'g',  'child',  'u', null),
        ('s2', '2026-01-20', 2000, 'Konzum', null,   'completed',  null, 'costs', 'bank', 'g',  'child',  'u', null),
        ('v1', '2026-01-21', 1000, 'Konzum', null,   'pending',    null, null,    'vbank', null, null, 'v', null);
    insert into transaction_tags(id, transaction_id, tag_id) values
        ('tt1', 'p1', 'fuel'), ('tt2', 'r1', 'car');
    `);
});

const query = async (text, params) => (await pg.query(text, params)).rows;
const post = (path, body) =>
    app.request(`/api/transactions/${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
    });
const read = async (response) => {
    assert.equal(response.status, 200, await response.clone().text());
    return (await response.json()).data;
};
const preview = async (ids, change) =>
    read(await post('bulk-update/preview', { ids, change }));
const apply = async (ids, change) =>
    read(await post('bulk-update', { ids, change }));
/** Previews, then applies, and checks that they agree. */
const change = async (ids, values) => {
    const expected = await preview(ids, values);
    const result = await apply(ids, values);
    assert.deepEqual(result, expected);
    return result;
};
const column = async (name) =>
    Object.fromEntries(
        (
            await query(
                `select id, ${name} as value from transactions order by id`,
            )
        ).map(({ id, value }) => [id, value]),
    );
const tagsOf = async (id) =>
    (
        await query(
            'select tag_id from transaction_tags where transaction_id = $1 order by tag_id',
            [id],
        )
    ).map(({ tag_id }) => tag_id);
/** Everything a change could touch, to compare before and after. */
const snapshot = async () => ({
    transactions: await query('select * from transactions order by id'),
    tags: await query('select * from transaction_tags order by id'),
    history: await query(
        'select * from transaction_status_history order by id',
    ),
    audit: await query('select * from audit_events order by id'),
});
const auditGroups = async () =>
    groupAuditRequests(
        (
            await query(
                'select * from audit_events order by created_at desc, id desc',
            )
        ).map((event) => ({
            id: event.id,
            userId: event.user_id,
            actorType: event.actor_type,
            actor: { name: 'Ana', isYou: true },
            action: event.action,
            resourceType: event.resource_type,
            resourceId: event.resource_id,
            resourceLabel: event.resource_label,
            before: event.before,
            after: event.after,
            fieldDelta: event.field_delta,
            sourceMetadata: event.source_metadata,
            requestId: event.request_id,
            createdAt: event.created_at,
        })),
    );

const ALL = ['d1', 'p1', 'p2', 'p3', 'c1', 'c2', 'r1', 'o1', 'a1', 'x1', 'v1'];
const complete = { type: 'status', status: 'completed' };

test('needs a signed-in user and a sensible change', async () => {
    for (const path of ['bulk-update', 'bulk-update/preview']) {
        globalThis.bulkFixtureUser = null;
        assert.equal(
            (await post(path, { ids: ['p1'], change: complete })).status,
            401,
        );
        globalThis.bulkFixtureUser = 'u';
        for (const body of [
            { ids: [], change: complete },
            { ids: Array(501).fill('p1'), change: complete },
            { ids: ['p1'], change: { type: 'status', status: 'draft' } },
            { ids: ['p1'], change: { type: 'tags', add: [], remove: [] } },
            {
                ids: ['p1'],
                change: { type: 'tags', add: ['fuel'], remove: ['fuel'] },
            },
            { ids: ['p1'], change: { type: 'accounts' } },
            {
                ids: ['p1'],
                change: {
                    type: 'accounts',
                    debitAccountId: 'bank',
                    creditAccountId: 'bank',
                },
            },
        ]) {
            assert.equal((await post(path, body)).status, 400);
        }
    }
});

test('the preview saves nothing and isn’t logged', async () => {
    const before = await snapshot();
    await preview(ALL, complete);
    await preview(ALL, { type: 'tags', add: ['car'], remove: ['fuel'] });
    await preview(ALL, { type: 'accounts', debitAccountId: 'travel' });
    assert.deepEqual(await snapshot(), before);
});

test('status: moves what it can and says why the rest stay', async () => {
    const before = await column('status');
    assert.deepEqual(await change(ALL, complete), {
        updated: 2,
        promoted: 0,
        skipped: [
            { reason: 'unchanged', count: 2 },
            { reason: 'closed-period', count: 1 },
            { reason: 'not-next', count: 2 },
            { reason: 'no-customer', count: 1 },
            { reason: 'no-accounts', count: 1 },
            // The deleted one, and another user's.
            { reason: 'missing', count: 2 },
        ],
    });
    assert.deepEqual(await column('status'), {
        ...before,
        p1: 'completed',
        p2: 'completed',
    });
    assert.deepEqual(
        await query(
            'select transaction_id, from_status, to_status, changed_by, notes from transaction_status_history order by transaction_id',
        ),
        ['p1', 'p2'].map((id) => ({
            transaction_id: id,
            from_status: 'pending',
            to_status: 'completed',
            changed_by: 'u',
            notes: null,
        })),
    );
});

test('status: a split moves its parts, not itself', async () => {
    assert.deepEqual(await change(['s0'], complete), {
        updated: 1,
        promoted: 0,
        skipped: [{ reason: 'unchanged', count: 1 }],
    });
    const statuses = await column('status');
    assert.deepEqual(
        [statuses.s0, statuses.s1, statuses.s2],
        ['pending', 'completed', 'completed'],
    );
    // Selecting the parts along with it counts them once.
    await query(`update transactions set status = 'pending' where id = 's1'`);
    assert.equal((await change(['s0', 's1', 's2'], complete)).updated, 1);
});

test('reconciled: agrees with the check for a single transaction', async () => {
    await pg.exec(`
    update settings set reconciliation_conditions = '["hasReceipt"]',
        required_document_type_ids = '["inv","rec"]', min_required_documents = 1
        where user_id = 'u';
    insert into document_types(id, user_id, name) values
        ('inv', 'u', 'Invoice'), ('rec', 'u', 'Receipt'), ('oth', 'u', 'Other');
    insert into documents(id, file_name, file_size, mime_type, document_type_id, uploaded_by, storage_path, transaction_id, is_deleted) values
        ('doc1', 'a.pdf', 1, 'application/pdf', 'inv', 'u', 'x/a', 'c1', false),
        -- Not enough: another type, a deleted one, another user's.
        ('doc2', 'b.pdf', 1, 'application/pdf', 'oth', 'u', 'x/b', 'c2', false),
        ('doc3', 'c.pdf', 1, 'application/pdf', 'inv', 'u', 'x/c', 'c2', true),
        ('doc4', 'd.pdf', 1, 'application/pdf', 'inv', 'v', 'x/d', 'c2', false),
        -- On the split itself, through a link: counts for its parts.
        ('doc5', 'e.pdf', 1, 'application/pdf', 'rec', 'u', 'x/e', null, false);
    insert into document_transaction_links(id, document_id, transaction_id) values
        ('l1', 'doc5', 's0');
    `);
    const singles = {};
    for (const id of ['c1', 'c2', 's2', 'v1']) {
        const response = await app.request(
            `/api/transactions/${id}/can-reconcile`,
        );
        const body = await response.json();
        singles[id] = (body.data ?? body).isReconciled;
    }
    assert.deepEqual(singles, { c1: true, c2: false, s2: true, v1: false });

    assert.deepEqual(
        await change(['c1', 'c2', 's2'], {
            type: 'status',
            status: 'reconciled',
        }),
        {
            updated: 2,
            promoted: 0,
            skipped: [{ reason: 'documents', count: 1 }],
        },
    );
    const statuses = await column('status');
    assert.deepEqual(
        [statuses.c1, statuses.c2, statuses.s2],
        ['reconciled', 'completed', 'reconciled'],
    );
});

test('tags: adds and removes, and keeps the others', async () => {
    assert.deepEqual(
        await change(['p1', 'p2', 'r1', 'o1'], {
            type: 'tags',
            add: ['car'],
            remove: ['fuel'],
        }),
        {
            updated: 2,
            promoted: 0,
            skipped: [
                { reason: 'unchanged', count: 1 },
                { reason: 'closed-period', count: 1 },
            ],
        },
    );
    assert.deepEqual(await tagsOf('p1'), ['car']);
    assert.deepEqual(await tagsOf('p2'), ['car']);
    assert.deepEqual(await tagsOf('r1'), ['car']);
    assert.deepEqual(await tagsOf('o1'), []);

    await change(['r1', 's0'], { type: 'tags', add: ['fuel'], remove: [] });
    assert.deepEqual(await tagsOf('r1'), ['car', 'fuel']);
    assert.deepEqual(await tagsOf('s0'), []);
    assert.deepEqual(await tagsOf('s1'), ['fuel']);
    assert.deepEqual(await tagsOf('s2'), ['fuel']);
});

test('tags: submitting twice at once adds each tag once', async () => {
    const body = {
        ids: ['p1', 'p2'],
        change: { type: 'tags', add: ['car'], remove: [] },
    };
    const responses = await Promise.all([
        post('bulk-update', body),
        post('bulk-update', body),
    ]);
    assert.deepEqual(responses.map(({ status }) => status).sort(), [200, 409]);
    assert.deepEqual(await tagsOf('p1'), ['car', 'fuel']);
    assert.deepEqual(await tagsOf('p2'), ['car']);
});

test('accounts: changes one side and leaves locked ones alone', async () => {
    const before = await column('debit_account_id');
    const credit = await column('credit_account_id');
    assert.deepEqual(
        await change([...ALL, 's0', 's1'], {
            type: 'accounts',
            debitAccountId: 'travel',
        }),
        {
            updated: 5,
            promoted: 0,
            skipped: [
                { reason: 'closed-period', count: 1 },
                { reason: 'locked', count: 3 },
                { reason: 'split', count: 1 },
                { reason: 'single-account', count: 1 },
                { reason: 'missing', count: 2 },
            ],
        },
    );
    assert.deepEqual(await column('debit_account_id'), {
        ...before,
        d1: 'travel',
        p1: 'travel',
        p2: 'travel',
        p3: 'travel',
        s1: 'travel',
    });
    assert.deepEqual(await column('credit_account_id'), credit);
    assert.equal((await column('status')).d1, 'draft');
});

test('accounts: a finished draft moves on when the setting says so', async () => {
    await query(`update settings set auto_draft_to_pending = true`);
    const result = await change(['d1', 'p1'], {
        type: 'accounts',
        debitAccountId: 'travel',
    });
    assert.deepEqual(result, { updated: 2, promoted: 1, skipped: [] });
    assert.equal((await column('status')).d1, 'pending');
    assert.deepEqual(
        await query(
            'select transaction_id, to_status, notes from transaction_status_history',
        ),
        [
            {
                transaction_id: 'd1',
                to_status: 'pending',
                notes: 'Automatic status change',
            },
        ],
    );
});

test('only the user’s own, usable tags and accounts are accepted', async () => {
    const before = await snapshot();
    for (const values of [
        { type: 'tags', add: ['vtag'], remove: [] },
        { type: 'tags', add: [], remove: ['nope'] },
        { type: 'accounts', debitAccountId: 'vbank' },
        { type: 'accounts', debitAccountId: 'group' },
        // Debit-only.
        { type: 'accounts', creditAccountId: 'travel' },
    ]) {
        for (const path of ['bulk-update', 'bulk-update/preview']) {
            const response = await post(path, { ids: ['p1'], change: values });
            assert.equal(response.status, 400, JSON.stringify(values));
        }
    }
    // Another user's transaction alone: nothing to change, nothing logged.
    const response = await post('bulk-update', {
        ids: ['v1'],
        change: complete,
    });
    assert.equal(response.status, 409);
    assert.deepEqual(await snapshot(), before);
});

test('a transaction that changes in the meantime is left alone', async () => {
    beforeBatch = () =>
        pg.exec(`
            update transactions set payee = 'Edited' where id = 'p1';
            insert into accounting_periods(id, user_id, start_date, end_date, status)
                values ('new', 'u', '2026-01-13', '2026-01-13', 'closed');
            update transactions set payee_customer_id = 'acme' where id = 'p3';
        `);
    await query(
        `update transactions set payee_customer_id = 'acme' where id = 'p3'`,
    );
    assert.deepEqual(await apply(['p1', 'p2', 'p3'], complete), {
        updated: 1,
        promoted: 0,
        skipped: [{ reason: 'changed', count: 2 }],
    });
    const statuses = await column('status');
    assert.deepEqual(
        [statuses.p1, statuses.p2, statuses.p3],
        ['pending', 'completed', 'pending'],
    );
    const logged = await query(
        `select resource_id from audit_events where action = 'status_change'`,
    );
    assert.deepEqual(logged, [{ resource_id: 'p2' }]);
});

test('a failure anywhere saves nothing', async () => {
    await pg.exec(`
        create or replace function fail_audit() returns trigger as
            $$ begin raise exception 'no audit'; end $$ language plpgsql;
        create trigger fail_audit before insert on audit_events
            for each row execute function fail_audit();
    `);
    const before = await snapshot();
    for (const values of [
        complete,
        { type: 'tags', add: ['car'], remove: ['fuel'] },
        { type: 'accounts', debitAccountId: 'travel' },
    ]) {
        const response = await post('bulk-update', {
            ids: ['p1', 'p2'],
            change: values,
        });
        assert.equal(response.status, 500);
    }
    assert.deepEqual(await snapshot(), before);
});

test('the audit log reads as one change, with old and new values', async () => {
    await apply(['p1', 'p2'], complete);
    let [group, ...others] = await auditGroups();
    assert.equal(others.length, 0);
    assert.equal(
        summarizeAuditRequest(group.events),
        '2 transactions marked completed by you',
    );
    assert.deepEqual(
        group.events.map(({ resourceLabel }) => resourceLabel).sort(),
        ['Acme d.o.o.', 'Konzum'],
    );

    await query('delete from audit_events');
    await apply(['d1', 'p1', 's1'], {
        type: 'accounts',
        debitAccountId: 'travel',
    });
    [group, ...others] = await auditGroups();
    assert.equal(others.length, 0);
    assert.equal(
        summarizeAuditRequest(group.events),
        '2 transactions updated by you',
    );
    const part = group.events.find(({ resourceId }) => resourceId === 's1');
    assert.deepEqual(
        formatAuditEvent(part, {
            references: { costs: 'Costs', travel: 'Travel' },
        }).changes.map(({ before, after }) => ({ before, after })),
        [{ before: 'Costs', after: 'Travel' }],
    );

    await query('delete from audit_events');
    await apply(['r1'], { type: 'tags', add: ['fuel'], remove: ['car'] });
    [group] = await auditGroups();
    assert.deepEqual(
        [group.events[0].before, group.events[0].after],
        [{ tagIds: ['car'] }, { tagIds: ['fuel'] }],
    );
});
