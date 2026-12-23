import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
    arrangeTransactions,
    takePage,
    withSplitDetails,
} from '../lib/transaction-list.ts';

const row = (id, day, values = {}) => ({
    id,
    date: `2026-01-${day}T00:00:00.000Z`,
    amount: 1000,
    status: 'pending',
    payee: null,
    payeeCustomerName: null,
    splitType: null,
    splitGroupId: null,
    ...values,
});
const parent = (id, day, group, values) =>
    row(id, day, { splitType: 'parent', splitGroupId: group, ...values });
const part = (id, day, group, values) =>
    row(id, day, { splitType: 'child', splitGroupId: group, ...values });
const ids = (blocks) => blocks.flat().map(({ id }) => id);

/** Two plain rows around a split whose parts differ in everything. */
const ledger = [
    row('new', '20', { payee: 'Konzum', amount: 5000 }),
    parent('s', '15', 'g', { payee: 'Card bill', amount: 9000 }),
    part('s1', '15', 'g', {
        amount: 7000,
        status: 'completed',
        payeeCustomerName: 'INA d.d.',
        tags: [{ id: 'fuel', name: 'Fuel' }],
        creditAccountId: 'bank',
        creditAccount: 'Bank',
        documentCount: 2,
        requiredDocumentTypes: 2,
        attachedRequiredTypes: 1,
        hasAllRequiredDocuments: false,
    }),
    part('s2', '15', 'g', {
        amount: 2000,
        status: 'draft',
        payee: 'Bolt',
        tags: [{ id: 'fuel', name: 'Fuel' }],
        creditAccountId: 'bank',
        creditAccount: 'Bank',
        attachedRequiredTypes: 2,
    }),
    row('old', '10', { payeeCustomerName: 'Acme', status: 'reconciled' }),
];

test('a split is listed parent first, and its parent sums up the parts', () => {
    const rows = withSplitDetails([...ledger].reverse());
    assert.deepEqual(
        rows.map(({ id }) => id),
        ['new', 's', 's1', 's2', 'old'],
    );
    assert.deepEqual(rows[1].splitMeta, { role: 'parent', childCount: 2 });
    assert.deepEqual(rows[1].splitSummary, {
        status: 'draft',
        tags: [{ id: 'fuel', name: 'Fuel' }],
        documentCount: 2,
        hasAllRequiredDocuments: false,
        requiredDocumentTypes: 2,
        attachedRequiredTypes: 1,
        minRequiredDocuments: 0,
        totalAmount: 9000,
        creditAccounts: [{ id: 'bank', name: 'Bank', code: undefined }],
        debitAccounts: [],
        singleAccounts: [],
        customers: ['INA d.d.', 'Bolt'],
    });
    assert.deepEqual(rows[3].splitMeta, {
        role: 'child',
        childIndex: 1,
        childCount: 2,
        isLastChild: true,
    });
    assert.equal(rows[0].splitMeta, undefined);
});

test('parts without their parent stay together at their own date', () => {
    const blocks = arrangeTransactions(ledger.filter(({ id }) => id !== 's'));
    assert.deepEqual(
        blocks.map((block) => block.map(({ id }) => id)),
        [['new'], ['s1', 's2'], ['old']],
    );
});

test('search finds the name a row shows', () => {
    const search = (text) => ids(arrangeTransactions(ledger, { search: text }));
    // A payee counts even with no customer linked.
    assert.deepEqual(search(' konz '), ['new']);
    assert.deepEqual(search('ACME'), ['old']);
    // A split's parent shows its parts' customers, not its own payee.
    assert.deepEqual(search('ina'), ['s', 's1']);
    assert.deepEqual(search('card bill'), []);
    assert.deepEqual(search('  '), ['new', 's', 's1', 's2', 'old']);
    assert.deepEqual(search('100%'), []);
});

test('the status filter goes by the status shown, from the whole split', () => {
    const status = (value) =>
        arrangeTransactions(ledger, { status: value }).flat();
    assert.deepEqual(ids([status('draft')]), ['s', 's2']);
    assert.deepEqual(ids([status('completed')]), ['s1']);
    // Hiding a part doesn't change what the parent says.
    assert.equal(status('draft')[0].splitSummary.totalAmount, 9000);
    assert.equal(status('draft')[0].splitMeta.childCount, 2);
});

test('sorting moves a split as one and keeps ties newest first', () => {
    const sorted = (by, desc = false) =>
        ids(arrangeTransactions(ledger, {}, { by, desc }));
    assert.deepEqual(sorted('amount'), ['old', 'new', 's', 's1', 's2']);
    assert.deepEqual(sorted('amount', true), ['s', 's1', 's2', 'new', 'old']);
    assert.deepEqual(sorted('date'), ['old', 's', 's1', 's2', 'new']);
    assert.deepEqual(sorted('status'), ['s', 's1', 's2', 'new', 'old']);
    assert.deepEqual(sorted('payeeCustomerName'), [
        'old',
        's',
        's1',
        's2',
        'new',
    ]);
    assert.deepEqual(sorted('tags', true), ['s', 's1', 's2', 'new', 'old']);

    const same = [row('a', '01'), row('c', '03'), row('b', '03')];
    for (const desc of [true, false]) {
        assert.deepEqual(
            ids(arrangeTransactions(same, {}, { by: 'amount', desc })),
            ['b', 'c', 'a'],
        );
    }
});

test('a page ends early rather than cut a split', () => {
    const blocks = [['a'], ['b'], ['p', 'p1', 'p2'], ['c'], ['d']];
    const page = (number, size = 4) => takePage(blocks, number, size);
    assert.deepEqual(page(1), { rows: ['a', 'b'], page: 1, hasNextPage: true });
    assert.deepEqual(page(2), {
        rows: ['p', 'p1', 'p2', 'c'],
        page: 2,
        hasNextPage: true,
    });
    assert.deepEqual(page(3), { rows: ['d'], page: 3, hasNextPage: false });
    // Past the end is the last page; an exact fit leaves no empty page.
    assert.deepEqual(page(9), page(3));
    assert.equal(page(1, 7).hasNextPage, false);
    // A split longer than a page gets one to itself.
    assert.deepEqual(page(3, 2), {
        rows: ['c', 'd'],
        page: 3,
        hasNextPage: false,
    });
    assert.deepEqual(page(2, 2).rows, ['p', 'p1', 'p2']);
    assert.deepEqual(takePage([], 3, 10), {
        rows: [],
        page: 1,
        hasNextPage: false,
    });
});
