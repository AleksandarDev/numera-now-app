import assert from 'node:assert/strict';
import test from 'node:test';
import { formatTransactionsExport } from '../features/transactions/export-transactions.ts';

const transactions = [
    {
        date: '2026-03-04T00:00:00.000Z',
        payeeCustomerName: 'Acme, Inc.',
        payee: 'ignored',
        amount: 12.5,
        status: 'pending',
        creditAccount: 'Bank',
        debitAccount: 'Office',
        notes: 'Says "hi"',
    },
    {
        date: '2026-03-05T00:00:00.000Z',
        payee: 'Corner shop',
        amount: 3,
        status: 'pending',
        account: 'Cash',
        notes: null,
        splitSummary: { status: 'completed' },
    },
];

test('CSV export has a header and escapes commas and quotes', () => {
    const csv = formatTransactionsExport(transactions, 'csv').split('\n');
    assert.equal(csv[0], 'Date,Payee,Amount,Status,Account,Notes');
    assert.equal(
        csv[1],
        '2026-03-04,"Acme, Inc.",12.50,pending,Bank,"Says ""hi"""',
    );
    // A split group exports its overall status.
    assert.equal(csv[2], '2026-03-05,Corner shop,3.00,completed,Cash,');
});

test('Markdown export is a table with dashes for empty cells', () => {
    const md = formatTransactionsExport([transactions[1]], 'md').split('\n');
    assert.equal(md.length, 3);
    assert.equal(md[1], '|---|---|---:|---|---|---|');
    assert.equal(
        md[2],
        '| 2026-03-05 | Corner shop | 3.00 | completed | Cash | - |',
    );
});
