import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
    buildLedger,
    compareLedgerEntries,
    getBalanceChange,
    getCounterSide,
    getMonthKey,
    getNormalBalance,
    getOpeningBalance,
    getPosting,
} from '../lib/ledger.ts';

const BANK = 'bank';
const SALES = 'sales';
const RENT = 'rent';

test('getNormalBalance follows the account class and defaults to debit', () => {
    assert.equal(getNormalBalance('asset'), 'debit');
    assert.equal(getNormalBalance('expense'), 'debit');
    assert.equal(getNormalBalance('liability'), 'credit');
    assert.equal(getNormalBalance('equity'), 'credit');
    assert.equal(getNormalBalance('income'), 'credit');
    assert.equal(getNormalBalance(null), 'debit');
    assert.equal(getNormalBalance(undefined), 'debit');
    assert.equal(getNormalBalance('toString'), 'debit');
});

test('getPosting puts the amount on the side that names the account', () => {
    const sale = {
        amount: 5000,
        debitAccountId: BANK,
        creditAccountId: SALES,
    };
    assert.deepEqual(getPosting(sale, BANK), { debit: 5000, credit: 0 });
    assert.deepEqual(getPosting(sale, SALES), { debit: 0, credit: 5000 });
    assert.deepEqual(getPosting(sale, RENT), { debit: 0, credit: 0 });
});

test('getPosting posts both sides of a transfer to the same account', () => {
    const transfer = {
        amount: 700,
        debitAccountId: BANK,
        creditAccountId: BANK,
    };
    assert.deepEqual(getPosting(transfer, BANK), { debit: 700, credit: 700 });
});

test('getPosting reads legacy single entries by sign', () => {
    assert.deepEqual(getPosting({ amount: 1200, accountId: BANK }, BANK), {
        debit: 1200,
        credit: 0,
    });
    assert.deepEqual(getPosting({ amount: -300, accountId: BANK }, BANK), {
        debit: 0,
        credit: 300,
    });
    // The double-entry sides win over the legacy account.
    assert.deepEqual(
        getPosting(
            { amount: 400, accountId: BANK, creditAccountId: BANK },
            BANK,
        ),
        { debit: 0, credit: 400 },
    );
});

test('getPosting moves a negative amount to the other side', () => {
    assert.deepEqual(getPosting({ amount: -250, debitAccountId: BANK }, BANK), {
        debit: 0,
        credit: 250,
    });
    assert.deepEqual(
        getPosting({ amount: -250, creditAccountId: BANK }, BANK),
        { debit: 250, credit: 0 },
    );
});

test('getBalanceChange follows the normal balance', () => {
    const posting = { debit: 1000, credit: 300 };
    assert.equal(getBalanceChange(posting, 'debit'), 700);
    assert.equal(getBalanceChange(posting, 'credit'), -700);
});

test('getCounterSide is the side that holds the other account', () => {
    const sale = {
        amount: 5000,
        debitAccountId: BANK,
        creditAccountId: SALES,
    };
    assert.equal(getCounterSide(sale, BANK), 'credit');
    assert.equal(getCounterSide(sale, SALES), 'debit');
    assert.equal(getCounterSide({ amount: 1, accountId: BANK }, BANK), null);
});

test('getOpeningBalance adds everything before the period to the account opening', () => {
    const prior = [
        { amount: 10000, debitAccountId: BANK, creditAccountId: SALES },
        { amount: 2500, debitAccountId: RENT, creditAccountId: BANK },
        { amount: 99999, debitAccountId: RENT, creditAccountId: SALES },
    ];
    assert.equal(
        getOpeningBalance({
            accountId: BANK,
            normalBalance: 'debit',
            accountOpeningBalance: 1000,
            priorEntries: prior,
        }),
        1000 + 10000 - 2500,
    );
    assert.equal(
        getOpeningBalance({
            accountId: SALES,
            normalBalance: 'credit',
            accountOpeningBalance: 0,
            priorEntries: prior,
        }),
        10000 + 99999,
    );
    assert.equal(
        getOpeningBalance({
            accountId: BANK,
            normalBalance: 'debit',
            accountOpeningBalance: 500,
            priorEntries: [],
        }),
        500,
    );
});

test('getMonthKey uses the UTC month', () => {
    assert.equal(getMonthKey('2025-01-31T23:30:00.000Z'), '2025-01');
    assert.equal(getMonthKey(new Date(Date.UTC(2024, 11, 1))), '2024-12');
});

test('compareLedgerEntries orders by date, then by id', () => {
    const entries = [
        { id: 'b', date: '2025-02-01T00:00:00.000Z', amount: 0 },
        { id: 'c', date: '2025-01-15T00:00:00.000Z', amount: 0 },
        { id: 'a', date: '2025-02-01T00:00:00.000Z', amount: 0 },
    ];
    assert.deepEqual(
        [...entries].sort(compareLedgerEntries).map((entry) => entry.id),
        ['c', 'a', 'b'],
    );
});

const bankEntries = [
    // Out of order on purpose: buildLedger sorts by date.
    {
        id: 't3',
        date: '2025-02-03T00:00:00.000Z',
        amount: 4000,
        debitAccountId: RENT,
        creditAccountId: BANK,
    },
    {
        id: 't1',
        date: '2025-01-05T00:00:00.000Z',
        amount: 10000,
        debitAccountId: BANK,
        creditAccountId: SALES,
    },
    {
        id: 't2',
        date: '2025-01-20T00:00:00.000Z',
        amount: 3000,
        debitAccountId: RENT,
        creditAccountId: BANK,
    },
    {
        id: 't4',
        date: '2025-04-10T00:00:00.000Z',
        amount: 500,
        debitAccountId: BANK,
        creditAccountId: SALES,
    },
];

test('buildLedger gives each entry its posting and running balance', () => {
    const ledger = buildLedger({
        accountId: BANK,
        normalBalance: 'debit',
        openingBalance: 2000,
        entries: bankEntries,
    });

    assert.deepEqual(
        ledger.entries.map(({ id, debit, credit, balance, month }) => ({
            id,
            debit,
            credit,
            balance,
            month,
        })),
        [
            {
                id: 't1',
                debit: 10000,
                credit: 0,
                balance: 12000,
                month: '2025-01',
            },
            {
                id: 't2',
                debit: 0,
                credit: 3000,
                balance: 9000,
                month: '2025-01',
            },
            {
                id: 't3',
                debit: 0,
                credit: 4000,
                balance: 5000,
                month: '2025-02',
            },
            {
                id: 't4',
                debit: 500,
                credit: 0,
                balance: 5500,
                month: '2025-04',
            },
        ],
    );
    assert.equal(ledger.openingBalance, 2000);
    assert.equal(ledger.closingBalance, 5500);
    assert.equal(ledger.debit, 10500);
    assert.equal(ledger.credit, 7000);
    // The entries keep their own fields.
    assert.equal(ledger.entries[0].creditAccountId, SALES);
    // The input is left as it was.
    assert.equal(bankEntries[0].id, 't3');
});

test('buildLedger summarises each month with entries, carrying balances over', () => {
    const ledger = buildLedger({
        accountId: BANK,
        normalBalance: 'debit',
        openingBalance: 2000,
        entries: bankEntries,
    });

    assert.deepEqual(ledger.months, [
        {
            month: '2025-01',
            opening: 2000,
            closing: 9000,
            debit: 10000,
            credit: 3000,
        },
        {
            month: '2025-02',
            opening: 9000,
            closing: 5000,
            debit: 0,
            credit: 4000,
        },
        // March has no entries, so no month; April opens where February closed.
        {
            month: '2025-04',
            opening: 5000,
            closing: 5500,
            debit: 500,
            credit: 0,
        },
    ]);

    for (const month of ledger.months) {
        assert.equal(
            month.closing,
            month.opening + getBalanceChange(month, 'debit'),
        );
    }
});

test('buildLedger runs credit-normal balances the other way', () => {
    const ledger = buildLedger({
        accountId: SALES,
        normalBalance: 'credit',
        openingBalance: 0,
        entries: bankEntries,
    });

    // Only the sales entries post to Sales; the rent ones post nothing.
    assert.deepEqual(
        ledger.entries.map((entry) => entry.balance),
        [10000, 10000, 10000, 10500],
    );
    assert.equal(ledger.closingBalance, 10500);
    assert.equal(ledger.credit, 10500);
    assert.equal(ledger.debit, 0);
});

test('buildLedger with no entries closes at the opening balance', () => {
    const ledger = buildLedger({
        accountId: BANK,
        normalBalance: 'debit',
        openingBalance: -1250,
        entries: [],
    });
    assert.deepEqual(ledger, {
        openingBalance: -1250,
        closingBalance: -1250,
        debit: 0,
        credit: 0,
        entries: [],
        months: [],
    });
});

test('a period split anywhere ends at the same balance as the whole history', () => {
    const accountOpeningBalance = 750;
    const whole = buildLedger({
        accountId: BANK,
        normalBalance: 'debit',
        openingBalance: accountOpeningBalance,
        entries: bankEntries,
    });

    const from = new Date('2025-02-01T00:00:00.000Z').getTime();
    const prior = bankEntries.filter(
        (entry) => new Date(entry.date).getTime() < from,
    );
    const inPeriod = bankEntries.filter(
        (entry) => new Date(entry.date).getTime() >= from,
    );
    const period = buildLedger({
        accountId: BANK,
        normalBalance: 'debit',
        openingBalance: getOpeningBalance({
            accountId: BANK,
            normalBalance: 'debit',
            accountOpeningBalance,
            priorEntries: prior,
        }),
        entries: inPeriod,
    });

    assert.equal(period.openingBalance, whole.months[0].closing);
    assert.equal(period.closingBalance, whole.closingBalance);
    assert.deepEqual(period.months, whole.months.slice(1));
});
