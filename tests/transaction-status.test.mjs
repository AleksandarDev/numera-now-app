import assert from 'node:assert/strict';
import test from 'node:test';
import {
    isTransactionStatus,
    lowestTransactionStatus,
    nextTransactionStatus,
    TRANSACTION_STATUS_INFO,
    TRANSACTION_STATUSES,
    toTransactionStatus,
    transactionStatusRank,
} from '../lib/transaction-status.ts';

test('every status has a label, description and tone', () => {
    for (const status of TRANSACTION_STATUSES) {
        const info = TRANSACTION_STATUS_INFO[status];
        assert.ok(info.label.length > 0, status);
        assert.ok(info.description.length > 0, status);
        assert.ok(
            ['neutral', 'warning', 'info', 'positive'].includes(info.tone),
            status,
        );
    }
});

test('unknown and empty values fall back', () => {
    assert.equal(toTransactionStatus('completed'), 'completed');
    assert.equal(toTransactionStatus(null), 'pending');
    assert.equal(toTransactionStatus(undefined), 'pending');
    assert.equal(toTransactionStatus('archived'), 'pending');
    assert.equal(toTransactionStatus('', 'draft'), 'draft');
    assert.equal(isTransactionStatus('reconciled'), true);
    assert.equal(isTransactionStatus('Reconciled'), false);
    assert.equal(isTransactionStatus(3), false);
});

test('the lifecycle advances in order and stops at reconciled', () => {
    assert.deepEqual(
        TRANSACTION_STATUSES.map(transactionStatusRank),
        [0, 1, 2, 3],
    );
    assert.equal(nextTransactionStatus('draft'), 'pending');
    assert.equal(nextTransactionStatus('pending'), 'completed');
    assert.equal(nextTransactionStatus('completed'), 'reconciled');
    assert.equal(nextTransactionStatus('reconciled'), null);
});

test('the lowest status wins across parts', () => {
    assert.equal(
        lowestTransactionStatus(['reconciled', 'pending', 'completed']),
        'pending',
    );
    assert.equal(lowestTransactionStatus([]), 'reconciled');
    assert.equal(lowestTransactionStatus([], 'draft'), 'draft');
});
