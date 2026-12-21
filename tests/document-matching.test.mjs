import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
    hasMatchableFields,
    MATCH_WINDOW_DAYS,
    scoreTransaction,
    suggestTransactions,
} from '../lib/document-matching.ts';
import { invoiceDocumentFields } from '../lib/import/invoices.ts';

const doc = (overrides = {}) => ({
    documentDate: '2026-03-10',
    uploadedAt: '2026-03-20T09:30:00.000Z',
    amount: 124500,
    issuerName: 'Vercel Inc.',
    issuerIban: null,
    ...overrides,
});

const tx = (overrides = {}) => ({
    id: 't1',
    date: '2026-03-10T00:00:00.000Z',
    amount: -124500,
    payee: null,
    payeeCustomerId: null,
    payeeCustomerName: null,
    customerIbans: [],
    splitType: null,
    ...overrides,
});

const kinds = (match) => match.reasons.map((reason) => reason.kind);

test('an exact amount on the same day ranks first', () => {
    const matches = suggestTransactions(doc(), [
        tx({ id: 'far', date: '2026-04-15' }),
        tx({ id: 'close', date: '2026-03-12' }),
        tx({ id: 'exact', date: '2026-03-10' }),
        tx({ id: 'other', amount: -9900 }),
    ]);
    assert.deepEqual(
        matches.map((match) => match.transactionId),
        ['exact', 'close', 'far'],
    );
    assert.deepEqual(kinds(matches[0]), ['amount', 'date']);
    assert.equal(matches[0].reasons[1].label, 'Same day');
    assert.equal(matches[1].reasons[1].label, '2 days apart');
});

test('amounts compare by size and within 1%', () => {
    assert.deepEqual(kinds(scoreTransaction(doc(), tx({ amount: 124500 }))), [
        'amount',
        'date',
    ]);
    // 1% of 124.50 is 1.245.
    assert.deepEqual(kinds(scoreTransaction(doc(), tx({ amount: -125700 }))), [
        'amount-close',
        'date',
    ]);
    assert.equal(
        scoreTransaction(doc({ issuerName: null }), tx({ amount: -126000 })),
        null,
    );
});

test('the date bands are ±3, ±14 and ±45 days', () => {
    const score = (date) =>
        scoreTransaction(doc({ issuerName: null }), tx({ date })).score;
    assert.equal(score('2026-03-13'), 40 + 25);
    assert.equal(score('2026-03-14'), 40 + 15);
    assert.equal(score('2026-03-24'), 40 + 15);
    assert.equal(score('2026-03-25'), 40 + 5);
    assert.equal(score('2026-04-24'), 40 + 5);
    assert.equal(MATCH_WINDOW_DAYS, 45);
    assert.equal(
        scoreTransaction(doc(), tx({ date: '2026-04-25' })),
        null,
        'outside the window',
    );
});

test('the issuer matches the payee or customer by normalised name', () => {
    const noAmount = doc({ amount: null });
    assert.deepEqual(
        scoreTransaction(noAmount, tx({ payee: 'VERCEL' })).reasons[0],
        { kind: 'name', label: 'Issuer matches the payee' },
    );
    assert.deepEqual(
        scoreTransaction(
            noAmount,
            tx({ payee: 'Card 1234', payeeCustomerName: 'Vercel' }),
        ).reasons[0],
        { kind: 'name', label: 'Issuer matches the customer' },
    );
    assert.deepEqual(
        kinds(
            scoreTransaction(
                doc({ amount: null, issuerName: 'Hrvatski Telekom d.d.' }),
                tx({ payee: 'TELEKOM' }),
            ),
        ),
        ['name', 'date'],
    );
    assert.deepEqual(
        kinds(
            scoreTransaction(
                doc({ amount: null, issuerName: 'Konzum plus d.o.o.' }),
                tx({ payee: 'KONZUM PJ 0412 ZAGREB' }),
            ),
        ),
        ['name-word', 'date'],
    );
    assert.equal(
        scoreTransaction(noAmount, tx({ payee: 'Netlify' })),
        null,
        'a date alone suggests nothing',
    );
});

test("the issuer IBAN matches the customer's IBANs", () => {
    const match = scoreTransaction(
        doc({
            amount: null,
            issuerName: null,
            issuerIban: 'hr12 1001 0051 8630 0016 0',
        }),
        tx({
            payeeCustomerName: 'Studio d.o.o.',
            customerIbans: ['HR1210010051863000160'],
        }),
    );
    assert.deepEqual(match.reasons[0], {
        kind: 'iban',
        label: 'IBAN belongs to Studio d.o.o.',
    });
    assert.equal(match.score, 30 + 25);
});

test('every signal adds up', () => {
    const match = scoreTransaction(
        doc({ issuerIban: 'HR1210010051863000160' }),
        tx({
            payee: 'Vercel',
            payeeCustomerName: 'Vercel',
            customerIbans: ['HR1210010051863000160'],
        }),
    );
    assert.deepEqual(kinds(match), ['amount', 'iban', 'name', 'date']);
    assert.equal(match.score, 40 + 30 + 25 + 25);
});

test('without a document date the upload date counts half', () => {
    const match = scoreTransaction(
        doc({ documentDate: null }),
        tx({ date: '2026-03-19' }),
    );
    assert.deepEqual(match.reasons.at(-1), {
        kind: 'upload-date',
        label: '1 day apart from the upload',
    });
    assert.equal(match.score, 40 + 13);
});

test('split parents are never suggested', () => {
    assert.equal(scoreTransaction(doc(), tx({ splitType: 'parent' })), null);
    assert.notEqual(scoreTransaction(doc(), tx({ splitType: 'child' })), null);
});

test('suggestions keep the best five, ties by date then id', () => {
    const many = Array.from({ length: 8 }, (_, index) =>
        tx({
            id: `t${index}`,
            date: `2026-03-${String(10 + index).padStart(2, '0')}`,
        }),
    );
    const matches = suggestTransactions(doc({ issuerName: null }), [
        tx({ id: 'b', date: '2026-03-10' }),
        tx({ id: 'a', date: '2026-03-10' }),
        ...many,
    ]);
    assert.equal(matches.length, 5);
    assert.deepEqual(
        matches.slice(0, 3).map((match) => match.transactionId),
        ['a', 'b', 't0'],
    );
    assert.equal(suggestTransactions(doc(), [tx()], { limit: 0 }).length, 0);
});

test('hasMatchableFields needs an amount, an issuer or an IBAN', () => {
    assert.equal(
        hasMatchableFields(
            doc({ amount: null, issuerName: null, issuerIban: null }),
        ),
        false,
    );
    assert.equal(
        hasMatchableFields(doc({ issuerName: 'd.o.o.', amount: null })),
        false,
    );
    assert.equal(hasMatchableFields(doc({ issuerName: null })), true);
});

test('invoiceDocumentFields reads the supplier as the issuer', () => {
    assert.deepEqual(
        invoiceDocumentFields({
            issueDate: new Date('2026-03-10T00:00:00.000Z'),
            totalAmount: -124.5,
            currency: 'eur',
            supplierName: ' Vercel Inc. ',
            supplierVatId: 'US123',
            payeeIban: 'hr12 1001 0051 8630 0016 0',
            invoiceNumber: 'INV-7',
        }),
        {
            documentDate: '2026-03-10',
            amount: 124500,
            currency: 'EUR',
            issuerName: 'Vercel Inc.',
            issuerVatNumber: 'US123',
            issuerIban: 'HR1210010051863000160',
            invoiceNumber: 'INV-7',
        },
    );
    assert.deepEqual(
        invoiceDocumentFields({
            issueDate: new Date('not a date'),
            totalAmount: 0,
            currency: '',
            supplierName: 'Unknown Supplier',
            payeeIban: 'not an iban',
            invoiceNumber: 'Unknown',
        }),
        {
            documentDate: null,
            amount: null,
            currency: null,
            issuerName: null,
            issuerVatNumber: null,
            issuerIban: null,
            invoiceNumber: null,
        },
    );
});
