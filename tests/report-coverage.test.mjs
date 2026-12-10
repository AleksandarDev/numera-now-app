import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
    findAccountsOutsideReport,
    isRolledIntoReportTotals,
} from '../lib/report-coverage.ts';

const account = (overrides) => ({
    id: overrides.code ?? overrides.id,
    code: null,
    accountClass: 'asset',
    isOpen: true,
    isReadOnly: false,
    ...overrides,
});

const groups = (...codes) =>
    new Map(codes.map((code) => [code, { isOpen: true }]));

test('accounts roll into totals only through a full chain of groups', () => {
    assert.equal(
        isRolledIntoReportTotals({ code: '100' }, groups('1', '10')),
        true,
    );
    assert.equal(isRolledIntoReportTotals({ code: '100' }, groups('1')), false);
    assert.equal(
        isRolledIntoReportTotals({ code: '100' }, groups('10')),
        false,
    );
    assert.equal(isRolledIntoReportTotals({ code: '1' }, groups('1')), false);
    assert.equal(isRolledIntoReportTotals({ code: null }, groups('1')), false);
    assert.equal(
        isRolledIntoReportTotals(
            { code: '10' },
            new Map([['1', { isOpen: false }]]),
        ),
        false,
    );
});

test('finds unclassified and ungrouped accounts for a report', () => {
    const accounts = [
        account({ code: '1', isReadOnly: true }),
        account({ code: '10' }),
        account({ id: 'cash', code: 'CASH', accountClass: null }),
        account({ id: 'bank', code: 'BANK' }),
        account({ code: '20', accountClass: 'expense' }),
        account({ code: '4', accountClass: 'income', isReadOnly: true }),
    ];

    const result = findAccountsOutsideReport(accounts, [
        'asset',
        'liability',
        'equity',
    ]).map(({ account, reason }) => [account.id, reason]);

    assert.deepEqual(result, [
        ['cash', 'no-class'],
        ['bank', 'no-group'],
    ]);
});

test('groups of other report classes do not count as parents', () => {
    const accounts = [
        account({ code: '4', accountClass: 'income', isReadOnly: true }),
        account({ code: '40' }),
    ];

    assert.deepEqual(
        findAccountsOutsideReport(accounts, ['asset']).map(
            ({ account, reason }) => [account.id, reason],
        ),
        [['40', 'no-group']],
    );
});
