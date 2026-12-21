import assert from 'node:assert/strict';
import { test } from 'node:test';

import { fallbackDocumentType } from '../lib/document-categorization.ts';
import {
    cleanDay,
    cleanExtractedFields,
    cleanManualFields,
    hasAnyField,
} from '../lib/document-fields.ts';

test('cleanDay keeps real calendar days only', () => {
    assert.equal(cleanDay('2026-03-10'), '2026-03-10');
    assert.equal(cleanDay('2026-03-10T00:00:00.000Z'), '2026-03-10');
    assert.equal(cleanDay('2026-02-30'), null);
    assert.equal(cleanDay('10.03.2026'), null);
    assert.equal(cleanDay('1899-01-01'), null);
    assert.equal(cleanDay(null), null);
});

test('cleanExtractedFields tidies what the Claude API read', () => {
    assert.deepEqual(
        cleanExtractedFields({
            documentDate: '2026-03-10',
            totalAmount: -124.5,
            currency: 'eur',
            issuerName: '  Vercel   Inc. ',
            issuerVatNumber: 'hr12345678901',
            issuerIban: 'hr12 1001 0051 8630 0016 0',
            invoiceNumber: 'INV-7',
        }),
        {
            documentDate: '2026-03-10',
            amount: 124500,
            currency: 'EUR',
            issuerName: 'Vercel Inc.',
            issuerVatNumber: 'HR12345678901',
            issuerIban: 'HR1210010051863000160',
            invoiceNumber: 'INV-7',
        },
    );
    assert.deepEqual(
        cleanExtractedFields({
            documentDate: 'March 10',
            totalAmount: 0,
            currency: 'euro',
            issuerName: '   ',
            issuerIban: '12345',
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

test('cleanManualFields returns only the fields sent', () => {
    assert.deepEqual(cleanManualFields({}), {});
    assert.deepEqual(cleanManualFields({ amount: -2500, issuerName: '' }), {
        amount: 2500,
        issuerName: null,
    });
    assert.deepEqual(cleanManualFields({ documentDate: null }), {
        documentDate: null,
    });
    // A typed IBAN that doesn't validate is kept as typed.
    assert.deepEqual(cleanManualFields({ issuerIban: 'HR12 3' }), {
        issuerIban: 'HR12 3',
    });
    assert.deepEqual(cleanManualFields({ amount: 1.5 }), { amount: null });
});

test('hasAnyField ignores empty values', () => {
    assert.equal(hasAnyField({}), false);
    assert.equal(hasAnyField({ issuerName: null }), false);
    assert.equal(hasAnyField({ amount: 100 }), true);
});

test('fallbackDocumentType prefers Other, then invoices, then the first', () => {
    const types = (...names) =>
        names.map((name, index) => ({ id: `t${index}`, name }));
    assert.equal(
        fallbackDocumentType(types('Contract', 'Račun', 'Ostalo')).name,
        'Ostalo',
    );
    assert.equal(
        fallbackDocumentType(types('Contract', 'Računi')).name,
        'Računi',
    );
    assert.equal(
        fallbackDocumentType(types('Contract', 'Receipt')).name,
        'Receipt',
    );
    assert.equal(
        fallbackDocumentType(types('Contract', 'Photo')).name,
        'Contract',
    );
    assert.equal(fallbackDocumentType([]), null);
});
