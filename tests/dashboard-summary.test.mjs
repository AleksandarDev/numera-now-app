import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
    bucketMonths,
    buildCashSeries,
    listMonths,
    selectCashAccounts,
    summarizeTransactions,
} from '../lib/dashboard-summary.ts';

const row = (overrides) => ({
    date: '2026-01-15T00:00:00.000Z',
    amount: 0,
    status: 'pending',
    splitType: null,
    creditAccountId: null,
    debitAccountId: null,
    creditAccountClass: null,
    debitAccountClass: null,
    ...overrides,
});

test('listMonths covers every month between two days, across years', () => {
    assert.deepEqual(listMonths('2025-11-20', '2026-02-03'), [
        '2025-11',
        '2025-12',
        '2026-01',
        '2026-02',
    ]);
    assert.deepEqual(listMonths('2026-03-01', '2026-03-31'), ['2026-03']);
    assert.deepEqual(listMonths('2026-04-01', '2026-03-01'), []);
    assert.deepEqual(listMonths('nonsense', '2026-03-01'), []);
});

test('summarizeTransactions classifies like the customer summary', () => {
    const totals = summarizeTransactions([
        // Single entry: positive is income, negative an expense.
        row({ amount: 100_000 }),
        row({ amount: -40_000, date: '2026-01-20T00:00:00.000Z' }),
        // Double entry: credit to income, debit to expense.
        row({
            amount: 50_000,
            date: '2026-02-01T00:00:00.000Z',
            creditAccountId: 'sales',
            creditAccountClass: 'income',
            debitAccountId: 'bank',
            debitAccountClass: 'asset',
        }),
        row({
            amount: 30_000,
            date: '2026-02-03T00:00:00.000Z',
            creditAccountId: 'bank',
            creditAccountClass: 'asset',
            debitAccountId: 'rent',
            debitAccountClass: 'expense',
        }),
        // A refund of an expense counts against expenses.
        row({
            amount: 5_000,
            date: '2026-02-03T00:00:00.000Z',
            creditAccountId: 'rent',
            creditAccountClass: 'expense',
            debitAccountId: 'bank',
            debitAccountClass: 'asset',
        }),
        // Drafts and split parents never count.
        row({ amount: 999_000, status: 'draft' }),
        row({ amount: 999_000, splitType: 'parent' }),
    ]);

    assert.equal(totals.income, 150_000);
    assert.equal(totals.expenses, 65_000);
    assert.equal(totals.net, 85_000);
    assert.deepEqual(totals.days, [
        { date: '2026-01-15', income: 100_000, expenses: 0 },
        { date: '2026-01-20', income: 0, expenses: 40_000 },
        { date: '2026-02-01', income: 50_000, expenses: 0 },
        { date: '2026-02-03', income: 0, expenses: 25_000 },
    ]);
});

test('bucketMonths adds days up by month and keeps quiet months', () => {
    const months = bucketMonths(
        [
            { date: '2025-12-31', income: 1, expenses: 0 },
            { date: '2026-01-02', income: 100, expenses: 30 },
            { date: '2026-01-31', income: 50, expenses: 0 },
            { date: '2026-03-10', income: 0, expenses: 80 },
            { date: '2026-04-01', income: 7, expenses: 7 },
        ],
        '2026-01-01',
        '2026-03-31',
    );

    assert.deepEqual(months, [
        { month: '2026-01', income: 150, expenses: 30, net: 120 },
        { month: '2026-02', income: 0, expenses: 0, net: 0 },
        { month: '2026-03', income: 0, expenses: 80, net: -80 },
    ]);
});

test('monthly buckets add up to the period totals', () => {
    const rows = [
        row({ amount: 12_340, date: '2026-01-05T00:00:00.000Z' }),
        row({ amount: -2_000, date: '2026-01-06T00:00:00.000Z' }),
        row({ amount: 8_000, date: '2026-02-28T00:00:00.000Z' }),
        row({ amount: -9_999, date: '2026-03-31T00:00:00.000Z' }),
    ];
    const totals = summarizeTransactions(rows);
    const months = bucketMonths(totals.days, '2026-01-01', '2026-03-31');

    const sum = (key) => months.reduce((total, month) => total + month[key], 0);
    assert.equal(sum('income'), totals.income);
    assert.equal(sum('expenses'), totals.expenses);
    assert.equal(sum('net'), totals.net);
});

const account = (overrides) => ({
    id: 'bank',
    code: '1000',
    accountClass: 'asset',
    isOpen: true,
    isReadOnly: false,
    systemRole: null,
    openingBalance: 0,
    ...overrides,
});

test('selectCashAccounts takes open asset accounts by default', () => {
    const accounts = [
        account({ id: 'bank' }),
        account({ id: 'till', code: '1010' }),
        account({ id: 'closed', isOpen: false }),
        account({ id: 'group', code: '10', isReadOnly: true }),
        account({ id: 'sales', accountClass: 'income' }),
        account({ id: 'pl', systemRole: 'profit_and_loss' }),
        account({ id: 'unclassified', accountClass: null }),
    ];

    const ids = (list) => list.map((entry) => entry.id);
    assert.deepEqual(
        ids(selectCashAccounts(accounts, { doubleEntryMode: true })),
        ['bank', 'till'],
    );
    // In single-entry mode unclassified accounts hold money too.
    assert.deepEqual(
        ids(selectCashAccounts(accounts, { doubleEntryMode: false })),
        ['bank', 'till', 'unclassified'],
    );
});

test('selectCashAccounts narrows to a chosen account or group', () => {
    const accounts = [
        account({ id: 'group', code: '10', isReadOnly: true }),
        account({ id: 'bank', code: '100' }),
        account({ id: 'till', code: '101' }),
        account({ id: 'loan', code: '20', accountClass: 'liability' }),
    ];
    const ids = (list) => list.map((entry) => entry.id);

    assert.deepEqual(
        ids(
            selectCashAccounts(accounts, {
                accountId: 'till',
                doubleEntryMode: true,
            }),
        ),
        ['till'],
    );
    assert.deepEqual(
        ids(
            selectCashAccounts(accounts, {
                accountId: 'group',
                doubleEntryMode: true,
            }),
        ),
        ['bank', 'till'],
    );
    assert.deepEqual(
        selectCashAccounts(accounts, {
            accountId: 'missing',
            doubleEntryMode: true,
        }),
        [],
    );
    // A liability keeps its credit-normal balance.
    assert.equal(
        selectCashAccounts(accounts, {
            accountId: 'loan',
            doubleEntryMode: true,
        })[0].normalBalance,
        'credit',
    );
});

test('buildCashSeries carries the balance in and closes each month', () => {
    const accounts = [
        { id: 'bank', openingBalance: 1_000, normalBalance: 'debit' },
        { id: 'till', openingBalance: 0, normalBalance: 'debit' },
    ];
    const series = buildCashSeries({
        accounts,
        months: ['2026-01', '2026-02', '2026-03'],
        rows: [
            // Before the period: a sale into the bank.
            {
                month: 'before',
                amount: 500,
                debitAccountId: 'bank',
                creditAccountId: 'sales',
            },
            // January: rent out of the bank.
            {
                month: '2026-01',
                amount: 300,
                debitAccountId: 'rent',
                creditAccountId: 'bank',
            },
            // February: a transfer between two cash accounts cancels out.
            {
                month: '2026-02',
                amount: 200,
                debitAccountId: 'till',
                creditAccountId: 'bank',
            },
            // March: a legacy single-entry deposit.
            { month: '2026-03', amount: 50, accountId: 'till' },
        ],
    });

    assert.equal(series.opening, 1_500);
    assert.deepEqual(series.months, [
        { month: '2026-01', closing: 1_200 },
        { month: '2026-02', closing: 1_200 },
        { month: '2026-03', closing: 1_250 },
    ]);
    assert.equal(series.closing, 1_250);
});

test('buildCashSeries with no cash accounts is zero', () => {
    const series = buildCashSeries({
        accounts: [],
        months: ['2026-01'],
        rows: [{ month: '2026-01', amount: 10, accountId: 'x' }],
    });
    assert.deepEqual(series, {
        opening: 0,
        closing: 0,
        months: [{ month: '2026-01', closing: 0 }],
    });
});
