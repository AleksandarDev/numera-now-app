import assert from 'node:assert/strict';
import { test } from 'node:test';

import { buildClosingEntries, summarizeClosing } from '../lib/year-closing.ts';

let nextId = 0;

/** One transaction as it touches `account`, an income or expense account. */
const row = (accountClass, account, amount, refs, extra) => ({
    transactionId: `t${nextId++}`,
    status: 'completed',
    amount,
    singleAccountId: refs.single ?? null,
    creditAccountId: refs.credit ?? null,
    debitAccountId: refs.debit ?? null,
    accountId: account,
    accountName: account,
    accountCode: null,
    accountClass,
    accountType: 'neutral',
    ...extra,
});
const sold = (amount, extra) =>
    row('income', 'sales', amount, { debit: 'bank', credit: 'sales' }, extra);
const refunded = (amount) =>
    row('income', 'sales', amount, { debit: 'sales', credit: 'bank' });
const spent = (amount) =>
    row('expense', 'rent', amount, { debit: 'rent', credit: 'bank' });
const gotBack = (amount) =>
    row('expense', 'rent', amount, { debit: 'bank', credit: 'rent' });

const DOUBLE = {
    doubleEntryMode: true,
    profitAndLossAccountId: 'pl',
    retainedEarningsAccountId: 're',
};
const SINGLE = { ...DOUBLE, doubleEntryMode: false };

/** Debits less credits per account; what a set of entries does to each. */
const netDebits = (entries) => {
    const totals = {};
    for (const { amount, debitAccountId, creditAccountId } of entries) {
        totals[debitAccountId] = (totals[debitAccountId] ?? 0) + amount;
        totals[creditAccountId] = (totals[creditAccountId] ?? 0) - amount;
    }
    return totals;
};

test('expenses are subtracted from income', () => {
    const summary = summarizeClosing([sold(1000), spent(400)]);
    assert.equal(summary.totalIncome, 1000);
    assert.equal(summary.totalExpenses, 400);
    assert.equal(summary.netResult, 600);
});

test('returns are subtracted from their own account', () => {
    const summary = summarizeClosing([
        sold(1000),
        refunded(100),
        spent(400),
        gotBack(50),
    ]);
    assert.equal(summary.totalIncome, 900);
    assert.equal(summary.totalExpenses, 350);
    assert.equal(summary.netResult, 550);
});

test('double entry: closed accounts and P&L end at zero, equity gets the result', () => {
    for (const rows of [
        [sold(1000), spent(400)],
        [sold(400), spent(1000)],
        [sold(1000), refunded(1200), spent(400), gotBack(900)],
    ]) {
        const summary = summarizeClosing(rows);
        const entries = buildClosingEntries(summary, DOUBLE);
        const moved = netDebits(entries);

        assert.ok(entries.every((entry) => entry.amount > 0));
        // Income is held as credits and expenses as debits, so these cancel.
        assert.equal(moved.sales, summary.totalIncome);
        assert.equal(moved.rent, -summary.totalExpenses);
        assert.equal(moved.pl, 0);
        assert.equal(moved.re, -summary.netResult);
    }
});

test('double entry: breaking even needs no transfer', () => {
    const summary = summarizeClosing([sold(400), spent(400)]);
    const entries = buildClosingEntries(summary, DOUBLE);
    assert.deepEqual(
        entries.map((entry) => entry.kind),
        ['account', 'account'],
    );
});

test('double entry: without retained earnings the result stays in P&L', () => {
    const entries = buildClosingEntries(
        summarizeClosing([sold(1000), spent(400)]),
        { ...DOUBLE, retainedEarningsAccountId: undefined },
    );
    assert.deepEqual(netDebits(entries), { sales: 1000, rent: -400, pl: -600 });
});

test('single entry: amounts keep their own sign and the entries cancel out', () => {
    const summary = summarizeClosing([
        row('income', 'sales', 1000, { single: 'sales' }),
        row('expense', 'rent', -400, { single: 'rent' }),
        row('expense', 'rent', 50, { single: 'rent' }),
    ]);
    assert.equal(summary.totalExpenses, 350);
    assert.equal(summary.netResult, 650);

    assert.deepEqual(
        buildClosingEntries(summary, SINGLE).map(({ accountId, amount }) => [
            accountId,
            amount,
        ]),
        [
            ['sales', -1000],
            ['rent', 350],
            ['pl', 650],
        ],
    );
});

test('a double entry is read by its sides, not by its single account', () => {
    const summary = summarizeClosing([
        sold(1000),
        // Names the account, but posts between two others.
        row('income', 'sales', 700, {
            single: 'sales',
            debit: 'till',
            credit: 'bank',
        }),
        // Posted to both sides of the same account: nothing moved.
        row('income', 'sales', 300, { debit: 'sales', credit: 'sales' }),
    ]);
    assert.equal(summary.totalIncome, 1000);
});

test('drafts are left out and counted once each', () => {
    const summary = summarizeClosing([
        sold(1000),
        sold(99, { status: 'draft', transactionId: 'draft' }),
        // The same draft, seen from the expense account it debits.
        row(
            'expense',
            'rent',
            99,
            { debit: 'rent', credit: 'sales' },
            { status: 'draft', transactionId: 'draft' },
        ),
    ]);
    assert.equal(summary.netResult, 1000);
    assert.equal(summary.draftCount, 1);
});

test('accounts that come to zero have nothing to close', () => {
    const summary = summarizeClosing([sold(1000), refunded(1000)]);
    assert.deepEqual(summary.incomeAccounts, []);
    assert.deepEqual(buildClosingEntries(summary, DOUBLE), []);
});
