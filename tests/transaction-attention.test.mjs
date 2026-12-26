import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
    countAttention,
    getAttentionByRow,
    getDisplayStatuses,
    isAttentionFilter,
    matchesAttentionFilter,
} from '../lib/transaction-attention.ts';
import { validateTransaction } from '../lib/transaction-validation.ts';

/** A row with nothing to say about it: a linked customer, documents met. */
const row = (id, overrides = {}) => ({
    id,
    status: 'pending',
    payee: 'Acme',
    payeeCustomerName: 'Acme d.o.o.',
    account: 'Bank',
    accountIsOpen: true,
    requiredDocumentTypes: 0,
    minRequiredDocuments: 0,
    attachedRequiredTypes: 0,
    hasAllRequiredDocuments: true,
    splitType: null,
    splitGroupId: null,
    ...overrides,
});

test('validateTransaction tells the two customer warnings apart', () => {
    const unlinked = validateTransaction(row('a', { payeeCustomerName: null }));
    assert.equal(unlinked[0].code, 'customer-unlinked');

    const missing = validateTransaction(
        row('b', { payee: null, payeeCustomerName: null }),
    );
    assert.equal(missing[0].code, 'customer-missing');

    assert.deepEqual(validateTransaction(row('c')), []);
});

test('getAttentionByRow names every reason a row needs attention', () => {
    const reasons = getAttentionByRow([
        row('fine'),
        row('unlinked', { payeeCustomerName: null }),
        row('docs', {
            requiredDocumentTypes: 2,
            attachedRequiredTypes: 1,
            hasAllRequiredDocuments: false,
        }),
        row('draft', { status: 'draft', payeeCustomerName: null }),
        row('closed', { accountIsOpen: false }),
    ]);

    assert.deepEqual(reasons.get('fine'), []);
    assert.deepEqual(reasons.get('unlinked'), ['customer']);
    assert.deepEqual(reasons.get('docs'), ['documents']);
    assert.deepEqual(reasons.get('draft'), ['customer', 'draft']);
    assert.deepEqual(reasons.get('closed'), ['other']);
});

/** A row's credit and debit accounts, by account class. */
const entry = (creditClass, debitClass) => ({
    account: null,
    accountIsOpen: null,
    creditAccount: `Credited ${creditClass}`,
    creditAccountId: 'credited',
    creditAccountIsOpen: true,
    creditAccountClass: creditClass,
    debitAccount: `Debited ${debitClass}`,
    debitAccountId: 'debited',
    debitAccountIsOpen: true,
    debitAccountClass: debitClass,
});

test('routine movements need no attention and show no warning', () => {
    const routine = {
        'bank payment': ['asset', 'expense'],
        sale: ['income', 'asset'],
        transfer: ['asset', 'asset'],
        'debt payment': ['asset', 'liability'],
        'owner withdrawal': ['asset', 'equity'],
        'debt taken over by the owner': ['equity', 'liability'],
    };
    for (const [name, [creditClass, debitClass]] of Object.entries(routine)) {
        const movement = row(name, {
            ...entry(creditClass, debitClass),
            requiredDocumentTypes: 1,
            minRequiredDocuments: 1,
            attachedRequiredTypes: 1,
        });
        // The row's tint and its warning icons come from these issues.
        assert.deepEqual(validateTransaction(movement), [], name);
        assert.deepEqual(getAttentionByRow([movement]).get(name), [], name);
    }
});

test('income debited or an expense credited still needs attention', () => {
    const unusual = [
        ['income debited', entry('asset', 'income'), 'income', 'debit'],
        ['expense credited', entry('expense', 'asset'), 'expense', 'credit'],
    ];
    for (const [name, accounts, accountClass, operation] of unusual) {
        const movement = row(name, accounts);
        // Only the unusual side is flagged, not the bank's.
        const issues = validateTransaction(movement);
        assert.equal(issues.length, 1, name);
        assert.equal(issues[0].type, 'double-entry');
        assert.equal(issues[0].severity, 'error');
        assert.equal(issues[0].doubleEntryIssue.type, 'debit-credit-mismatch');
        assert.equal(issues[0].doubleEntryIssue.accountClass, accountClass);
        assert.equal(issues[0].doubleEntryIssue.operation, operation);
        assert.deepEqual(getAttentionByRow([movement]).get(name), ['other']);

        // A draft gets a warning instead of an error.
        const [draftIssue] = validateTransaction({
            ...movement,
            status: 'draft',
        });
        assert.equal(draftIssue.severity, 'warning');
    }
});

test("the server's document flag decides missing documents", () => {
    const reasons = getAttentionByRow([
        // The flag says documents are missing although no counts came along.
        row('flagged', { hasAllRequiredDocuments: false }),
        // Drafts are exempt, flag or not.
        row('draft', { status: 'draft', hasAllRequiredDocuments: false }),
        // Without the flag the counts decide.
        row('counts', {
            hasAllRequiredDocuments: undefined,
            requiredDocumentTypes: 1,
            attachedRequiredTypes: 0,
        }),
    ]);

    assert.deepEqual(reasons.get('flagged'), ['documents']);
    assert.deepEqual(reasons.get('draft'), ['draft']);
    assert.deepEqual(reasons.get('counts'), ['documents']);
});

test('a year-closing entry needs attention only while it is a draft', () => {
    // As the app writes it: a payee with no customer, no document, and an
    // income account debited.
    const closing = {
        payee: 'Year closing - Sales',
        payeeCustomerName: null,
        hasAllRequiredDocuments: false,
        requiredDocumentTypes: 1,
        debitAccount: 'Sales',
        debitAccountId: 'sales',
        debitAccountClass: 'income',
    };
    const reasons = getAttentionByRow([
        row('same-by-hand', closing),
        row('closing', { ...closing, closingPeriodId: 'p2025' }),
        row('draft', {
            ...closing,
            closingPeriodId: 'p2025',
            status: 'draft',
        }),
    ]);

    assert.deepEqual(reasons.get('same-by-hand'), [
        'customer',
        'documents',
        'other',
    ]);
    assert.deepEqual(reasons.get('closing'), []);
    assert.deepEqual(reasons.get('draft'), ['draft']);
});

test('a split parent shows the lowest status of its children', () => {
    const rows = [
        row('parent', {
            status: 'completed',
            splitType: 'parent',
            splitGroupId: 'g1',
        }),
        row('child-1', {
            status: 'completed',
            splitType: 'child',
            splitGroupId: 'g1',
        }),
        row('child-2', {
            status: 'draft',
            splitType: 'child',
            splitGroupId: 'g1',
        }),
        row('lonely-parent', {
            status: 'reconciled',
            splitType: 'parent',
            splitGroupId: 'g2',
        }),
        row('no-status', { status: null }),
    ];
    const statuses = getDisplayStatuses(rows);

    assert.equal(statuses.get('parent'), 'draft');
    assert.equal(statuses.get('child-1'), 'completed');
    assert.equal(statuses.get('child-2'), 'draft');
    assert.equal(statuses.get('lonely-parent'), 'reconciled');
    assert.equal(statuses.get('no-status'), 'pending');

    // The parent and the draft child both count as drafts.
    assert.equal(countAttention(rows).drafts, 2);
});

test('countAttention counts each reason and each row once in the total', () => {
    const counts = countAttention([
        row('fine'),
        row('unlinked-1', { payeeCustomerName: null }),
        row('unlinked-2', { payeeCustomerName: null }),
        row('unlinked-and-docs', {
            payeeCustomerName: null,
            hasAllRequiredDocuments: false,
        }),
        row('draft', { status: 'draft' }),
        row('no-payee', { payee: null, payeeCustomerName: null }),
    ]);

    assert.deepEqual(counts, {
        unlinkedPayees: 3,
        missingDocuments: 1,
        drafts: 1,
        other: 1,
        total: 5,
    });
});

test('counts match the list filters they link to', () => {
    const rows = [
        row('a', { payeeCustomerName: null }),
        row('b', { hasAllRequiredDocuments: false }),
        row('c', { status: 'draft' }),
        row('d', { creditAccount: 'Old', creditAccountIsOpen: false }),
        row('e'),
        row('bank-payment', entry('asset', 'expense')),
        row('refund', entry('expense', 'asset')),
    ];
    const counts = countAttention(rows);
    const reasons = [...getAttentionByRow(rows).values()];
    const matching = (filter) =>
        reasons.filter((list) => matchesAttentionFilter(list, filter)).length;

    assert.equal(matching('customer'), counts.unlinkedPayees);
    assert.equal(matching('documents'), counts.missingDocuments);
    assert.equal(matching('other'), counts.other);
    assert.equal(matching('1'), counts.total);
});

test('isAttentionFilter accepts only the known filters', () => {
    assert.equal(isAttentionFilter('1'), true);
    assert.equal(isAttentionFilter('documents'), true);
    assert.equal(isAttentionFilter('draft'), false);
    assert.equal(isAttentionFilter(null), false);
});
