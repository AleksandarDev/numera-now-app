import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
    ACCOUNT_TEMPLATES,
    pickAccountTemplate,
    planAccountTemplate,
} from '../lib/account-templates/index.ts';
import { findAccountsOutsideReport } from '../lib/report-coverage.ts';

const CLASSES = ['asset', 'liability', 'equity', 'income', 'expense'];

for (const { id, accounts } of ACCOUNT_TEMPLATES) {
    const byCode = new Map(accounts.map((account) => [account.code, account]));

    test(`${id}: codes are unique digits, and names aren't empty`, () => {
        assert.equal(byCode.size, accounts.length);
        for (const { code, name } of accounts) {
            assert.match(code, /^\d{1,3}$/);
            assert.ok(name.trim(), code);
            assert.equal(name, name.trim());
        }
    });

    test(`${id}: every parent exists, comes first and is a group`, () => {
        const seen = new Set();
        for (const { code, accountClass } of accounts) {
            for (let length = 1; length < code.length; length++) {
                const parent = byCode.get(code.slice(0, length));
                assert.ok(parent, `${code} has no ${code.slice(0, length)}`);
                assert.ok(
                    seen.has(parent.code),
                    `${parent.code} after ${code}`,
                );
                assert.equal(parent.isReadOnly, true, parent.code);
                // A group adds its children up whatever their class, so a
                // stray one would land in the wrong total.
                assert.equal(parent.accountClass, accountClass, code);
            }
            seen.add(code);
        }
    });

    test(`${id}: only groups with accounts under them are read-only`, () => {
        for (const { code, isReadOnly } of accounts) {
            const hasChildren = accounts.some(
                (other) => other.code !== code && other.code.startsWith(code),
            );
            assert.equal(isReadOnly, hasChildren, code);
        }
    });

    test(`${id}: every account has a class and takes both sides`, () => {
        for (const { code, accountClass, accountType } of accounts) {
            assert.ok(CLASSES.includes(accountClass), code);
            assert.equal(accountType, 'neutral', code);
        }
    });

    test(`${id}: every account reaches the report totals`, () => {
        const rows = accounts.map((account) => ({
            ...account,
            id: account.code,
            isOpen: true,
        }));
        assert.deepEqual(
            findAccountsOutsideReport(rows, ['income', 'expense']),
            [],
        );
        assert.deepEqual(
            findAccountsOutsideReport(rows, ['asset', 'liability', 'equity']),
            [],
        );
    });

    test(`${id}: has what closing a year and the Cash card need`, () => {
        const leaves = accounts.filter((account) => !account.isReadOnly);
        const count = (accountClass) =>
            leaves.filter((leaf) => leaf.accountClass === accountClass).length;
        // The wizard asks for a profit and loss and a retained earnings
        // account, both equity.
        assert.ok(count('equity') >= 2);
        for (const accountClass of CLASSES) assert.ok(count(accountClass) > 0);
    });
}

test('pickAccountTemplate follows the default customer country', () => {
    assert.equal(pickAccountTemplate('HR').id, 'hr-rrif');
    assert.equal(pickAccountTemplate(' hr ').id, 'hr-rrif');
    for (const country of ['DE', '', null, undefined]) {
        assert.equal(pickAccountTemplate(country).id, 'generic');
    }
});

test('planAccountTemplate leaves out codes that are taken', () => {
    const account = (code) => ({
        code,
        name: `Template ${code}`,
        accountClass: 'asset',
        accountType: 'neutral',
        isReadOnly: false,
    });
    const template = { accounts: ['1', '10', '100'].map(account) };

    const { toCreate, taken } = planAccountTemplate(template, [
        { code: ' 10 ', name: 'My bank accounts' },
        { code: '10', name: 'A second 10' },
        { code: null, name: 'No code' },
        { code: '999', name: 'Unrelated' },
    ]);

    assert.deepEqual(
        toCreate.map(({ code }) => code),
        ['1', '100'],
    );
    assert.deepEqual(
        taken.map(({ account: { code }, existingName }) => [
            code,
            existingName,
        ]),
        [['10', 'My bank accounts']],
    );

    const all = planAccountTemplate(template, template.accounts);
    assert.equal(all.toCreate.length, 0);
    assert.equal(all.taken.length, 3);
});
