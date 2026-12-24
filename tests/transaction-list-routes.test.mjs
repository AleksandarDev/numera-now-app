/**
 * The Transactions list a page at a time, against a real Postgres (PGlite,
 * every migration applied):
 * - the pages put together are the whole list, in order, with no split cut;
 * - each row says what it would say in the full list;
 * - the export and the attention count follow the same filters;
 * - other users' transactions never show.
 */

import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { after, before, beforeEach, test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { Hono } from 'hono';
import { withSplitDetails } from '../lib/transaction-list.ts';

const pg = new PGlite();
let queries = 0;
const db = drizzle(pg, { logger: { logQuery: () => queries++ } });

const hooks = registerHooks({
    resolve(specifier, context, next) {
        if (
            specifier.endsWith('/db/drizzle') ||
            specifier.endsWith('/db/drizzle.ts')
        ) {
            return {
                shortCircuit: true,
                url: 'data:text/javascript,export const db=globalThis.listFixtureDb',
            };
        }
        if (specifier === '@hono/clerk-auth') {
            return {
                shortCircuit: true,
                url: `data:text/javascript,${encodeURIComponent(
                    'export const clerkMiddleware=()=>async(c,next)=>next();export const getAuth=()=>({userId:globalThis.listFixtureUser});',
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
    globalThis.listFixtureDb = db;
    await migrate(db, { migrationsFolder: './drizzle' });
    const { default: transactionsRoutes } = await import(
        '../app/api/[[...route]]/transactionsRoutes.ts'
    );
    app = new Hono()
        .basePath('/api')
        .route('/transactions', transactionsRoutes);

    // Forty plain rows, two to a day, with a split every tenth day.
    await pg.exec(`
    insert into settings(user_id, required_document_type_ids, min_required_documents) values ('u', '["invoice"]', 0);
    insert into accounts(id, name, user_id, code, account_class) values
        ('bank',  'Bank',       'u', '100', 'asset'),
        ('costs', 'Costs',      'u', '400', 'expense'),
        ('fuel',  'Fuel',       'u', '410', 'expense'),
        ('vbank', 'Their bank', 'v', '100', 'asset');
    insert into customers(id, name, user_id) values ('acme', 'Acme d.o.o.', 'u'), ('ina', 'INA d.d.', 'u');
    insert into tags(id, name, user_id) values ('car', 'Car', 'u'), ('trip', 'Trip', 'u');
    insert into document_types(id, name, user_id) values ('invoice', 'Invoice', 'u');

    insert into transactions(id, date, amount, payee, payee_customer_id, status, debit_account_id, credit_account_id, status_changed_by)
    select 'r' || lpad(n::text, 2, '0'),
        timestamp '2026-01-01' + (n / 2) * interval '1 day',
        n * 1000,
        case when n % 3 = 0 then 'Konzum' end,
        case when n % 3 = 1 then 'acme' when n % 3 = 2 then 'ina' end,
        (array['draft', 'pending', 'completed', 'reconciled'])[n % 4 + 1],
        'costs', 'bank', 'u'
    from generate_series(0, 39) as n;

    insert into transactions(id, date, amount, payee, payee_customer_id, status, debit_account_id, credit_account_id, split_group_id, split_type, status_changed_by) values
        ('sa',  '2026-01-05', 60000, 'Card', null,   'pending',   null,    'bank', 'a', 'parent', 'u'),
        ('sa1', '2026-01-05', 20000, 'Card', 'acme', 'completed', 'costs', 'bank', 'a', 'child',  'u'),
        ('sa2', '2026-01-05', 40000, 'Card', 'ina',  'pending',   'fuel',  'bank', 'a', 'child',  'u'),
        ('sb',  '2026-01-15', 90000, 'Card', null,   'completed', null,    'bank', 'b', 'parent', 'u'),
        ('sb1', '2026-01-15', 30000, 'Card', null,   'completed', 'costs', 'bank', 'b', 'child',  'u'),
        ('sb2', '2026-01-15', 30000, 'Card', null,   'completed', 'costs', 'bank', 'b', 'child',  'u'),
        ('sb3', '2026-01-15', 30000, 'Bolt', null,   'completed', 'fuel',  'bank', 'b', 'child',  'u'),
        ('v1',  '2026-01-10', 1000,  'Konzum', null, 'pending',   null,    'vbank', null, null,   'v');
    insert into transactions(id, date, amount, payee, status, credit_account_id, status_changed_by, deleted_at) values
        ('gone', '2026-01-10', 1000, 'Konzum', 'pending', 'bank', 'u', '2026-01-11'),
        ('late', '2026-03-10', 1000, 'Konzum', 'pending', 'bank', 'u', null);
    insert into transaction_tags(id, transaction_id, tag_id) values
        ('t1', 'r05', 'car'), ('t2', 'r06', 'trip'), ('t3', 'sb1', 'trip');
    insert into documents(id, file_name, file_size, mime_type, document_type_id, transaction_id, storage_path, uploaded_by) values
        ('doc', 'a.pdf', 1, 'application/pdf', 'invoice', 'sa1', 'a', 'u');
    `);
});

after(async () => {
    hooks.deregister();
    await pg.close();
});

beforeEach(() => {
    globalThis.listFixtureUser = 'u';
});

const JANUARY = { from: '2026-01-01', to: '2026-01-31' };
const get = (path, query) =>
    app.request(`/api/transactions${path}?${new URLSearchParams(query)}`);
const read = async (path, query) => {
    const response = await get(path, query);
    assert.equal(response.status, 200, await response.clone().text());
    return (await response.json()).data;
};
/** Every page of a list, checking the page numbers on the way. */
const readPages = async (query, pageSize) => {
    const pages = [];
    for (let page = 1; ; page++) {
        const data = await read('/page', {
            ...JANUARY,
            ...query,
            page,
            pageSize,
        });
        assert.equal(data.page, page);
        pages.push(data.rows);
        if (!data.hasNextPage) return pages;
    }
};
const idsOf = (rows) => rows.map(({ id }) => id);

test('needs a signed-in user and a sensible request', async () => {
    globalThis.listFixtureUser = null;
    assert.equal((await get('/page', { pageSize: 10 })).status, 401);
    assert.equal((await get('/export', { format: 'csv' })).status, 401);
    globalThis.listFixtureUser = 'u';
    for (const query of [
        {},
        { pageSize: 0 },
        { pageSize: 201 },
        { pageSize: 10, page: 0 },
        { pageSize: 10, sort: 'notes' },
        { pageSize: 10, status: 'paid' },
        { pageSize: 10, from: 'last week' },
    ]) {
        assert.equal((await get('/page', query)).status, 400);
    }
    assert.equal((await get('/export', { format: 'pdf' })).status, 400);
});

test('the pages together are the full list, row for row', async () => {
    const full = withSplitDetails(await read('', JANUARY));
    assert.equal(full.length, 47);
    for (const size of [1, 7, 10, 200]) {
        const pages = await readPages({}, size);
        assert.deepEqual(pages.flat(), full);
        for (const rows of pages) {
            // A page is never cut inside a split.
            const splits = new Set(
                rows.flatMap((row) => row.splitGroupId ?? []),
            );
            for (const split of splits) {
                assert.equal(
                    rows.filter((row) => row.splitGroupId === split).length,
                    full.filter((row) => row.splitGroupId === split).length,
                );
            }
            assert.ok(rows.length <= Math.max(size, 4));
        }
    }
});

test('a long period costs a fixed number of queries', async () => {
    queries = 0;
    await read('/page', { ...JANUARY, from: '2026-01-15', pageSize: 200 });
    const short = queries;
    queries = 0;
    await read('/page', { ...JANUARY, pageSize: 200 });
    assert.equal(queries, short);
    assert.ok(short <= 7, `${short} queries`);
});

test('search, status and account narrow the pages', async () => {
    const find = async (query) => idsOf((await readPages(query, 5)).flat());
    // Linked customers and plain payees are both found.
    const konzum = await find({ search: 'konzum' });
    assert.equal(konzum.length, 14);
    assert.ok(!konzum.includes('v1') && !konzum.includes('gone'));
    assert.deepEqual(await find({ search: 'bolt' }), ['sb', 'sb3']);

    // The parent shows its lowest part, and still sums up all of them.
    const [pending] = await readPages({ status: 'pending' }, 200);
    const parent = pending.find(({ id }) => id === 'sa');
    assert.equal(parent.splitSummary.totalAmount, 60000);
    assert.deepEqual(parent.splitSummary.customers, [
        'Acme d.o.o.',
        'INA d.d.',
    ]);
    assert.ok(pending.some(({ id }) => id === 'sa2'));
    assert.ok(!pending.some(({ id }) => id === 'sa1'));

    // Parts of splits, without parents: newest first, each split together.
    assert.deepEqual(await find({ accountId: 'fuel' }), ['sb3', 'sa2']);
    assert.deepEqual(
        await find({ payeeCustomerId: 'acme', search: 'ina' }),
        [],
    );
});

test('sorting covers the whole period, not one page', async () => {
    const sorted = async (sort, order) =>
        (await readPages({ sort, order }, 6)).flat();
    const amounts = (await sorted('amount', 'desc'))
        .filter((row) => row.splitType !== 'child')
        .map((row) => row.splitSummary?.totalAmount ?? row.amount);
    assert.deepEqual(
        amounts,
        [...amounts].sort((a, b) => b - a),
    );
    assert.deepEqual(idsOf(await sorted('amount', 'desc')).slice(0, 5), [
        'sb',
        'sb1',
        'sb2',
        'sb3',
        'sa',
    ]);
    // Tags aren't in the light rows.
    assert.deepEqual(idsOf(await sorted('tags', 'desc')).slice(0, 6), [
        'sb',
        'sb1',
        'sb2',
        'sb3',
        'r06',
        'r05',
    ]);
    assert.equal(idsOf(await sorted('date', 'asc'))[0], 'r00');
});

test('"needs attention" filters like the count beside it', async () => {
    const count = await read('/attention', { ...JANUARY, accountId: 'fuel' });
    assert.deepEqual([count.total, count.missingDocuments], [2, 1]);
    const find = async (attention) =>
        idsOf((await readPages({ attention, accountId: 'fuel' }, 5)).flat());
    // One split's document counts for all of its parts.
    assert.deepEqual(await find('1'), ['sb3', 'sa2']);
    assert.deepEqual(await find('documents'), ['sb3']);
    const all = await read('/attention', JANUARY);
    const rows = (await readPages({ attention: '1' }, 9)).flat();
    assert.equal(rows.length, all.total);
    assert.equal(
        (await readPages({ attention: 'documents' }, 9)).flat().length,
        all.missingDocuments,
    );
});

test('a page past the end is the last page', async () => {
    const last = await read('/page', { ...JANUARY, page: 99, pageSize: 10 });
    assert.equal(last.hasNextPage, false);
    assert.ok(last.page < 99 && last.rows.length > 0);
    assert.deepEqual(
        await read('/page', {
            ...JANUARY,
            page: 4,
            pageSize: 10,
            search: 'nobody',
        }),
        { rows: [], page: 1, hasNextPage: false },
    );
});

test('the export has every matching row, in currency units', async () => {
    const { count, content } = await read('/export', {
        ...JANUARY,
        search: 'konzum',
        format: 'csv',
    });
    const lines = content.split('\n');
    assert.equal(count, 14);
    assert.equal(lines.length, 15);
    assert.equal(lines[1], '2026-01-20,Konzum,39.00,reconciled,Bank,');
    const none = await read('/export', {
        ...JANUARY,
        search: 'nobody',
        format: 'md',
    });
    assert.equal(none.count, 0);
});
