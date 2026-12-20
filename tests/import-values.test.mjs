import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
    detectDateOrder,
    detectDecimalSeparator,
    parseImportAmount,
    parseImportDate,
    toMiliunits,
} from '../lib/import/parse-values.ts';

test('parseImportDate reads ISO, European and US dates', () => {
    assert.equal(parseImportDate('2026-03-05'), '2026-03-05');
    assert.equal(parseImportDate('2026-03-05T10:00:00Z'), '2026-03-05');
    assert.equal(parseImportDate('2026/3/5'), '2026-03-05');
    assert.equal(parseImportDate('05.03.2026'), '2026-03-05');
    assert.equal(parseImportDate('5.3.2026.'), '2026-03-05');
    assert.equal(parseImportDate('05.03.26'), '2026-03-05');
    assert.equal(parseImportDate('05/03/2026', 'dmy'), '2026-03-05');
    assert.equal(parseImportDate('03/05/2026', 'mdy'), '2026-03-05');
    assert.equal(parseImportDate('05.03.2026 14:22'), '2026-03-05');
});

test('parseImportDate returns null instead of guessing', () => {
    assert.equal(parseImportDate(''), null);
    assert.equal(parseImportDate(undefined), null);
    assert.equal(parseImportDate('yesterday'), null);
    assert.equal(parseImportDate('31.04.2026'), null);
    assert.equal(parseImportDate('29.02.2025'), null);
    assert.equal(parseImportDate('13/13/2026'), null);
});

test('detectDateOrder settles slash dates from the whole column', () => {
    assert.equal(detectDateOrder(['01/02/2026', '25/02/2026']), 'dmy');
    assert.equal(detectDateOrder(['01/02/2026', '02/25/2026']), 'mdy');
    assert.equal(detectDateOrder(['01/02/2026', '02/03/2026']), 'dmy');
    assert.equal(detectDateOrder(['2026-01-02', '2026-02-03']), 'ymd');
    assert.equal(detectDateOrder([]), 'dmy');
});

test('detectDecimalSeparator reads the column, not one value', () => {
    assert.equal(detectDecimalSeparator(['1.234,56', '12,00']), ',');
    assert.equal(detectDecimalSeparator(['1,234.56', '12.00']), '.');
    assert.equal(detectDecimalSeparator(['-12.5', '3.99']), '.');
    assert.equal(detectDecimalSeparator(['100', '200']), ',');
});

test('parseImportAmount handles separators, signs and currency', () => {
    assert.equal(parseImportAmount('1.234,56', ','), 1234.56);
    assert.equal(parseImportAmount('1,234.56', '.'), 1234.56);
    assert.equal(parseImportAmount('1 234,56 EUR', ','), 1234.56);
    assert.equal(parseImportAmount('€ -12,50', ','), -12.5);
    assert.equal(parseImportAmount('12,50-', ','), -12.5);
    assert.equal(parseImportAmount('(12.50)', '.'), -12.5);
    assert.equal(parseImportAmount('+7', ','), 7);
    assert.equal(parseImportAmount('−3,10', ','), -3.1);
    // A lone separator with three digits after it groups thousands.
    assert.equal(parseImportAmount('1.234', ','), 1234);
    assert.equal(parseImportAmount('1,234', '.'), 1234);
    // …but not when the groups don't line up.
    assert.equal(parseImportAmount('12.5', ','), 12.5);
});

test('parseImportAmount returns null for text that is not an amount', () => {
    assert.equal(parseImportAmount('', ','), null);
    assert.equal(parseImportAmount(null, ','), null);
    assert.equal(parseImportAmount('abc', ','), null);
    assert.equal(parseImportAmount('12,3,4', ','), null);
});

test('toMiliunits rounds to whole miliunits', () => {
    assert.equal(toMiliunits(12.5), 12500);
    assert.equal(toMiliunits(-0.1), -100);
    assert.equal(toMiliunits(1.0005), 1001);
});
