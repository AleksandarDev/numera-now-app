/**
 * The day picked in the transaction form is the day that's stored, listed and
 * shown, whatever the browser's time zone. The form's own payloads go through
 * the real routes against Postgres (PGlite, every migration applied).
 */

import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { after, afterEach, before, test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { format } from 'date-fns';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { Hono } from 'hono';
import { fromPickedDate, toDisplayDate } from '../lib/transaction-date.ts';
import {
    toCreateTransactionInput,
    toEditTransactionInput,
} from '../lib/transaction-form.ts';

const pg = new PGlite();
const db = drizzle(pg);
// The production driver has `batch`; PGlite's doesn't.
db.batch = async (queries) => {
    const results = [];
    for (const query of queries) results.push(await query);
    return results;
};

const hooks = registerHooks({
    resolve(specifier, context, next) {
        if (
            specifier.endsWith('/db/drizzle') ||
            specifier.endsWith('/db/drizzle.ts')
        ) {
            return {
                shortCircuit: true,
                url: 'data:text/javascript,export const db=globalThis.dateFixtureDb',
            };
        }
        if (specifier === '@hono/clerk-auth') {
            return {
                shortCircuit: true,
                url: `data:text/javascript,${encodeURIComponent(
                    'export const clerkMiddleware=()=>async(c,next)=>next();export const getAuth=()=>({userId:"u"});',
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

const ORIGINAL_TZ = process.env.TZ;
const setTimeZone = (zone) => {
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;
};
/** East of UTC, west of it, and far enough east to be half a day ahead. */
const ZONES = ['Europe/Zagreb', 'America/New_York', 'Pacific/Auckland', 'UTC'];

let app;

before(async () => {
    globalThis.dateFixtureDb = db;
    await migrate(db, { migrationsFolder: './drizzle' });
    const { default: transactionsRoutes } = await import(
        '../app/api/[[...route]]/transactionsRoutes.ts'
    );
    app = new Hono()
        .basePath('/api')
        .route('/transactions', transactionsRoutes);
    await pg.exec(`
    insert into settings(user_id) values ('u');
    insert into accounts(id, name, user_id, code, account_class) values
        ('bank',  'Bank',  'u', '100', 'asset'),
        ('costs', 'Costs', 'u', '400', 'expense');
    `);
});

afterEach(() => setTimeZone(ORIGINAL_TZ));

after(async () => {
    hooks.deregister();
    await pg.close();
});

const send = (method, path, body) =>
    app.request(`/api/transactions${path}`, {
        method,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
    });

const formValues = (overrides = {}) => ({
    date: new Date(2026, 1, 1),
    payeeCustomerId: '',
    creditAccountId: 'bank',
    debitAccountId: 'costs',
    amount: '12.50',
    tagIds: [],
    notes: '',
    ...overrides,
});

const editContext = (overrides = {}) => ({
    currentStatus: 'draft',
    autoDraftToPending: false,
    doubleEntryMode: false,
    ...overrides,
});

/** What `useCreateUnifiedTransaction` posts for the form's values. */
const create = async (values) => {
    const { date, notes } = toCreateTransactionInput(values);
    const response = await send('POST', '', {
        date,
        notes,
        creditAccountId: values.creditAccountId,
        debitAccountId: values.debitAccountId,
        amount: 12500,
        status: 'draft',
    });
    assert.equal(response.status, 200, await response.clone().text());
    return (await response.json()).data;
};

const listed = async (id, from, to) => {
    const response = await app.request(
        `/api/transactions?${new URLSearchParams({ from, to })}`,
    );
    assert.equal(response.status, 200);
    const { data } = await response.json();
    return data.some((row) => row.id === id);
};

const storedDate = async (id) => {
    const { rows } = await pg.query(
        `select to_char(date, 'YYYY-MM-DD HH24:MI:SS.MS') as date from transactions where id = $1`,
        [id],
    );
    return rows[0].date;
};

for (const zone of ZONES) {
    test(`${zone}: the 1st of a month stays in its month`, async () => {
        setTimeZone(zone);
        const { id, date } = await create(formValues());

        assert.equal(await storedDate(id), '2026-02-01 00:00:00.000');
        assert.equal(await listed(id, '2026-02-01', '2026-02-28'), true);
        assert.equal(await listed(id, '2026-01-01', '2026-01-31'), false);
        assert.equal(format(toDisplayDate(date), 'dd.MM.yyyy'), '01.02.2026');
    });

    test(`${zone}: every day of a year is stored as itself and shown again`, () => {
        setTimeZone(zone);
        for (let day = 1; day <= 366; day++) {
            const picked = new Date(2028, 0, day);
            const expected = format(picked, 'yyyy-MM-dd');
            const stored = fromPickedDate(picked);

            assert.equal(stored.toISOString(), `${expected}T00:00:00.000Z`);
            assert.equal(
                format(toDisplayDate(stored.toISOString()), 'yyyy-MM-dd'),
                expected,
            );
        }
    });
}

test('a form opened just after midnight saves today, not yesterday', () => {
    setTimeZone('Europe/Zagreb');
    const { date } = toCreateTransactionInput(
        formValues({ date: new Date(2026, 6, 1, 0, 30) }),
    );
    assert.equal(date.toISOString(), '2026-07-01T00:00:00.000Z');
});

test('a payment time shows its day in the viewer’s time zone', () => {
    setTimeZone('Europe/Zagreb');
    // A Stripe charge at 00:30 on 2 March, Zagreb time.
    assert.equal(
        format(toDisplayDate('2026-03-01T23:30:12.000Z'), 'dd.MM.yyyy'),
        '02.03.2026',
    );
});

test('changing the date saves the picked day', async () => {
    setTimeZone('Europe/Zagreb');
    const { id, date } = await create(formValues());

    const response = await send(
        'PATCH',
        `/${id}`,
        toEditTransactionInput(
            formValues({ date: new Date(2026, 2, 1) }),
            editContext({ storedDate: date }),
        ),
    );
    assert.equal(response.status, 200, await response.clone().text());
    assert.equal(await storedDate(id), '2026-03-01 00:00:00.000');
});

test('saving other changes leaves the stored date as it is', async () => {
    setTimeZone('Europe/Zagreb');
    // Saved by the old form, and a Stripe payment, which has a time of day.
    await pg.exec(`
    insert into transactions(id, date, amount, payee, status, debit_account_id, credit_account_id, status_changed_by) values
        ('old',    '2026-01-31 23:00:00', 12500, 'Shop', 'reconciled', 'costs', 'bank', 'u'),
        ('stripe', '2026-03-10 15:34:12', 12500, 'Shop', 'draft',      'costs', 'bank', 'u');
    `);

    for (const [id, currentStatus, before] of [
        // Reconciled ones refuse a changed date, so it mustn't be sent as one.
        ['old', 'reconciled', '2026-01-31 23:00:00.000'],
        ['stripe', 'draft', '2026-03-10 15:34:12.000'],
    ]) {
        const { data } = await (
            await app.request(`/api/transactions/${id}`)
        ).json();
        const input = toEditTransactionInput(
            formValues({ date: toDisplayDate(data.date), notes: 'Checked' }),
            editContext({
                currentStatus,
                storedDate: data.date,
                existingPayee: data.payee,
            }),
        );
        assert.equal(input.date, undefined);

        const response = await send('PATCH', `/${id}`, input);
        assert.equal(response.status, 200, await response.clone().text());
        assert.equal(await storedDate(id), before);
    }
});
