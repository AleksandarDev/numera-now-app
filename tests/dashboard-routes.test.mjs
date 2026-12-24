/**
 * The dashboard's server routes against a real Postgres (PGlite, every
 * migration applied) and made-up books:
 * - `/summary`: monthly buckets add up to the period totals, and Cash
 *   agrees with the account ledgers' closing balances;
 * - `/transactions/attention`: each count matches the Transactions list
 *   filter it links to, run on the list endpoint's own rows;
 * - `/dashboard`: a saved "Balance" card is converted when read, and a tab
 *   still on the old version can save one.
 */

import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { after, before, test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import {
    getAttentionByRow,
    getDisplayStatuses,
    matchesAttentionFilter,
} from '../lib/transaction-attention.ts';

const pg = new PGlite();
const db = drizzle(pg);

// The routes read `db` from `@/db/drizzle` and the user from Clerk; give
// them the fixture database and user `u`.
const hooks = registerHooks({
    resolve(specifier, context, next) {
        if (
            specifier.endsWith('/db/drizzle') ||
            specifier.endsWith('/db/drizzle.ts')
        ) {
            return {
                shortCircuit: true,
                url: 'data:text/javascript,export const db=globalThis.dashboardFixtureDb',
            };
        }
        if (specifier === '@hono/clerk-auth') {
            return {
                shortCircuit: true,
                url: `data:text/javascript,${encodeURIComponent(
                    "export const clerkMiddleware=()=>async(c,next)=>next();export const getAuth=()=>({userId:'u'});",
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

let summaryRoutes;
let transactionsRoutes;
let accountsRoutes;
let dashboardRoutes;

const PERIOD = 'from=2026-01-01&to=2026-03-31';

before(async () => {
    globalThis.dashboardFixtureDb = db;
    await migrate(db, { migrationsFolder: './drizzle' });
    await pg.exec(`
    insert into settings(user_id, double_entry_mode, required_document_type_ids)
        values ('u', true, '["inv"]');
    insert into accounts(id, name, user_id, code, account_class, is_read_only, opening_balance) values
        ('grp',    'Cash and bank', 'u', '10',   'asset',     true,  0),
        ('bank',   'Bank',          'u', '1000', 'asset',     false, 100000),
        ('till',   'Till',          'u', '1010', 'asset',     false, 0),
        ('sales',  'Sales',         'u', '7000', 'income',    false, 0),
        ('rent',   'Rent',          'u', '4000', 'expense',   false, 0),
        ('legacy', 'Old wallet',    'u', null,   null,        false, 0),
        ('vbank',  'Their bank',    'v', '1000', 'asset',     false, 555000),
        ('vsales', 'Their sales',   'v', '7000', 'income',    false, 0);
    insert into customers(id, name, user_id) values ('acme', 'Acme d.o.o.', 'u');
    insert into document_types(id, user_id, name) values ('inv', 'u', 'Invoice');
    insert into tags(id, name, user_id) values ('office', 'Office', 'u'), ('income-tag', 'Sales', 'u');

    insert into transactions(id, date, amount, payee, payee_customer_id, status, account_id, debit_account_id, credit_account_id, split_group_id, split_type, deleted_at) values
        -- Before the period: carried into Cash.
        ('prior', '2025-12-15', 20000, 'Acme', 'acme', 'completed', null, 'bank', 'sales', null, null, null),
        -- January: a sale and the rent.
        ('t1', '2026-01-10', 50000, 'Acme', 'acme', 'completed', null, 'bank', 'sales', null, null, null),
        ('t2', '2026-01-20', 30000, 'Landlord', null, 'pending', null, 'rent', 'bank', null, null, null),
        -- February: a transfer between cash accounts, a draft sale and a
        -- legacy single-entry payment.
        ('t3', '2026-02-05', 10000, null, null, 'pending', null, 'till', 'bank', null, null, null),
        ('t4', '2026-02-10', 99000, 'Draft Co', null, 'draft', null, 'bank', 'sales', null, null, null),
        ('t8', '2026-02-20', -7000, 'Shop', null, 'pending', 'legacy', null, null, null, null, null),
        -- March: a split sale (one child still a draft) and a rent refund.
        ('p',  '2026-03-01', 40000, 'Split Co', null, 'pending', null, 'bank', 'sales', 'g', 'parent', null),
        ('c1', '2026-03-01', 25000, 'Split Co', null, 'pending', null, 'bank', 'sales', 'g', 'child', null),
        ('c2', '2026-03-01', 15000, 'Split Co', null, 'draft', null, 'bank', 'sales', 'g', 'child', null),
        ('t5', '2026-03-15', 5000, 'Landlord', null, 'pending', null, 'bank', 'rent', null, null, null),
        -- Never counted: deleted, after the period, someone else's.
        ('t6', '2026-03-20', 77000, 'Gone', null, 'pending', null, 'bank', 'sales', null, null, '2026-03-21'),
        ('t7', '2026-04-02', 66000, 'Later', null, 'pending', null, 'bank', 'sales', null, null, null),
        ('tv', '2026-01-15', 88000, 'Theirs', null, 'pending', null, 'vbank', 'vsales', null, null, null);

    insert into transaction_tags(id, transaction_id, tag_id) values
        ('tt1', 't2', 'office'), ('tt2', 't1', 'income-tag');
    insert into documents(id, file_name, file_size, mime_type, document_type_id, transaction_id, uploaded_by, uploaded_at, storage_path)
        values ('d1', 'invoice.pdf', 128, 'application/pdf', 'inv', 't1', 'u', '2026-01-10', 'fake/d1');
    `);

    summaryRoutes = (await import('../app/api/[[...route]]/summaryRoutes.ts'))
        .default;
    transactionsRoutes = (
        await import('../app/api/[[...route]]/transactionsRoutes.ts')
    ).default;
    accountsRoutes = (await import('../app/api/[[...route]]/accountsRoutes.ts'))
        .default;
    dashboardRoutes = (
        await import('../app/api/[[...route]]/dashboardRoutes.ts')
    ).default;
});

after(async () => {
    hooks.deregister();
    await pg.close();
});

const getJson = async (routes, path) => {
    const response = await routes.request(path);
    assert.equal(
        response.status,
        200,
        `${path}: ${await response.clone().text()}`,
    );
    return (await response.json()).data;
};

test('summary: income, expenses and net follow the classification', async () => {
    const summary = await getJson(summaryRoutes, `/?${PERIOD}`);

    // t1 + c1 (the draft child doesn't count, nor does the split parent).
    assert.equal(summary.incomeAmount, 75000);
    // t2 + the legacy payment, less the refund.
    assert.equal(summary.expensesAmount, 32000);
    assert.equal(summary.netAmount, 43000);

    assert.deepEqual(
        summary.months.map(({ month, income, expenses, net }) => ({
            month,
            income,
            expenses,
            net,
        })),
        [
            { month: '2026-01', income: 50000, expenses: 30000, net: 20000 },
            { month: '2026-02', income: 0, expenses: 7000, net: -7000 },
            { month: '2026-03', income: 25000, expenses: -5000, net: 30000 },
        ],
    );

    // Spending by tag: only spending, so the income tag isn't there.
    assert.deepEqual(summary.tags, [{ name: 'Office', value: 30000 }]);
});

test('summary: the monthly bars add up to the totals', async () => {
    const summary = await getJson(summaryRoutes, `/?${PERIOD}`);
    const sum = (key) =>
        summary.months.reduce((total, month) => total + month[key], 0);

    assert.equal(sum('income'), summary.incomeAmount);
    assert.equal(sum('expenses'), summary.expensesAmount);
    assert.equal(sum('net'), summary.netAmount);

    const days = summary.days;
    assert.equal(
        days.reduce((total, day) => total + day.income, 0),
        summary.incomeAmount,
    );
});

test('summary: Cash matches the ledgers’ closing balances', async () => {
    const summary = await getJson(summaryRoutes, `/?${PERIOD}`);
    const bank = await getJson(accountsRoutes, `/bank/ledger?${PERIOD}`);
    const till = await getJson(accountsRoutes, `/till/ledger?${PERIOD}`);

    // Every asset account: bank and till; the unclassified legacy account
    // isn't cash in double-entry mode, and user v's bank never counts.
    assert.equal(summary.cashAccountCount, 2);
    assert.equal(summary.cashOpening, 120000);
    assert.equal(summary.cashAmount, bank.closingBalance + till.closingBalance);
    assert.equal(summary.cashAmount, 284000);
    assert.deepEqual(
        summary.months.map((month) => month.cash),
        [140000, 239000, 284000],
    );

    // One account, and a group adding up its sub-accounts.
    const bankOnly = await getJson(summaryRoutes, `/?${PERIOD}&accountId=bank`);
    assert.equal(bankOnly.cashAmount, bank.closingBalance);
    const group = await getJson(summaryRoutes, `/?${PERIOD}&accountId=grp`);
    assert.equal(group.cashAmount, summary.cashAmount);
});

test('attention: each count matches the list filter it links to', async () => {
    const counts = await getJson(transactionsRoutes, `/attention?${PERIOD}`);
    const rows = await getJson(transactionsRoutes, `/?${PERIOD}`);

    // The list filters, run on the list endpoint's rows as the browser does.
    const reasons = getAttentionByRow(rows);
    const matching = (filter) =>
        rows.filter((row) =>
            matchesAttentionFilter(reasons.get(row.id) ?? [], filter),
        ).length;
    const statuses = getDisplayStatuses(rows);
    const drafts = rows.filter((row) => statuses.get(row.id) === 'draft');

    assert.equal(counts.unlinkedPayees, matching('customer'));
    assert.equal(counts.missingDocuments, matching('documents'));
    assert.equal(counts.other, matching('other'));
    assert.equal(counts.drafts, drafts.length);
    assert.equal(counts.total, matching('1'));

    // And the numbers themselves.
    assert.equal(rows.length, 9);
    // Landlord ×2, Draft Co, Shop and the three split rows.
    assert.equal(counts.unlinkedPayees, 7);
    // t4, the draft child, and the split parent that shows it.
    assert.equal(counts.drafts, 3);
    assert.deepEqual(drafts.map((row) => row.id).sort(), ['c2', 'p', 't4']);
    // Every non-draft row but t1, which has its invoice.
    assert.equal(counts.missingDocuments, 6);
    // The transfer has no payee or customer, and the refund credits an
    // expense account. The rent paid from the bank is routine.
    assert.equal(counts.other, 2);
    assert.deepEqual(
        rows
            .filter((row) => reasons.get(row.id)?.includes('other'))
            .map((row) => row.id)
            .sort(),
        ['t3', 't5'],
    );
});

test('dashboard: a saved Balance card is read as Net or Cash, and saved back', async () => {
    // What a tab still on the old version saves: it must not fail.
    const oldLayout = [
        {
            id: 'b',
            type: 'financial-summary',
            summaryType: 'balance',
            colSpan: 2,
        },
        {
            id: 'b-bank',
            type: 'financial-summary',
            summaryType: 'balance',
            accountId: 'bank',
        },
        { id: 'i', type: 'financial-summary', summaryType: 'income' },
    ];
    const saved = await dashboardRoutes.request('/', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ widgets: oldLayout }),
    });
    assert.equal(saved.status, 200, await saved.clone().text());

    const expected = [
        { id: 'b', type: 'financial-summary', summaryType: 'net', colSpan: 2 },
        {
            id: 'b-bank',
            type: 'financial-summary',
            summaryType: 'cash',
            accountId: 'bank',
        },
        { id: 'i', type: 'financial-summary', summaryType: 'income' },
    ];
    const read = await getJson(dashboardRoutes, '/');
    assert.deepEqual(read.widgets, expected);

    // Written back, so the next read has nothing left to convert.
    const [row] = (
        await pg.query(
            "select widgets_config from dashboard_layouts where user_id = 'u'",
        )
    ).rows;
    assert.deepEqual(JSON.parse(row.widgets_config), expected);
});
