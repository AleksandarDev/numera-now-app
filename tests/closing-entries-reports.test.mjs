/**
 * What closing a year does to the reports, against a real Postgres (PGlite,
 * every migration applied). Each book is closed through the real route
 * (`/accounting-periods/create-closing-entries`), once in double-entry and
 * once in single-entry mode:
 * - income, expenses and everything built on them read the same before and
 *   after, since closing entries only move the result to equity;
 * - balances (ledgers, Cash, the balance sheet) do include the entries.
 */

import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { after, before, describe, test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';

const pg = new PGlite();
const db = drizzle(pg);

// The routes read `db` from `@/db/drizzle` and the user from Clerk; give
// them the fixture database and the user of the book under test.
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

const routes = {};

const CLOSED_YEAR = 'from=2025-01-01&to=2025-12-31';
const CLOSING_MONTH = 'from=2025-12-01&to=2025-12-31';
const NEXT_YEAR = 'from=2026-01-01&to=2026-12-31';

const getJson = async (route, path) => {
    const response = await routes[route].request(path);
    assert.equal(
        response.status,
        200,
        `${route} ${path}: ${await response.clone().text()}`,
    );
    return (await response.json()).data;
};

/** Every report of the current user's book. */
const readReports = async (user) => {
    const summary = (query) => getJson('summary', `/?${query}`);
    return {
        summary: await summary(CLOSED_YEAR),
        closingMonth: await summary(CLOSING_MONTH),
        // Its changes compare with the closed year.
        nextYear: await summary(NEXT_YEAR),
        salesOnly: await summary(`${CLOSED_YEAR}&accountId=${user}-sales`),
        rentOnly: await summary(`${CLOSED_YEAR}&accountId=${user}-rent`),
        resultOnly: await summary(`${CLOSED_YEAR}&accountId=${user}-result`),
        incomeStatement: await getJson(
            'reports',
            `/income-statement?${CLOSED_YEAR}`,
        ),
        balanceSheet: await getJson(
            'reports',
            '/balance-sheet?asOf=2025-12-31',
        ),
        openFinances: (await getJson('openFinances', '/preview')).metrics,
        attention: await getJson('transactions', `/attention?${CLOSED_YEAR}`),
        ledgers: {
            sales: await getJson(
                'accounts',
                `/${user}-sales/ledger?${CLOSED_YEAR}`,
            ),
            rent: await getJson(
                'accounts',
                `/${user}-rent/ledger?${CLOSED_YEAR}`,
            ),
            result: await getJson(
                'accounts',
                `/${user}-result/ledger?${CLOSED_YEAR}`,
            ),
        },
    };
};

/** A summary without its Cash figures, which are balances. */
const withoutCash = ({
    cashAmount: _amount,
    cashOpening: _opening,
    cashAccountCount: _count,
    months,
    ...summary
}) => ({
    ...summary,
    months: months.map(({ cash: _cash, ...month }) => month),
});

/** Writes the closing entries of 2025 through the route. */
const closeYear = async (user) => {
    const response = await routes.periods.request('/create-closing-entries', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
            periodId: `${user}-2025`,
            profitAndLossAccountId: `${user}-result`,
            closingDate: '2025-12-31',
        }),
    });
    assert.equal(response.status, 200, await response.clone().text());

    const { data: entries } = await response.json();
    assert.ok(entries.length > 0);
    assert.ok(entries.every((entry) => entry.closingPeriodId));
    return entries;
};

before(async () => {
    globalThis.closingFixtureDb = db;
    await migrate(db, { migrationsFolder: './drizzle' });

    // The same accounts for both users. 2025: income 1000, expenses 400.
    for (const user of ['double', 'single']) {
        await pg.exec(`
        insert into settings(user_id, double_entry_mode, required_document_type_ids)
            values ('${user}', ${user === 'double'}, '["${user}-inv"]');
        insert into document_types(id, user_id, name) values ('${user}-inv', '${user}', 'Invoice');
        insert into accounts(id, name, user_id, code, account_class, is_read_only) values
            ('${user}-assets',   'Assets',            '${user}', '1',  'asset',   true),
            ('${user}-costs',    'Expenses',          '${user}', '4',  'expense', true),
            ('${user}-revenue',  'Income',            '${user}', '7',  'income',  true),
            ('${user}-equity',   'Equity',            '${user}', '9',  'equity',  true),
            ('${user}-bank',     'Bank',              '${user}', '10', 'asset',   false),
            ('${user}-rent',     'Rent',              '${user}', '40', 'expense', false),
            ('${user}-sales',    'Sales',             '${user}', '70', 'income',  false),
            ('${user}-result',   'Profit and loss',   '${user}', '90', 'equity',  false);
        insert into tags(id, name, user_id) values ('${user}-office', 'Office', '${user}');
        insert into accounting_periods(id, user_id, start_date, end_date, status)
            values ('${user}-2025', '${user}', '2025-01-01', '2025-12-31', 'open');
        `);
    }
    await pg.exec(`
    insert into transactions(id, date, amount, payee, status, debit_account_id, credit_account_id) values
        ('d1', '2025-03-10', 600000, 'Acme',     'completed', 'double-bank', 'double-sales'),
        ('d2', '2025-06-01', 300000, 'Landlord', 'completed', 'double-rent', 'double-bank'),
        ('d3', '2025-12-05', 100000, 'Landlord', 'completed', 'double-rent', 'double-bank'),
        ('d4', '2025-12-10', 400000, 'Acme',     'completed', 'double-bank', 'double-sales'),
        ('d5', '2026-02-01', 500000, 'Acme',     'completed', 'double-bank', 'double-sales');
    insert into transactions(id, date, amount, payee, status, account_id) values
        ('s1', '2025-03-10', 600000,  'Acme',     'completed', 'single-sales'),
        ('s2', '2025-06-01', -300000, 'Landlord', 'completed', 'single-rent'),
        ('s3', '2025-12-05', -100000, 'Landlord', 'completed', 'single-rent'),
        ('s4', '2025-12-10', 400000,  'Acme',     'completed', 'single-sales'),
        ('s5', '2026-02-01', 500000,  'Acme',     'completed', 'single-sales');
    insert into transaction_tags(id, transaction_id, tag_id) values
        ('dt2', 'd2', 'double-office'), ('dt3', 'd3', 'double-office'),
        ('st2', 's2', 'single-office'), ('st3', 's3', 'single-office');
    `);

    const load = async (name) =>
        (await import(`../app/api/[[...route]]/${name}Routes.ts`)).default;
    routes.accounts = await load('accounts');
    routes.openFinances = await load('openFinances');
    routes.periods = await load('accountingPeriods');
    routes.reports = await load('reports');
    routes.summary = await load('summary');
    routes.transactions = await load('transactions');
});

after(async () => {
    hooks.deregister();
    await pg.close();
});

for (const user of ['double', 'single']) {
    describe(`closing a year in ${user}-entry mode`, () => {
        let open;
        let closed;

        before(async () => {
            globalThis.closingFixtureUser = user;
            open = await readReports(user);
            const entries = await closeYear(user);
            // Tagged like the rent it closes, as bulk edit allows.
            const rentEntry = entries.find((entry) =>
                [entry.accountId, entry.creditAccountId].includes(
                    `${user}-rent`,
                ),
            );
            await pg.query(
                'insert into transaction_tags(id, transaction_id, tag_id) values ($1, $2, $3)',
                [`${user}-closing-tag`, rentEntry.id, `${user}-office`],
            );
            closed = await readReports(user);
        });

        test('the summary of the closed year stays the same', () => {
            assert.equal(open.summary.incomeAmount, 1000000);
            assert.equal(open.summary.expensesAmount, 400000);
            assert.equal(open.summary.netAmount, 600000);
            assert.deepEqual(open.summary.tags, [
                { name: 'Office', value: 400000 },
            ]);

            // Totals, months, days, tags, and Cash, which no entry touches.
            assert.deepEqual(closed.summary, open.summary);
        });

        test('so do the closing month and the year compared with it', () => {
            assert.equal(open.closingMonth.incomeAmount, 400000);
            assert.equal(open.closingMonth.expensesAmount, 100000);
            assert.deepEqual(closed.closingMonth, open.closingMonth);

            assert.equal(open.nextYear.lastNetAmount, 600000);
            assert.equal(open.nextYear.incomeChange, -50);
            assert.deepEqual(closed.nextYear, open.nextYear);
        });

        test('so do the figures of one account', () => {
            assert.equal(open.salesOnly.incomeAmount, 1000000);
            assert.equal(open.rentOnly.expensesAmount, 400000);
            for (const key of ['salesOnly', 'rentOnly', 'resultOnly']) {
                assert.deepEqual(
                    withoutCash(closed[key]),
                    withoutCash(open[key]),
                    key,
                );
            }
        });

        test('the income statement stays the same', () => {
            // It reads double entries only.
            const [income, expenses] =
                user === 'double' ? [1000000, 400000] : [0, 0];
            assert.equal(open.incomeStatement.totalIncome, income);
            assert.equal(open.incomeStatement.totalExpenses, expenses);
            assert.deepEqual(closed.incomeStatement, open.incomeStatement);
        });

        test('the public open finances stay the same', () => {
            assert.match(open.openFinances.revenue.value, /1,500\.00/);
            assert.match(open.openFinances.expenses.value, /400\.00/);
            assert.deepEqual(closed.openFinances, open.openFinances);
        });

        test('closing entries don’t need attention', () => {
            assert.deepEqual(closed.attention, open.attention);
        });

        test('ledgers and Cash of the closed accounts include the entries', () => {
            // Closed to zero, with the result on the equity account.
            assert.notEqual(open.ledgers.sales.closingBalance, 0);
            assert.equal(closed.ledgers.sales.closingBalance, 0);
            assert.notEqual(open.ledgers.rent.closingBalance, 0);
            assert.equal(closed.ledgers.rent.closingBalance, 0);
            assert.equal(open.ledgers.result.closingBalance, 0);
            assert.equal(
                Math.abs(closed.ledgers.result.closingBalance),
                600000,
            );

            // Cash for one chosen account is that account's ledger balance.
            assert.equal(closed.salesOnly.cashAmount, 0);
            assert.equal(closed.rentOnly.cashAmount, 0);
            assert.equal(
                closed.resultOnly.cashAmount,
                closed.ledgers.result.closingBalance,
            );
        });

        if (user === 'double') {
            test('the balance sheet includes the entries, and balances', () => {
                assert.equal(open.balanceSheet.totalEquity, 0);
                assert.equal(open.balanceSheet.isBalanced, false);
                assert.equal(closed.balanceSheet.totalEquity, 600000);
                assert.equal(closed.balanceSheet.totalAssets, 600000);
                assert.equal(closed.balanceSheet.isBalanced, true);
            });
        }
    });
}

test('accounts the income statement leaves out keep their transaction count', async () => {
    globalThis.closingFixtureUser = 'loose';
    await pg.exec(`
    insert into settings(user_id, double_entry_mode) values ('loose', true);
    insert into accounts(id, name, user_id, code, account_class) values
        ('loose-bank',   'Bank',            'loose', '10', 'asset'),
        ('loose-sales',  'Sales',           'loose', null, 'income'),
        ('loose-result', 'Profit and loss', 'loose', null, null);
    insert into accounting_periods(id, user_id, start_date, end_date, status)
        values ('loose-2025', 'loose', '2025-01-01', '2025-12-31', 'open');
    insert into transactions(id, date, amount, payee, status, debit_account_id, credit_account_id)
        values ('l1', '2025-03-10', 600000, 'Acme', 'completed', 'loose-bank', 'loose-sales');
    `);
    const leftOut = async () =>
        (
            await getJson('reports', `/income-statement?${CLOSED_YEAR}`)
        ).excludedAccounts.map(({ id, transactionCount }) => [
            id,
            transactionCount,
        ]);

    assert.deepEqual(await leftOut(), [['loose-sales', 1]]);
    await closeYear('loose');
    assert.deepEqual(await leftOut(), [['loose-sales', 1]]);
});
