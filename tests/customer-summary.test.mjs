import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
    classifyCustomerTransaction,
    summarizeCustomerTransactions,
    transactionDay,
} from '../lib/customer-summary.ts';

const row = (overrides = {}) => ({
    date: new Date('2026-03-10T00:00:00.000Z'),
    amount: 10_000,
    status: 'completed',
    splitType: null,
    creditAccountId: 'income-acc',
    debitAccountId: 'bank-acc',
    creditAccountClass: 'income',
    debitAccountClass: 'asset',
    ...overrides,
});

const expense = (overrides = {}) =>
    row({
        creditAccountId: 'bank-acc',
        debitAccountId: 'expense-acc',
        creditAccountClass: 'asset',
        debitAccountClass: 'expense',
        ...overrides,
    });

test('a credit to an income account is income', () => {
    assert.deepEqual(classifyCustomerTransaction(row()), {
        income: 10_000,
        expenses: 0,
    });
});

test('a debit to an expense account is an expense', () => {
    assert.deepEqual(classifyCustomerTransaction(expense()), {
        income: 0,
        expenses: 10_000,
    });
});

test('returns are subtracted: a debit to income, a credit to expense', () => {
    const refundToCustomer = row({
        creditAccountId: 'bank-acc',
        debitAccountId: 'income-acc',
        creditAccountClass: 'asset',
        debitAccountClass: 'income',
    });
    assert.deepEqual(classifyCustomerTransaction(refundToCustomer), {
        income: -10_000,
        expenses: 0,
    });

    const refundFromSupplier = row({
        creditAccountId: 'expense-acc',
        debitAccountId: 'bank-acc',
        creditAccountClass: 'expense',
        debitAccountClass: 'asset',
    });
    assert.deepEqual(classifyCustomerTransaction(refundFromSupplier), {
        income: 0,
        expenses: -10_000,
    });
});

test('a transfer between balance-sheet accounts is neither', () => {
    const transfer = row({
        creditAccountClass: 'asset',
        debitAccountClass: 'liability',
    });
    assert.deepEqual(classifyCustomerTransaction(transfer), {
        income: 0,
        expenses: 0,
    });
});

test('single-entry transactions go by sign; expenses come out positive', () => {
    const single = {
        creditAccountId: null,
        debitAccountId: null,
        creditAccountClass: null,
        debitAccountClass: null,
    };
    assert.deepEqual(
        classifyCustomerTransaction(row({ ...single, amount: 2_500 })),
        { income: 2_500, expenses: 0 },
    );
    assert.deepEqual(
        classifyCustomerTransaction(row({ ...single, amount: -4_000 })),
        { income: 0, expenses: 4_000 },
    );
    assert.deepEqual(
        classifyCustomerTransaction(row({ ...single, amount: 0 })),
        { income: 0, expenses: 0 },
    );
});

test('drafts and split parents add nothing', () => {
    assert.deepEqual(classifyCustomerTransaction(row({ status: 'draft' })), {
        income: 0,
        expenses: 0,
    });
    assert.deepEqual(
        classifyCustomerTransaction(row({ splitType: 'parent' })),
        { income: 0, expenses: 0 },
    );
    assert.deepEqual(classifyCustomerTransaction(row({ splitType: 'child' })), {
        income: 10_000,
        expenses: 0,
    });
});

test('year-closing entries are not returns, but are counted as rows', () => {
    const closing = { closingPeriodId: 'p2025', splitType: 'child' };
    const entries = [
        // Income debited and an expense credited, against equity.
        row({
            ...closing,
            debitAccountClass: 'income',
            creditAccountClass: 'equity',
        }),
        expense({
            ...closing,
            debitAccountClass: 'equity',
            creditAccountClass: 'expense',
        }),
        // Single entry: the reversed balance.
        ...[-10_000, 4_000].map((amount) =>
            row({
                ...closing,
                amount,
                creditAccountId: null,
                debitAccountId: null,
                creditAccountClass: null,
                debitAccountClass: null,
            }),
        ),
    ];
    for (const entry of entries) {
        assert.deepEqual(classifyCustomerTransaction(entry), {
            income: 0,
            expenses: 0,
        });
    }

    // The count follows the Transactions list, which does show them.
    const { allTime } = summarizeCustomerTransactions([row(), ...entries]);
    assert.deepEqual(allTime, {
        income: 10_000,
        expenses: 0,
        net: 10_000,
        transactionCount: 5,
    });
});

test('transactionDay reads the UTC day', () => {
    assert.equal(transactionDay('2026-03-10T23:30:00.000Z'), '2026-03-10');
    assert.equal(
        transactionDay(new Date('2026-12-31T00:00:00.000Z')),
        '2026-12-31',
    );
});

test('an empty customer has zero totals and no dates', () => {
    assert.deepEqual(summarizeCustomerTransactions([]), {
        period: {
            income: 0,
            expenses: 0,
            net: 0,
            transactionCount: 0,
            from: null,
            to: null,
        },
        allTime: { income: 0, expenses: 0, net: 0, transactionCount: 0 },
        firstDate: null,
        lastDate: null,
    });
});

test('the period is inclusive at both ends; all time sees every row', () => {
    const rows = [
        row({ date: new Date('2025-12-31T12:00:00.000Z'), amount: 1_000 }),
        row({ date: new Date('2026-01-01T00:00:00.000Z'), amount: 2_000 }),
        expense({ date: new Date('2026-06-15T08:00:00.000Z'), amount: 500 }),
        row({ date: new Date('2026-12-31T23:59:59.000Z'), amount: 4_000 }),
        row({ date: new Date('2027-01-01T00:00:00.000Z'), amount: 8_000 }),
    ];

    const summary = summarizeCustomerTransactions(rows, {
        from: '2026-01-01',
        to: '2026-12-31',
    });

    assert.deepEqual(summary.period, {
        income: 6_000,
        expenses: 500,
        net: 5_500,
        transactionCount: 3,
        from: '2026-01-01',
        to: '2026-12-31',
    });
    assert.deepEqual(summary.allTime, {
        income: 15_000,
        expenses: 500,
        net: 14_500,
        transactionCount: 5,
    });
    assert.equal(summary.firstDate, '2025-12-31');
    assert.equal(summary.lastDate, '2027-01-01');
});

test('drafts and split parents count like the Transactions list, not in the totals', () => {
    const rows = [
        row({ status: 'draft', amount: 99_000 }),
        row({ splitType: 'parent', amount: 3_000 }),
        row({ splitType: 'child', amount: 1_000 }),
        expense({ splitType: 'child', amount: 2_000 }),
    ];

    const { allTime, period } = summarizeCustomerTransactions(rows);

    assert.deepEqual(allTime, {
        income: 1_000,
        expenses: 2_000,
        net: -1_000,
        transactionCount: 4,
    });
    assert.deepEqual(period, { ...allTime, from: null, to: null });
});

test('an open-ended range keeps the other bound', () => {
    const rows = [
        row({ date: '2026-01-10T00:00:00.000Z', amount: 1_000 }),
        row({ date: '2026-02-10T00:00:00.000Z', amount: 2_000 }),
    ];

    assert.equal(
        summarizeCustomerTransactions(rows, { from: '2026-02-01' }).period
            .income,
        2_000,
    );
    assert.equal(
        summarizeCustomerTransactions(rows, { to: '2026-01-31' }).period.income,
        1_000,
    );
});

test('first and last dates include drafts', () => {
    const { firstDate, lastDate } = summarizeCustomerTransactions([
        row({ date: '2026-05-01T00:00:00.000Z' }),
        row({ date: '2026-01-02T00:00:00.000Z', status: 'draft' }),
        row({ date: '2026-09-09T00:00:00.000Z', status: 'draft' }),
    ]);
    assert.equal(firstDate, '2026-01-02');
    assert.equal(lastDate, '2026-09-09');
});
