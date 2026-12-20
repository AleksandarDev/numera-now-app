import assert from 'node:assert/strict';
import { test } from 'node:test';

import { toCreatePayload, toUpdatePayload } from '../lib/import/commit.ts';
import {
    invoiceDirection,
    invoiceToImportRow,
    normalizeVatId,
} from '../lib/import/invoices.ts';
import {
    findDuplicates,
    inClosedPeriod,
    matchCustomer,
    normalizeName,
    similarNames,
} from '../lib/import/match.ts';

const tx = (overrides) => ({
    id: 't1',
    date: '2026-03-05T00:00:00.000Z',
    amount: 20000,
    payee: null,
    payeeCustomerId: null,
    payeeCustomerName: null,
    notes: null,
    accountId: null,
    creditAccountId: null,
    debitAccountId: null,
    splitType: null,
    status: 'pending',
    ...overrides,
});

const row = (overrides) => ({
    key: 'r1',
    date: '2026-03-05',
    amount: -20000,
    payee: 'Vercel Inc.',
    payeeIban: null,
    ...overrides,
});

test('normalizeName drops case, accents, punctuation and legal forms', () => {
    assert.equal(normalizeName('Kupac d.o.o.'), 'kupac');
    assert.equal(normalizeName('ĐURĐA j.d.o.o.'), 'durda');
    assert.equal(normalizeName('Vercel, Inc.'), 'vercel');
    assert.ok(similarNames('VERCEL INC', 'Vercel'));
    assert.ok(similarNames('Amazon EU Marketplace', 'amazon'));
    assert.ok(!similarNames('Amazon', 'Amazonas'));
    assert.ok(!similarNames('Bob', 'Bob Smith'), 'short names need a match');
});

test('findDuplicates matches amount and direction through the account', () => {
    const existing = [
        // Money out of the bank: credited to it.
        tx({ id: 'out', creditAccountId: 'bank', debitAccountId: 'exp' }),
        // Same amount, but money in: not the same payment.
        tx({ id: 'in', creditAccountId: 'inc', debitAccountId: 'bank' }),
        // Too far away.
        tx({
            id: 'late',
            date: '2026-03-20',
            creditAccountId: 'bank',
            debitAccountId: 'exp',
        }),
        // A split parent is never the duplicate.
        tx({ id: 'parent', splitType: 'parent', creditAccountId: 'bank' }),
    ];
    const result = findDuplicates([row()], existing, { accountId: 'bank' });
    assert.deepEqual(
        result.get('r1').map((match) => match.transaction.id),
        ['out'],
    );
});

test('findDuplicates keeps the sign for single-entry transactions', () => {
    const existing = [
        tx({ id: 'expense', accountId: 'bank', amount: -20000 }),
        tx({ id: 'income', accountId: 'bank', amount: 20000 }),
    ];
    const result = findDuplicates([row()], existing, { accountId: 'bank' });
    assert.deepEqual(
        result.get('r1').map((match) => match.transaction.id),
        ['expense'],
    );
});

test('findDuplicates hands each existing transaction to one row only', () => {
    const existing = [
        tx({ id: 'coffee', amount: 3000, creditAccountId: 'bank' }),
    ];
    const rows = [
        row({ key: 'a', amount: -3000, payee: 'Cafe' }),
        row({ key: 'b', amount: -3000, payee: 'Cafe' }),
    ];
    const result = findDuplicates(rows, existing, { accountId: 'bank' });
    assert.equal(result.size, 1, 'the second coffee is new');
});

test('findDuplicates prefers the closer date and the same payee', () => {
    const existing = [
        tx({ id: 'far', date: '2026-03-07', creditAccountId: 'bank' }),
        tx({
            id: 'near',
            date: '2026-03-06',
            payee: 'VERCEL',
            creditAccountId: 'bank',
        }),
    ];
    const [best] = findDuplicates([row()], existing, {
        accountId: 'bank',
    }).get('r1');
    assert.equal(best.transaction.id, 'near');
    assert.equal(best.daysApart, 1);
});

test('matchCustomer uses the IBAN first, then the name', () => {
    const customers = [
        {
            id: 'c1',
            name: 'Kupac d.o.o.',
            friendlyName: 'Kupac',
            ibans: ['HR29 2340 0091 1100 0000 1'],
        },
        { id: 'c2', name: 'Amazon', friendlyName: null, ibans: [] },
        {
            id: 'c3',
            name: 'Amazon Web Services',
            friendlyName: null,
            ibans: [],
        },
    ];
    assert.deepEqual(
        matchCustomer(
            { payee: 'Someone else', payeeIban: 'HR2923400091110000001' },
            customers,
        ),
        { id: 'c1', name: 'Kupac', matchedBy: 'iban' },
    );
    assert.deepEqual(
        matchCustomer({ payee: 'KUPAC DOO', payeeIban: null }, customers),
        { id: 'c1', name: 'Kupac', matchedBy: 'name' },
    );
    assert.equal(
        matchCustomer(
            { payee: 'Amazon Web Services EMEA', payeeIban: null },
            customers,
        ).id,
        'c3',
        'the longest matching name wins',
    );
    assert.equal(
        matchCustomer({ payee: 'Unknown shop', payeeIban: null }, customers),
        null,
    );
});

test('inClosedPeriod checks whole days', () => {
    const closed = [
        {
            startDate: '2025-01-01T00:00:00.000Z',
            endDate: '2025-12-31T00:00:00.000Z',
        },
    ];
    assert.ok(inClosedPeriod('2025-12-31', closed));
    assert.ok(!inClosedPeriod('2026-01-01', closed));
});

const invoice = {
    invoiceNumber: '12-1-1',
    issueDate: new Date('2026-03-05'),
    supplierName: 'Supplier d.o.o.',
    supplierVatId: 'HR11111111111',
    customerName: 'My Firm d.o.o.',
    customerVatId: 'HR22222222222',
    currency: 'EUR',
    totalAmount: 125,
    taxAmount: 25,
    netAmount: 100,
    lineItems: [],
    paymentReference: 'HR00 12-1',
    payeeIban: 'HR1210010051863000160',
};

test('invoiceDirection: the own firm issuing it makes it a sale', () => {
    const ownFirm = { name: 'My Firm d.o.o.', vatNumber: 'HR 22222222222' };
    assert.equal(normalizeVatId('hr 22222222222'), '22222222222');
    assert.equal(invoiceDirection(invoice, ownFirm), 'purchase');
    assert.equal(
        invoiceDirection(
            { ...invoice, supplierVatId: '22222222222', customerVatId: null },
            ownFirm,
        ),
        'sale',
    );
    assert.equal(invoiceDirection(invoice, null), 'purchase');
});

test('invoiceToImportRow: purchases are money out to the supplier', () => {
    const imported = invoiceToImportRow(invoice, {
        entryIndex: 2,
        attachmentCount: 1,
        ownFirm: null,
    });
    assert.equal(imported.key, 'invoice-2');
    assert.equal(imported.date, '2026-03-05');
    assert.equal(imported.amount, -125000);
    assert.equal(imported.payee, 'Supplier d.o.o.');
    assert.equal(imported.payeeIban, 'HR1210010051863000160');
    assert.equal(imported.notes, 'Invoice 12-1-1 · Ref: HR00 12-1');
    assert.deepEqual(imported.errors, []);

    const broken = invoiceToImportRow(
        { ...invoice, issueDate: new Date(Number.NaN), totalAmount: 0 },
        { entryIndex: 0, attachmentCount: 0, ownFirm: null },
    );
    assert.deepEqual(broken.errors, [
        'The invoice has no issue date.',
        'The invoice total is 0.',
    ]);
});

const importRow = {
    key: 'r',
    date: '2026-03-05',
    amount: -20000,
    payee: 'Vercel',
    payeeIban: null,
    notes: 'Hosting',
    externalRef: null,
    errors: [],
    source: {},
};

test('toCreatePayload puts money out on the account’s credit side', () => {
    const payload = toCreatePayload(importRow, null, {
        doubleEntryMode: true,
        autoDraftToPending: true,
        accountId: 'bank',
        counterAccountId: 'exp',
    });
    assert.deepEqual(payload, {
        date: '2026-03-05',
        amount: 20000,
        payee: 'Vercel',
        payeeCustomerId: null,
        notes: 'Hosting',
        accountId: null,
        creditAccountId: 'bank',
        debitAccountId: 'exp',
        status: 'pending',
    });

    const incoming = toCreatePayload({ ...importRow, amount: 5000 }, 'c1', {
        doubleEntryMode: true,
        autoDraftToPending: true,
        accountId: 'bank',
    });
    assert.equal(incoming.debitAccountId, 'bank');
    assert.equal(incoming.creditAccountId, null);
    assert.equal(incoming.payee, null, 'a customer replaces the payee text');
    assert.equal(incoming.status, 'draft', 'one account is not enough');
});

test('toCreatePayload keeps the sign in single-entry mode', () => {
    const payload = toCreatePayload(importRow, null, {
        doubleEntryMode: false,
        autoDraftToPending: false,
        accountId: 'bank',
    });
    assert.equal(payload.amount, -20000);
    assert.equal(payload.accountId, 'bank');
    assert.equal(payload.status, 'draft', 'the setting is off');
});

test('toUpdatePayload fills gaps and never overwrites', () => {
    const context = {
        doubleEntryMode: true,
        autoDraftToPending: true,
        accountId: 'bank',
        counterAccountId: 'exp',
    };
    const draft = tx({ status: 'draft', notes: 'Invoice 1' });
    assert.deepEqual(toUpdatePayload(draft, importRow, 'c1', context), {
        notes: 'Invoice 1 · Hosting',
        payeeCustomerId: 'c1',
        debitAccountId: 'exp',
        creditAccountId: 'bank',
    });

    const halfDone = tx({
        status: 'pending',
        payee: 'Vercel',
        notes: 'Hosting',
        debitAccountId: 'exp',
    });
    assert.deepEqual(toUpdatePayload(halfDone, importRow, null, context), {
        creditAccountId: 'bank',
    });

    const reconciled = tx({
        status: 'reconciled',
        payee: 'Old payee',
        creditAccountId: 'other',
    });
    assert.deepEqual(
        toUpdatePayload(reconciled, importRow, 'c1', context),
        { notes: 'Hosting' },
        'closed rows only get notes',
    );
    assert.equal(
        toUpdatePayload(
            tx({ status: 'completed', notes: 'Hosting' }),
            importRow,
            null,
            context,
        ),
        null,
    );
});
