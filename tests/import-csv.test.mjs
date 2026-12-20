import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
    autoMapColumns,
    buildCsvRows,
    findHeaderRow,
    mappingSignature,
    validateMapping,
} from '../lib/import/csv.ts';

const croatianBank = [
    ['Izvod br. 12', '', '', '', ''],
    ['IBAN: HR1210010051863000160', '', '', '', ''],
    [
        'Datum knjiženja',
        'Opis plaćanja',
        'Platitelj/Primatelj',
        'IBAN',
        'Iznos',
    ],
    ['05.03.2026', 'Hosting', 'Vercel Inc.', '', '-20,00'],
    [
        '06.03.2026',
        'Račun 12',
        'Kupac d.o.o.',
        'HR12 1001 0051 8630 0016 0',
        '1.250,00',
    ],
    ['', '', '', '', ''],
    ['bad date', 'Fee', 'Bank', '', '-1,00'],
];

test('findHeaderRow skips the account lines above the table', () => {
    assert.equal(findHeaderRow(croatianBank), 2);
    assert.equal(
        findHeaderRow([
            ['Date', 'Amount'],
            ['2026-01-01', '1'],
        ]),
        0,
    );
});

test('autoMapColumns recognises Croatian headers', () => {
    const headerIndex = findHeaderRow(croatianBank);
    const mapping = autoMapColumns(
        croatianBank[headerIndex],
        croatianBank.slice(headerIndex + 1),
    );
    assert.deepEqual(mapping, [
        'date',
        'notes',
        'payee',
        'payeeIban',
        'amount',
    ]);
    assert.deepEqual(validateMapping(mapping), []);
});

test('autoMapColumns prefers money in/out columns over a plain amount', () => {
    const mapping = autoMapColumns(
        ['Booking date', 'Description', 'Credit', 'Debit', 'Amount'],
        [['2026-01-02', 'x', '10.00', '', '10.00']],
    );
    assert.deepEqual(mapping, ['date', 'notes', 'inflow', 'outflow', null]);
});

test('autoMapColumns finds date and IBAN columns from their values', () => {
    const mapping = autoMapColumns(
        ['Col A', 'Col B', 'Iznos'],
        [
            ['2026-01-02', 'DE89370400440532013000', '1,00'],
            ['2026-01-03', 'DE89370400440532013000', '2,00'],
        ],
    );
    assert.deepEqual(mapping, ['date', 'payeeIban', 'amount']);
});

test('a "date" header whose values are not dates is not the date column', () => {
    const mapping = autoMapColumns(
        ['Value date', 'Datum'],
        [['10,00', '2026-01-02']],
    );
    assert.equal(mapping[1], 'date');
    assert.notEqual(mapping[0], 'date');
});

test('validateMapping explains what is missing', () => {
    assert.deepEqual(validateMapping([null, null]), [
        'Choose the date column.',
        'Choose the amount column, or the money in and money out columns.',
    ]);
    assert.deepEqual(validateMapping(['date', 'amount', 'inflow']), [
        'Use either one amount column or money in and money out columns, not both.',
    ]);
    assert.deepEqual(validateMapping(['date', 'date', 'amount']), [
        'Only one column can be Date.',
    ]);
});

test('buildCsvRows reads rows and keeps errors instead of guessing', () => {
    const headerIndex = findHeaderRow(croatianBank);
    const mapping = autoMapColumns(
        croatianBank[headerIndex],
        croatianBank.slice(headerIndex + 1),
    );
    const rows = buildCsvRows(croatianBank, headerIndex, mapping);

    assert.equal(rows.length, 3, 'the empty row is dropped');
    assert.deepEqual(
        { ...rows[0], key: undefined, source: undefined },
        {
            key: undefined,
            date: '2026-03-05',
            amount: -20000,
            payee: 'Vercel Inc.',
            payeeIban: null,
            notes: 'Hosting',
            externalRef: null,
            errors: [],
            source: undefined,
        },
    );
    assert.equal(rows[1].amount, 1250000);
    assert.equal(rows[1].payeeIban, 'HR1210010051863000160');
    assert.equal(rows[2].date, null);
    assert.deepEqual(rows[2].errors, ['Can\'t read the date "bad date".']);
    assert.equal(rows[2].source.line, 7);
});

test('buildCsvRows turns money in/out columns into signed amounts', () => {
    const data = [
        ['Date', 'In', 'Out', 'Memo', 'Memo 2'],
        ['2026-01-02', '10.50', '', 'a', 'b'],
        ['2026-01-03', '', '4.25', 'c', ''],
        ['2026-01-04', '', '', 'empty', ''],
    ];
    const rows = buildCsvRows(data, 0, [
        'date',
        'inflow',
        'outflow',
        'notes',
        'notes',
    ]);
    assert.equal(rows[0].amount, 10500);
    assert.equal(rows[0].notes, 'a b');
    assert.equal(rows[1].amount, -4250);
    assert.deepEqual(rows[2].errors, ['The amount is 0.']);
});

test('mappingSignature ignores case and punctuation in headers', () => {
    assert.equal(
        mappingSignature(['Datum knjiženja', 'IZNOS']),
        mappingSignature(['datum knjizenja ', 'Iznos']),
    );
});
