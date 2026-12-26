/**
 * Year closing against a real Postgres (PGlite, every migration applied) and
 * made-up books: `accountingPeriodsRoutes.ts`, and the closed-period checks
 * on writing and importing transactions. Every test keeps its own books under
 * its own user, so they can't see each other's entries.
 */

import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { after, before, test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import {
    getBalanceChange,
    getNormalBalance,
    getPosting,
} from '../lib/ledger.ts';

const pg = new PGlite();
const db = drizzle(pg);
// Creating a transaction uses Neon's batch, which PGlite doesn't have. In
// order is enough here: no test makes one fail part-way.
db.batch = async (statements) => {
    const results = [];
    for (const statement of statements) results.push(await statement);
    return results;
};

// The routes read `db` from `@/db/drizzle` and the user from Clerk; give
// them the fixture database and whichever user the test signed in as.
const hooks = registerHooks({
    resolve(specifier, context, next) {
        if (
            specifier.endsWith('/db/drizzle') ||
            specifier.endsWith('/db/drizzle.ts')
        ) {
            return {
                shortCircuit: true,
                url: 'data:text/javascript,export const db=globalThis.closingFixtureDb',
            };
        }
        if (specifier === '@hono/clerk-auth') {
            return {
                shortCircuit: true,
                url: `data:text/javascript,${encodeURIComponent(
                    'export const clerkMiddleware=()=>async(c,next)=>next();export const getAuth=()=>({userId:globalThis.closingFixtureUser});',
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

let periodRoutes;
let transactionsRoutes;
let importRoutes;
let summaryRoutes;
let accountsRoutes;

before(async () => {
    globalThis.closingFixtureDb = db;
    await migrate(db, { migrationsFolder: './drizzle' });
    const load = async (name) =>
        (await import(`../app/api/[[...route]]/${name}.ts`)).default;
    periodRoutes = await load('accountingPeriodsRoutes');
    transactionsRoutes = await load('transactionsRoutes');
    importRoutes = await load('importRoutes');
    summaryRoutes = await load('summaryRoutes');
    accountsRoutes = await load('accountsRoutes');
});

after(async () => {
    hooks.deregister();
    await pg.close();
});

const START = '2025-01-01';
const END = '2025-12-31';

// 2025 as a period can be stored. The wizard used to send its date picker's
// local midnights, here from Zagreb, and those rows are still there.
const DAYS_2025 = ['2025-01-01T00:00:00.000Z', '2025-12-31T00:00:00.000Z'];
const ZAGREB_2025 = ['2024-12-31T23:00:00.000Z', '2025-12-30T23:00:00.000Z'];
const STORED_2025 = [
    ['days', DAYS_2025],
    ['local midnights', ZAGREB_2025],
];

/**
 * Books for one user: a bank, two income and two expense accounts, the
 * profit and loss and retained earnings accounts, a 2025 period and the
 * given transactions. Account names are short; ids get the user as a prefix.
 */
const setUpBooks = async (
    user,
    {
        doubleEntry = true,
        transactions = [],
        period = DAYS_2025,
        status = 'open',
    },
) => {
    const id = (name) => (name ? `${user}-${name}` : null);
    await pg.query(
        'insert into settings(user_id, double_entry_mode) values ($1, $2)',
        [user, doubleEntry],
    );
    for (const [name, accountClass] of [
        ['bank', 'asset'],
        ['sales', 'income'],
        ['services', 'income'],
        ['rent', 'expense'],
        ['supplies', 'expense'],
        ['pl', 'equity'],
        ['re', 'equity'],
    ]) {
        await pg.query(
            'insert into accounts(id, name, user_id, account_class) values ($1, $2, $3, $4)',
            [id(name), name, user, accountClass],
        );
    }
    await pg.query(
        'insert into accounting_periods(id, user_id, start_date, end_date, status) values ($1, $2, $3, $4, $5)',
        [id('2025'), user, ...period, status],
    );
    for (const [index, row] of transactions.entries()) {
        await pg.query(
            `insert into transactions(id, date, amount, status, account_id, debit_account_id, credit_account_id, split_group_id, split_type, deleted_at, closing_period_id)
             values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
            [
                id(`t${index}`),
                row.date ?? '2025-06-15',
                row.amount,
                row.status ?? 'completed',
                id(row.account),
                id(row.debit),
                id(row.credit),
                row.splitType ? id('group') : null,
                row.splitType ?? null,
                row.deletedAt ?? null,
                row.closingPeriodId ?? null,
            ],
        );
    }

    const send = (routes, method, path, body) => {
        globalThis.closingFixtureUser = user;
        return routes.request(path, {
            method,
            headers: { 'content-type': 'application/json' },
            body: body && JSON.stringify(body),
        });
    };
    const post = (path, body) => send(periodRoutes, 'POST', path, body);

    return {
        id,
        send,
        createPeriod: (startDate, endDate) =>
            post('/', { startDate, endDate, status: 'open' }),
        preview: (body = {}) =>
            post('/preview-closing', {
                startDate: START,
                endDate: END,
                profitAndLossAccountId: id('pl'),
                retainedEarningsAccountId: id('re'),
                ...body,
            }),
        close: (body = {}) =>
            post('/create-closing-entries', {
                periodId: id('2025'),
                profitAndLossAccountId: id('pl'),
                retainedEarningsAccountId: id('re'),
                closingDate: END,
                ...body,
            }),
        /** Live closing entries of the period, read back from the database. */
        entries: async () =>
            (
                await pg.query(
                    `select amount, account_id, debit_account_id, credit_account_id, split_group_id
                     from transactions
                     where closing_period_id = $1 and deleted_at is null
                     order by payee`,
                    [id('2025')],
                )
            ).rows.map((row) => ({
                amount: row.amount,
                account: row.account_id?.slice(user.length + 1) ?? null,
                debit: row.debit_account_id?.slice(user.length + 1) ?? null,
                credit: row.credit_account_id?.slice(user.length + 1) ?? null,
                group: row.split_group_id,
            })),
        /** What the account ledger shows, over every posted transaction. */
        balance: async (name) => {
            const { rows } = await pg.query(
                `select t.amount, t.account_id, t.debit_account_id, t.credit_account_id, a.account_class
                 from transactions t join accounts a on a.id = $1
                 where $1 in (t.account_id, t.debit_account_id, t.credit_account_id)
                   and t.deleted_at is null and t.status <> 'draft'
                   and t.split_type is distinct from 'parent'`,
                [id(name)],
            );
            return rows.reduce(
                (total, row) =>
                    total +
                    getBalanceChange(
                        getPosting(
                            {
                                amount: row.amount,
                                accountId: row.account_id,
                                debitAccountId: row.debit_account_id,
                                creditAccountId: row.credit_account_id,
                            },
                            id(name),
                        ),
                        getNormalBalance(row.account_class),
                    ),
                0,
            );
        },
    };
};

const readData = async (response) => {
    assert.equal(response.status, 200, await response.clone().text());
    return (await response.json()).data;
};

const withoutGroup = (entries) =>
    entries
        .map(({ amount, account, debit, credit }) => ({
            amount,
            ...(account ? { account } : { debit, credit }),
        }))
        .sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1));

const assertEntries = (actual, expected) =>
    assert.deepEqual(
        withoutGroup(actual),
        withoutGroup(
            expected.map((entry) => ({
                account: null,
                debit: null,
                credit: null,
                ...entry,
            })),
        ),
    );

const sale = (amount, extra) => ({
    amount,
    debit: 'bank',
    credit: 'sales',
    ...extra,
});
const rent = (amount, extra) => ({
    amount,
    debit: 'rent',
    credit: 'bank',
    ...extra,
});

test('a profit: income 1000 and expenses 400 transfer 600', async () => {
    const books = await setUpBooks('profit', {
        transactions: [sale(700000), sale(300000), rent(400000)],
    });
    await readData(await books.close());

    const entries = await books.entries();
    assertEntries(entries, [
        { amount: 1000000, debit: 'sales', credit: 'pl' },
        { amount: 400000, debit: 'pl', credit: 'rent' },
        { amount: 600000, debit: 'pl', credit: 're' },
    ]);
    assert.equal(new Set(entries.map((entry) => entry.group)).size, 1);

    // The closed accounts are back at zero, and so is profit and loss.
    assert.equal(await books.balance('sales'), 0);
    assert.equal(await books.balance('rent'), 0);
    assert.equal(await books.balance('pl'), 0);
    assert.equal(await books.balance('re'), 600000);
});

test('a loss is taken out of retained earnings', async () => {
    const books = await setUpBooks('loss', {
        transactions: [sale(400000), rent(1000000)],
    });
    await readData(await books.close());

    assertEntries(await books.entries(), [
        { amount: 400000, debit: 'sales', credit: 'pl' },
        { amount: 1000000, debit: 'pl', credit: 'rent' },
        { amount: 600000, debit: 're', credit: 'pl' },
    ]);
    assert.equal(await books.balance('pl'), 0);
    assert.equal(await books.balance('re'), -600000);
});

test('returns are subtracted from the account they were posted to', async () => {
    const books = await setUpBooks('returns', {
        transactions: [
            sale(1000000),
            // A customer's money back, and a refund from the landlord.
            { amount: 100000, debit: 'sales', credit: 'bank' },
            rent(400000),
            { amount: 50000, debit: 'bank', credit: 'rent' },
            // Only returns this year: these close the other way around.
            { amount: 20000, debit: 'services', credit: 'bank' },
            { amount: 30000, debit: 'bank', credit: 'supplies' },
        ],
    });
    await readData(await books.close());

    assertEntries(await books.entries(), [
        { amount: 900000, debit: 'sales', credit: 'pl' },
        { amount: 20000, debit: 'pl', credit: 'services' },
        { amount: 350000, debit: 'pl', credit: 'rent' },
        { amount: 30000, debit: 'supplies', credit: 'pl' },
        { amount: 560000, debit: 'pl', credit: 're' },
    ]);
    for (const name of ['sales', 'services', 'rent', 'supplies', 'pl']) {
        assert.equal(await books.balance(name), 0, name);
    }
});

test('without a retained earnings account the result stays in P&L', async () => {
    const books = await setUpBooks('no-re', {
        transactions: [sale(1000000), rent(400000)],
    });
    await readData(await books.close({ retainedEarningsAccountId: undefined }));

    assert.equal((await books.entries()).length, 2);
    assert.equal(await books.balance('pl'), 600000);
});

test('single-entry mode reverses each account and posts the net result', async () => {
    const books = await setUpBooks('single', {
        doubleEntry: false,
        transactions: [
            { amount: 1000000, account: 'sales' },
            { amount: -100000, account: 'sales' },
            { amount: -400000, account: 'rent' },
            { amount: 50000, account: 'rent' },
        ],
    });
    const preview = await readData(await books.preview());
    assert.equal(preview.totalIncome, 900000);
    assert.equal(preview.totalExpenses, 350000);
    assert.equal(preview.netResult, 550000);

    await readData(await books.close());
    assertEntries(await books.entries(), [
        { amount: -900000, account: 'sales' },
        { amount: 350000, account: 'rent' },
        { amount: 550000, account: 'pl' },
    ]);
});

test('single-entry mode reads double entries by side too', async () => {
    // Books switched back to single entry keep their double entries.
    const books = await setUpBooks('mixed', {
        doubleEntry: false,
        transactions: [
            sale(1000000),
            rent(400000),
            { amount: -10000, account: 'rent' },
        ],
    });
    await readData(await books.close());
    assertEntries(await books.entries(), [
        { amount: -1000000, account: 'sales' },
        { amount: 410000, account: 'rent' },
        { amount: 590000, account: 'pl' },
    ]);
});

test('drafts, deleted rows, split parents and other dates don’t count', async () => {
    const books = await setUpBooks('skipped', {
        transactions: [
            sale(1000000, { splitType: 'parent' }),
            sale(600000, { splitType: 'child' }),
            sale(400000, { splitType: 'child' }),
            sale(99000, { status: 'draft' }),
            sale(77000, { deletedAt: '2025-07-01' }),
            sale(66000, { date: '2024-12-31' }),
            sale(55000, { date: '2026-01-01' }),
            // Both ends of the period are in it.
            rent(100000, { date: START }),
            rent(300000, { date: END }),
        ],
    });
    const preview = await readData(await books.preview());
    assert.equal(preview.netResult, 600000);
    assert.equal(preview.draftCount, 1);

    await readData(await books.close());
    assertEntries(await books.entries(), [
        { amount: 1000000, debit: 'sales', credit: 'pl' },
        { amount: 400000, debit: 'pl', credit: 'rent' },
        { amount: 600000, debit: 'pl', credit: 're' },
    ]);
});

for (const [field, message] of [
    ['profitAndLossAccountId', 'Profit and loss account not found.'],
    ['retainedEarningsAccountId', 'Retained earnings account not found.'],
]) {
    test(`another user's ${field} is rejected and nothing is written`, async () => {
        const mine = await setUpBooks(`mine-${field}`, {
            transactions: [sale(1000000), rent(400000)],
        });
        const theirs = await setUpBooks(`theirs-${field}`, {});

        for (const accountId of [theirs.id('pl'), 'no-such-account']) {
            for (const send of [mine.close, mine.preview]) {
                const response = await send({ [field]: accountId });
                assert.equal(response.status, 404);
                assert.deepEqual(await response.json(), { error: message });
            }
        }
        assert.deepEqual(await mine.entries(), []);
        assert.equal(await theirs.balance('pl'), 0);
    });
}

test('single-entry mode rejects another user’s account too', async () => {
    const mine = await setUpBooks('mine-single', {
        doubleEntry: false,
        transactions: [{ amount: 1000000, account: 'sales' }],
    });
    const theirs = await setUpBooks('theirs-single', { doubleEntry: false });

    const response = await mine.close({
        profitAndLossAccountId: theirs.id('pl'),
    });
    assert.equal(response.status, 404);
    assert.deepEqual(await mine.entries(), []);
});

test('the preview matches the entries that get created', async () => {
    const books = await setUpBooks('match', {
        transactions: [
            sale(1000000),
            { amount: 100000, debit: 'sales', credit: 'bank' },
            { amount: 250000, debit: 'bank', credit: 'services' },
            rent(400000),
            { amount: 50000, debit: 'bank', credit: 'rent' },
            sale(99000, { status: 'draft' }),
        ],
    });
    const preview = await readData(await books.preview());
    const created = await readData(await books.close());

    assert.equal(preview.totalIncome, 1150000);
    assert.equal(preview.totalExpenses, 350000);
    assert.equal(preview.netResult, 800000);

    const entryFor = (accountId, side) =>
        created.find((entry) => entry[side] === accountId);
    for (const account of preview.incomeAccounts) {
        assert.equal(
            entryFor(account.accountId, 'debitAccountId').amount,
            account.balance,
        );
    }
    for (const account of preview.expenseAccounts) {
        assert.equal(
            entryFor(account.accountId, 'creditAccountId').amount,
            account.balance,
        );
    }
    assert.equal(
        entryFor(books.id('re'), 'creditAccountId').amount,
        preview.netResult,
    );
    assert.equal(
        created.length,
        preview.incomeAccounts.length + preview.expenseAccounts.length + 1,
    );
});

for (const [name, body] of [
    ['on the last day', {}],
    ['on a day after the period', { closingDate: '2026-01-01' }],
    ['as drafts', { transactionStatus: 'draft' }],
]) {
    test(`closing twice, ${name}, adds nothing the second time`, async () => {
        const books = await setUpBooks(`twice-${name}`, {
            transactions: [sale(1000000), rent(400000)],
        });
        await readData(await books.close(body));
        const first = await books.entries();

        const again = await books.close(body);
        assert.equal(again.status, 409, await again.clone().text());
        assert.deepEqual(await books.entries(), first);
        assert.equal((await books.preview()).status, 409);

        // Once the entries are deleted, the period can be closed again.
        await pg.query(
            'update transactions set deleted_at = now() where closing_period_id = $1',
            [books.id('2025')],
        );
        await readData(await books.close(body));
        assertEntries(await books.entries(), first);
    });
}

test('last year’s closing entries dated this year aren’t closed again', async () => {
    const books = await setUpBooks('last-year', {
        transactions: [
            sale(1000000),
            // 2024 was closed on the first day of 2025.
            {
                amount: 500000,
                debit: 'sales',
                credit: 'pl',
                date: START,
                closingPeriodId: 'last-year-2024',
            },
        ],
    });
    await pg.query(
        "insert into accounting_periods(id, user_id, start_date, end_date, status) values ('last-year-2024', 'last-year', '2024-01-01', '2024-12-31', 'closed')",
    );

    assert.equal((await readData(await books.preview())).netResult, 1000000);
    await readData(await books.close());
    assertEntries(await books.entries(), [
        { amount: 1000000, debit: 'sales', credit: 'pl' },
        { amount: 1000000, debit: 'pl', credit: 're' },
    ]);
});

test('entries left behind by a deleted period still block a second close', async () => {
    const books = await setUpBooks('orphaned', {
        transactions: [
            sale(1000000),
            {
                amount: 1000000,
                debit: 'sales',
                credit: 'pl',
                date: END,
                closingPeriodId: 'a-deleted-period',
            },
        ],
    });

    assert.equal((await books.preview()).status, 409);
    assert.equal((await books.close()).status, 409);
    assert.deepEqual(await books.entries(), []);
});

test('a failure part-way writes no entries at all', async (t) => {
    t.mock.method(console, 'error', () => {}); // Hono logs the refusal.
    const books = await setUpBooks('atomic', {
        transactions: [sale(1000000), rent(400000)],
    });
    // Refuse the last entry, the transfer to retained earnings.
    await pg.exec(`
        create function refuse_transfer() returns trigger as $$
        begin
            if new.credit_account_id = 'atomic-re' then
                raise exception 'refused';
            end if;
            return new;
        end $$ language plpgsql;
        create trigger refuse_transfer before insert on transactions
            for each row execute function refuse_transfer();
    `);
    try {
        const response = await books.close();
        assert.equal(response.status, 500);
        assert.deepEqual(await books.entries(), []);
    } finally {
        await pg.exec('drop trigger refuse_transfer on transactions');
    }
});

for (const [storedAs, period] of STORED_2025) {
    test(`stored as ${storedAs}: a period runs from the start of its first day to the end of its last`, async () => {
        // One amount per date, so the total says which ones were counted.
        const books = await setUpBooks(`whole-days-${storedAs}`, {
            period,
            transactions: [
                sale(1000, { date: '2025-01-01T00:00:00.000Z' }),
                rent(300, { date: '2025-01-01T08:30:00.000Z' }),
                // Imported: midnight UTC on the last day.
                sale(10000, { date: '2025-12-31T00:00:00.000Z' }),
                // Entered during the last day.
                sale(100000, { date: '2025-12-31T13:00:00.000Z' }),
                sale(1000000, { date: '2025-12-31T23:59:59.999Z' }),
                // The days before and after.
                sale(70000000, { date: '2024-12-31T23:59:59.999Z' }),
                sale(80000000, { date: '2026-01-01T00:00:00.000Z' }),
                sale(90000000, { date: '2026-01-01T09:00:00.000Z' }),
            ],
        });

        // The dashboard and the ledger for the same dates, before closing.
        const summary = await readData(
            await books.send(summaryRoutes, 'GET', `/?from=${START}&to=${END}`),
        );
        const ledger = await readData(
            await books.send(
                accountsRoutes,
                'GET',
                `/${books.id('sales')}/ledger?from=${START}&to=${END}`,
            ),
        );
        assert.equal(summary.incomeAmount, 1111000);
        assert.equal(summary.expensesAmount, 300);
        assert.equal(ledger.entries.length, 4);

        const preview = await readData(
            // A tab from before this change sends what it stored.
            await books.preview({ startDate: period[0], endDate: period[1] }),
        );
        assert.equal(preview.totalIncome, summary.incomeAmount);
        assert.equal(preview.totalExpenses, summary.expensesAmount);
        assert.equal(preview.netResult, summary.netAmount);

        await readData(await books.close());
        assertEntries(await books.entries(), [
            { amount: 1111000, debit: 'sales', credit: 'pl' },
            { amount: 300, debit: 'pl', credit: 'rent' },
            { amount: 1110700, debit: 'pl', credit: 're' },
        ]);
    });

    test(`stored as ${storedAs}: the lock covers the last day and stops there`, async () => {
        const books = await setUpBooks(`lock-${storedAs}`, {
            period,
            status: 'closed',
            transactions: [
                sale(1000, { date: '2025-12-31T00:00:00.000Z' }),
                sale(1000, { date: '2025-12-31T13:00:00.000Z' }),
                sale(1000, { date: '2026-01-01T00:00:00.000Z' }),
            ],
        });
        const transaction = (date) => ({
            date,
            amount: 1000,
            debitAccountId: books.id('bank'),
            creditAccountId: books.id('sales'),
            payee: 'Acme',
            status: 'pending',
        });

        for (const [date, locked] of [
            ['2024-12-31T23:59:59.999Z', false],
            ['2025-01-01T00:00:00.000Z', true],
            ['2025-12-31T00:00:00.000Z', true],
            ['2025-12-31T13:00:00.000Z', true],
            ['2025-12-31T23:59:59.999Z', true],
            ['2026-01-01T00:00:00.000Z', false],
        ]) {
            const created = await books.send(
                transactionsRoutes,
                'POST',
                '/',
                transaction(date),
            );
            assert.equal(created.status, locked ? 400 : 200, `new, ${date}`);
            if (locked) {
                assert.match(
                    (await created.json()).error,
                    /closed accounting period \(2025-01-01 to 2025-12-31\)/,
                );
            }

            const imported = await books.send(
                transactionsRoutes,
                'POST',
                '/bulk-create',
                [transaction('2026-06-01T00:00:00.000Z'), transaction(date)],
            );
            assert.equal(
                imported.status,
                locked ? 400 : 200,
                `imported, ${date}`,
            );
            if (locked) {
                assert.match(
                    (await imported.json()).error,
                    /closed accounting period \(2025-01-01 to 2025-12-31\)/,
                );
            }
        }

        // Rows already there: t0 was imported, t1 entered during the day.
        for (const [row, locked] of [
            ['t0', true],
            ['t1', true],
            ['t2', false],
        ]) {
            const removed = await books.send(
                transactionsRoutes,
                'POST',
                '/bulk-delete',
                { ids: [books.id(row)] },
            );
            assert.equal(removed.status, locked ? 400 : 200, `delete ${row}`);
        }
        const change = await readData(
            await books.send(
                transactionsRoutes,
                'POST',
                '/bulk-update/preview',
                {
                    ids: [books.id('t0'), books.id('t1')],
                    change: { type: 'status', status: 'pending' },
                },
            ),
        );
        assert.deepEqual(
            change.skipped.map(({ reason, count }) => [reason, count]),
            [['closed-period', 2]],
        );
    });

    test(`stored as ${storedAs}: the import review flags the same days`, async () => {
        const books = await setUpBooks(`review-${storedAs}`, {
            period,
            status: 'closed',
        });
        const check = async (days) =>
            (
                await readData(
                    await books.send(importRoutes, 'POST', '/check', {
                        rows: days.map((date) => ({
                            key: date,
                            date,
                            amount: 1000,
                            payee: null,
                            payeeIban: null,
                        })),
                    }),
                )
            ).map(({ key, inClosedPeriod }) => [key, inClosedPeriod]);

        assert.deepEqual(
            await check([
                '2024-12-31',
                '2025-01-01',
                '2025-12-31',
                '2026-01-01',
            ]),
            [
                ['2024-12-31', false],
                ['2025-01-01', true],
                ['2025-12-31', true],
                ['2026-01-01', false],
            ],
        );
        // The last day on its own.
        assert.deepEqual(await check(['2025-12-31']), [['2025-12-31', true]]);
    });

    test(`stored as ${storedAs}: neighbouring periods don’t overlap, a shared day does`, async () => {
        const books = await setUpBooks(`overlap-${storedAs}`, { period });
        const refused = async (startDate, endDate) => {
            const response = await books.createPeriod(startDate, endDate);
            assert.equal(response.status, 400, `${startDate} to ${endDate}`);
            assert.equal(
                (await response.json()).error,
                'This period overlaps with an existing accounting period.',
            );
        };
        await refused('2025-12-31', '2026-12-31');
        await refused('2024-01-01', '2025-01-01');
        await refused('2025-03-01', '2025-03-31');
        await refused('2024-01-01', '2026-12-31');

        // The day after, as the wizard sends it now, and the day before, as
        // a tab from before this change does.
        const after = await readData(
            await books.createPeriod('2026-01-01', '2026-12-31'),
        );
        assert.equal(after.startDate, '2026-01-01T00:00:00.000Z');
        assert.equal(after.endDate, '2026-12-31T00:00:00.000Z');
        const before = await readData(
            await books.createPeriod(
                '2023-12-31T23:00:00.000Z',
                '2024-12-30T23:00:00.000Z',
            ),
        );
        assert.equal(before.startDate, '2024-01-01T00:00:00.000Z');
        assert.equal(before.endDate, '2024-12-31T00:00:00.000Z');

        // Rows already stored stay as they are.
        const [stored] = (
            await pg.query(
                'select start_date, end_date from accounting_periods where id = $1',
                [books.id('2025')],
            )
        ).rows;
        assert.deepEqual(
            [stored.start_date, stored.end_date].map((date) =>
                new Date(
                    date.getTime() - date.getTimezoneOffset() * 60000,
                ).toISOString(),
            ),
            period,
        );
    });

    test(`stored as ${storedAs}: closing entries are dated and described by day`, async () => {
        const books = await setUpBooks(`dated-${storedAs}`, {
            period,
            transactions: [sale(1000)],
        });
        const created = await readData(
            await books.close({ closingDate: period[1] }),
        );
        for (const entry of created) {
            assert.equal(entry.date, '2025-12-31T00:00:00.000Z');
            assert.match(entry.notes, /period 2025-01-01 to 2025-12-31$/);
        }
        assert.equal((await books.close()).status, 409);
    });

    test(`stored as ${storedAs}: last year’s closing doesn’t block this year’s`, async () => {
        const user = `neighbour-${storedAs}`;
        const books = await setUpBooks(user, {
            period,
            transactions: [
                sale(1000000),
                // 2024 was closed on its last day.
                {
                    amount: 500000,
                    debit: 'sales',
                    credit: 'pl',
                    date: '2024-12-31T13:00:00.000Z',
                    closingPeriodId: `${user}-2024`,
                },
            ],
        });
        await pg.query(
            "insert into accounting_periods(id, user_id, start_date, end_date, status) values ($1, $2, '2024-01-01', '2024-12-31', 'closed')",
            [`${user}-2024`, user],
        );
        assert.equal(
            (await readData(await books.preview())).netResult,
            1000000,
        );

        // 2024 itself has its entries, whichever way its dates are sent.
        for (const [startDate, endDate] of [
            ['2024-01-01', '2024-12-31'],
            ['2023-12-31T23:00:00.000Z', '2024-12-30T23:00:00.000Z'],
        ]) {
            assert.equal(
                (await books.preview({ startDate, endDate })).status,
                409,
            );
        }
    });
}

test('entries left by a deleted period count on the whole last day', async () => {
    const books = await setUpBooks('orphaned-late', {
        transactions: [
            sale(1000000),
            {
                amount: 1000000,
                debit: 'sales',
                credit: 'pl',
                date: '2025-12-31T13:00:00.000Z',
                closingPeriodId: 'another-deleted-period',
            },
        ],
    });
    assert.equal((await books.preview()).status, 409);
});

test('a period with nothing to close creates nothing', async () => {
    const books = await setUpBooks('empty', { transactions: [] });
    const preview = await readData(await books.preview());
    assert.equal(preview.netResult, 0);
    assert.deepEqual(await readData(await books.close()), []);
});
