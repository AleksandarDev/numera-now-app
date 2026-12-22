/**
 * Onboarding against a real Postgres (PGlite, every migration applied):
 * - `/onboarding` works each step out from the user's own books;
 * - `/settings` records the chosen mode and hides the checklist;
 * - `/accounts/bulk-create?onCodeConflict=skip` never touches or doubles an
 *   account that already has a template's code.
 */

import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { after, before, test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import {
    ACCOUNT_TEMPLATES,
    planAccountTemplate,
} from '../lib/account-templates/index.ts';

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
                url: 'data:text/javascript,export const db=globalThis.onboardingFixtureDb',
            };
        }
        if (specifier === '@hono/clerk-auth') {
            return {
                shortCircuit: true,
                url: `data:text/javascript,${encodeURIComponent(
                    'export const clerkMiddleware=()=>async(c,next)=>next();export const getAuth=()=>({userId:globalThis.onboardingFixtureUser});',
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

let onboardingRoutes;
let settingsRoutes;
let accountsRoutes;

before(async () => {
    globalThis.onboardingFixtureDb = db;
    await migrate(db, { migrationsFolder: './drizzle' });
    // Another user with everything set up, who must never count.
    await pg.exec(`
    insert into settings(user_id, double_entry_mode) values ('other', true);
    insert into accounts(id, name, user_id, code, account_class) values
        ('o-bank', 'Their bank', 'other', '100', 'asset');
    insert into transactions(id, date, amount, payee, status, debit_account_id, status_changed_at) values
        ('o-t', '2026-01-10', 1000, 'Their payee', 'pending', 'o-bank', '2026-01-10');
    insert into document_types(id, user_id, name) values ('o-doc', 'other', 'Invoice');
    insert into bank_connections(id, user_id, requisition_id, institution_id, institution_name, status) values
        ('o-conn', 'other', 'r', 'i', 'Their bank', 'linked');
    insert into stripe_settings(user_id, stripe_secret_key, is_enabled) values ('other', 'x', true);
    `);
    const load = async (name) =>
        (await import(`../app/api/[[...route]]/${name}.ts`)).default;
    onboardingRoutes = await load('onboardingRoutes');
    settingsRoutes = await load('settingsRoutes');
    accountsRoutes = await load('accountsRoutes');
});

after(async () => {
    hooks.deregister();
    await pg.close();
});

const as = (userId) => {
    globalThis.onboardingFixtureUser = userId;
};
const getOnboarding = async () => {
    const response = await onboardingRoutes.request('/');
    assert.equal(response.status, 200, await response.clone().text());
    return (await response.json()).data;
};
const doneSteps = async () =>
    (await getOnboarding()).steps
        .filter((step) => step.done)
        .map((step) => step.id);
const send = (routes, method, path, json) =>
    routes.request(path, {
        method,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(json),
    });

test('onboarding: needs a signed-in user', async () => {
    as(null);
    assert.equal((await onboardingRoutes.request('/')).status, 401);
});

test('onboarding: a new user has nothing done, whatever others have', async () => {
    as('new');
    const data = await getOnboarding();
    assert.equal(data.doneCount, 0);
    assert.equal(data.isVisible, true);
    assert.equal(data.accountCount, 0);
    assert.equal(data.transactionCount, 0);
    assert.equal(data.documentTypeCount, 0);
});

test('onboarding: rows that say nothing about setup don’t tick a step', async () => {
    as('noise');
    await pg.exec(`
    insert into settings(user_id) values ('noise');
    insert into accounts(id, name, user_id, system_role) values
        ('n-pl', 'Profit and loss', 'noise', 'profit_and_loss');
    insert into transactions(id, date, amount, payee, status, debit_account_id, deleted_at) values
        ('n-t', '2026-12-28', 1000, 'Gone', 'pending', 'n-pl', '2026-12-29');
    insert into bank_connections(id, user_id, requisition_id, institution_id, institution_name, status) values
        ('n-1', 'noise', 'r', 'i', 'Never finished', 'pending'),
        ('n-2', 'noise', 'r', 'i', 'Failed', 'error');
    insert into stripe_settings(user_id, stripe_secret_key, is_enabled) values ('noise', 'x', false);
    `);
    assert.deepEqual(await doneSteps(), []);
});

test('onboarding: steps tick from the books, until all are done', async () => {
    as('setup');
    await pg.exec(`
    insert into accounts(id, name, user_id) values ('s-bank', 'Bank', 'setup');
    `);
    assert.deepEqual(await doneSteps(), ['accounts']);

    // One with no accounts yet, such as an uploaded receipt, is theirs too.
    await pg.exec(`
    insert into transactions(id, date, amount, payee, status, status_changed_by, status_changed_at) values
        ('s-t', '2027-01-10', 1000, 'Shop', 'draft', 'setup', '2027-01-10');
    `);
    assert.deepEqual(await doneSteps(), ['accounts', 'transactions']);

    await pg.exec(`
    insert into document_types(id, user_id, name) values ('s-doc', 'setup', 'Invoice');
    insert into bank_connections(id, user_id, requisition_id, institution_id, institution_name, status) values
        ('s-conn', 'setup', 'r', 'i', 'Bank', 'expired');
    `);
    const almost = await getOnboarding();
    assert.equal(almost.doneCount, 4);
    assert.equal(almost.hasBankConnection, true);
    assert.equal(almost.isVisible, true);

    // Choosing the mode it already had is still a choice.
    const response = await send(settingsRoutes, 'PATCH', '/', {
        doubleEntryMode: false,
    });
    assert.equal(response.status, 200);
    const all = await getOnboarding();
    assert.equal(all.doneCount, 5);
    assert.equal(all.doubleEntryMode, false);
    assert.equal(all.isVisible, false);
});

test('onboarding: a workspace from before the checklist isn’t asked', async () => {
    as('old');
    await pg.exec(`
    insert into accounts(id, name, user_id) values ('old-bank', 'Bank', 'old');
    insert into transactions(id, date, amount, payee, status, debit_account_id, status_changed_at) values
        ('old-t', '2026-03-10', 1000, 'Shop', 'completed', 'old-bank', '2026-03-11');
    `);
    const data = await getOnboarding();
    assert.equal(data.isEstablished, true);
    assert.equal(data.isVisible, false);

    // Its statuses all moved since: the audit log still knows its age.
    await pg.exec(`
    update transactions set status_changed_at = '2027-02-01' where id = 'old-t';
    insert into audit_events(id, user_id, actor_type, action, resource_type, resource_id, created_at) values
        ('old-e', 'old', 'user', 'create', 'account', 'old-bank', '2026-03-10');
    `);
    assert.equal((await getOnboarding()).isVisible, false);
});

test('settings: hiding the checklist, and Undo, leave the rest alone', async () => {
    as('hide');
    const patch = async (json) => {
        const response = await send(settingsRoutes, 'PATCH', '/', json);
        assert.equal(response.status, 200, await response.clone().text());
        return (await response.json()).data;
    };

    // The first write makes the settings row.
    const hidden = await patch({ onboardingDismissed: true });
    assert.ok(hidden.onboardingDismissedAt);
    assert.equal(hidden.bookkeepingModeConfirmedAt, null);
    assert.equal(hidden.doubleEntryMode, false);
    assert.equal((await getOnboarding()).isVisible, false);

    const shown = await patch({ onboardingDismissed: false });
    assert.equal(shown.onboardingDismissedAt, null);
    assert.equal((await getOnboarding()).isVisible, true);

    // Another setting confirms nothing; the mode does, and stays confirmed.
    assert.equal(
        (await patch({ autoDraftToPending: true })).bookkeepingModeConfirmedAt,
        null,
    );
    const chosen = await patch({ doubleEntryMode: true });
    assert.ok(chosen.bookkeepingModeConfirmedAt);
    assert.equal(
        (await patch({ autoDraftToPending: false })).bookkeepingModeConfirmedAt,
        chosen.bookkeepingModeConfirmedAt,
    );
});

const readAccounts = async (userId) =>
    (
        await pg.query(
            'select id, code, name, account_class, is_read_only, is_open from accounts where user_id = $1 order by code, id',
            [userId],
        )
    ).rows;

for (const template of ACCOUNT_TEMPLATES) {
    test(`bulk-create: the ${template.id} template arrives whole, once`, async () => {
        const userId = `fresh-${template.id}`;
        as(userId);
        const create = () =>
            send(
                accountsRoutes,
                'POST',
                '/bulk-create?onCodeConflict=skip',
                template.accounts,
            );

        // A double click: only one of them creates anything.
        const statuses = (await Promise.all([create(), create()])).map(
            (response) => response.status,
        );
        assert.deepEqual(statuses.sort(), [200, 409]);

        const rows = await readAccounts(userId);
        assert.deepEqual(
            rows.map((row) => [
                row.code,
                row.name,
                row.account_class,
                row.is_read_only,
            ]),
            [...template.accounts]
                .sort((a, b) => (a.code < b.code ? -1 : 1))
                .map((account) => [
                    account.code,
                    account.name,
                    account.accountClass,
                    account.isReadOnly,
                ]),
        );

        // The Accounts page and the pickers get all of them, not the first
        // hundred.
        const listed = await accountsRoutes.request('/?pageSize=9999');
        assert.equal(
            (await listed.json()).data.length,
            template.accounts.length,
        );
    });
}

test('bulk-create: accounts with a template’s code stay as they are', async () => {
    as('codes');
    await pg.exec(`
    insert into accounts(id, name, user_id, code, account_class, is_open) values
        ('c-bank',   'My giro',   'codes', '100',  'asset', true),
        ('c-closed', 'Old till',  'codes', ' 102', 'asset', false),
        ('c-none',   'No code',   'codes', null,   null,    true);
    `);
    const [, template] = ACCOUNT_TEMPLATES;
    const response = await send(
        accountsRoutes,
        'POST',
        '/bulk-create?onCodeConflict=skip',
        template.accounts,
    );
    assert.equal(response.status, 200);
    const { data } = await response.json();

    // What the server made is what the preview promised.
    const existing = [
        { code: '100', name: 'My giro' },
        { code: ' 102', name: 'Old till' },
        { code: null, name: 'No code' },
    ];
    const { toCreate, taken } = planAccountTemplate(template, existing);
    assert.equal(taken.length, 2);
    assert.deepEqual(
        data.map(({ code }) => code).sort(),
        toCreate.map(({ code }) => code).sort(),
    );
    assert.ok(data.every(({ userId, id }) => userId === 'codes' && id));

    const rows = await readAccounts('codes');
    assert.equal(rows.length, 3 + toCreate.length);
    const byId = new Map(rows.map((row) => [row.id, row]));
    assert.equal(byId.get('c-bank').name, 'My giro');
    assert.equal(byId.get('c-closed').is_open, false);
    assert.equal(rows.filter((row) => row.code?.trim() === '102').length, 1);
});

test('bulk-create: without the option it still adds every row', async () => {
    as('csv');
    const rows = [
        { name: 'One', code: '100' },
        { name: 'Also one', code: '100' },
    ];
    for (let i = 0; i < 2; i++) {
        const response = await send(
            accountsRoutes,
            'POST',
            '/bulk-create',
            rows,
        );
        assert.equal(response.status, 200);
    }
    assert.equal((await readAccounts('csv')).length, 4);
});
