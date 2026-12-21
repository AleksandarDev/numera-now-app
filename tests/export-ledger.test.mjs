import assert from 'node:assert/strict';
import test from 'node:test';
import {
    formatLedgerCsv,
    getLedgerFileName,
} from '../features/accounts/export-ledger.ts';

const ledger = {
    account: { name: 'Žiro račun', code: '1000' },
    from: '2025-01-01',
    to: '2025-12-31',
    openingBalance: 1500,
    entries: [
        {
            date: '2025-01-05T00:00:00.000Z',
            customerName: 'Acme, Inc.',
            payee: 'ignored',
            notes: 'Invoice "7"',
            status: 'completed',
            counterAccount: { name: 'Sales', code: '7500' },
            debit: 250,
            credit: 0,
            balance: 1750,
        },
        {
            date: '2025-02-01T00:00:00.000Z',
            payee: 'Landlord',
            notes: null,
            status: 'pending',
            counterAccount: null,
            debit: 0,
            credit: 1000.5,
            balance: 749.5,
        },
    ],
};

test('ledger CSV starts with the opening balance and escapes cells', () => {
    const lines = formatLedgerCsv(ledger).split('\n');
    assert.deepEqual(lines, [
        'Date,Description,Notes,Counter-account,Status,Debit,Credit,Balance',
        '2025-01-01,Opening balance,,,,,,1500.00',
        '2025-01-05,"Acme, Inc.","Invoice ""7""",7500 Sales,completed,250.00,,1750.00',
        '2025-02-01,Landlord,,,pending,,1000.50,749.50',
    ]);
});

test('ledger CSV for all time leaves the opening date empty', () => {
    const lines = formatLedgerCsv({
        ...ledger,
        from: null,
        to: null,
        entries: [],
    }).split('\n');
    assert.deepEqual(lines, [
        'Date,Description,Notes,Counter-account,Status,Debit,Credit,Balance',
        ',Opening balance,,,,,,1500.00',
    ]);
});

test('ledger file name has the account and the period', () => {
    assert.equal(
        getLedgerFileName(ledger),
        'ledger-1000-ziro-racun-2025-01-01-2025-12-31.csv',
    );
    assert.equal(
        getLedgerFileName({
            ...ledger,
            account: { name: '***' },
            from: null,
            to: null,
        }),
        'ledger-account.csv',
    );
});
