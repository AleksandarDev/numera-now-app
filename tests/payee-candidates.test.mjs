import assert from 'node:assert/strict';
import { test } from 'node:test';

import { groupPayees, ibansFromNotes } from '../lib/payee-candidates.ts';

const IBAN_A = 'HR1210010051863000160';
const IBAN_B = 'DE89370400440532013000';
const IBAN_OWN = 'HR6323400091110000001';

let sequence = 0;
const tx = (payee, overrides = {}) => ({
    id: `t${++sequence}`,
    payee,
    date: '2026-03-01',
    isLocked: false,
    notes: null,
    ...overrides,
});
const customer = (name, overrides = {}) => ({
    id: name,
    name,
    friendlyName: null,
    ibans: [],
    ...overrides,
});
const group = (transactions, options = {}) =>
    groupPayees({ transactions, customers: [], ...options });

test('spellings of one name are one payee, named by the most used', () => {
    const [payee, ...rest] = group([
        tx('KONZUM D.D.', { date: '2026-01-05' }),
        tx('Konzum d.d.', { date: '2026-02-05' }),
        tx('  Konzum   d.d. ', { date: '2026-01-20' }),
        tx('Konžum'),
    ]);
    assert.equal(rest.length, 0);
    assert.equal(payee.name, 'Konzum d.d.');
    assert.deepEqual(payee.otherNames.sort(), ['KONZUM D.D.', 'Konžum']);
    assert.equal(payee.transactionCount, 4);
    assert.equal(payee.transactions.length, 4);
    assert.equal(payee.lastDate, '2026-03-01');
});

test('payees are listed by how many transactions they have', () => {
    assert.deepEqual(
        group([tx('Zeta'), tx('Beta'), tx('Alfa'), tx('Beta')]).map(
            ({ name, transactionCount }) => [name, transactionCount],
        ),
        [
            ['Beta', 2],
            ['Alfa', 1],
            ['Zeta', 1],
        ],
    );
});

test('names in other alphabets, or only a legal form, are kept apart', () => {
    assert.deepEqual(
        group([tx('Газпром'), tx('Лукойл'), tx('Газпром'), tx('AS')]).map(
            ({ name, transactionCount }) => [name, transactionCount],
        ),
        [
            ['Газпром', 2],
            ['AS', 1],
            ['Лукойл', 1],
        ],
    );
});

test('blank payees and what syncs write without a name are left out', () => {
    assert.deepEqual(
        group([
            tx(' '),
            tx('Bank Transfer In'),
            tx('Bank Transfer Out'),
            tx('Stripe Payment'),
        ]),
        [],
    );
});

test('payees that are a customer already are left out', () => {
    const transactions = [
        tx('Amazon EU Marketplace'),
        tx('Vercel, Inc.'),
        tx('HEP Elektra', { notes: `From: HEP | IBAN: ${IBAN_A}` }),
        tx('Someone new'),
    ];
    assert.deepEqual(
        group(transactions, {
            customers: [
                customer('Amazon'),
                customer('Vercel Payments', { friendlyName: 'Vercel' }),
                customer('Elektroprivreda', {
                    ibans: ['HR12 1001 0051 8630 0016 0'],
                }),
            ],
        }).map(({ name }) => name),
        ['Someone new'],
    );
});

test('one spelling that is a customer leaves the whole payee out', () => {
    const notes = `IBAN: ${IBAN_A}`;
    assert.deepEqual(
        group([tx('Hrvatski Telekom', { notes }), tx('HT', { notes })], {
            customers: [customer('HT')],
        }),
        [],
    );
});

test('payees with the same IBAN are one, with every name', () => {
    const [payee, ...rest] = group([
        tx('Hrvatski Telekom', { notes: `IBAN: ${IBAN_A}` }),
        tx('Hrvatski Telekom'),
        tx('T-HT', { notes: `IBAN: ${IBAN_A}`, date: '2026-05-01' }),
        tx('T-HT', { notes: `IBAN: ${IBAN_B}`, isLocked: true }),
    ]);
    assert.equal(rest.length, 0);
    assert.deepEqual([payee.name, ...payee.otherNames].sort(), [
        'Hrvatski Telekom',
        'T-HT',
    ]);
    assert.deepEqual(payee.ibans, [IBAN_B, IBAN_A]);
    assert.equal(payee.transactionCount, 3);
    assert.equal(payee.lockedCount, 1);
    assert.equal(payee.lastDate, '2026-05-01');
});

test('a chain of shared IBANs joins every payee in it, in any order', () => {
    const chain = [
        tx('One', { notes: `IBAN: ${IBAN_A}` }),
        tx('Three', { notes: `IBAN: ${IBAN_B}` }),
        tx('Two', { notes: `IBAN: ${IBAN_A} | IBAN: ${IBAN_B}` }),
    ];
    for (const transactions of [chain, [...chain].reverse()]) {
        const groups = group(transactions);
        assert.equal(groups.length, 1);
        assert.equal(groups[0].transactionCount, 3);
        // The key names the payee between listing and creating it.
        assert.equal(groups[0].key, 'one');
    }
});

test('locked transactions are counted but not linked', () => {
    const [payee, ...rest] = group([
        tx('Mixed', { id: 'open' }),
        tx('Mixed', { id: 'done', isLocked: true }),
        tx('All done', { isLocked: true }),
    ]);
    // Nothing of "All done" could be linked, so it isn't offered.
    assert.equal(rest.length, 0);
    assert.equal(payee.transactionCount, 1);
    assert.equal(payee.lockedCount, 1);
    assert.deepEqual(payee.transactions, [{ id: 'open', payee: 'Mixed' }]);
});

test('IBANs come from attached documents of the same issuer', () => {
    const transactions = [tx('Vercel Inc.', { id: 'v' }), tx('Other')];
    const documentIbans = [
        { transactionId: 'v', issuerName: 'Vercel', iban: IBAN_A },
        // A third party's document, no issuer, and not an IBAN.
        { transactionId: 'v', issuerName: 'Konzum', iban: IBAN_B },
        { transactionId: 'v', issuerName: null, iban: IBAN_B },
        { transactionId: 'v', issuerName: 'Vercel', iban: '12345' },
    ];
    const [other, vercel] = group(transactions, { documentIbans });
    assert.deepEqual(vercel.ibans, [IBAN_A]);
    assert.deepEqual(other.ibans, []);
});

test('the user’s own IBANs are never a payee’s', () => {
    const groups = group(
        [
            tx('First', { notes: `IBAN: ${IBAN_OWN}` }),
            tx('Second', { notes: `IBAN: ${IBAN_OWN} | IBAN: ${IBAN_B}` }),
        ],
        { ownIbans: ['HR63 2340 0091 1100 0000 1'] },
    );
    assert.deepEqual(
        groups.map(({ name, ibans }) => [name, ibans]),
        [
            ['First', []],
            ['Second', [IBAN_B]],
        ],
    );
});

test('ibansFromNotes reads only what the receipt import writes', () => {
    assert.deepEqual(
        ibansFromNotes(`From: HEP | IBAN: ${IBAN_A} | Ref: HR00 123`),
        [IBAN_A],
    );
    assert.deepEqual(ibansFromNotes('IBAN: HR12 1001 0051 8630 0016 0'), [
        IBAN_A,
    ]);
    for (const notes of [
        null,
        '',
        `Paid to ${IBAN_A}`,
        `Please use IBAN: ${IBAN_A}`,
        'IBAN: soon',
    ]) {
        assert.deepEqual(ibansFromNotes(notes), []);
    }
});
