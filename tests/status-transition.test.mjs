import assert from 'node:assert/strict';
import test from 'node:test';
import {
    describeDocumentAction,
    describeDocumentProgress,
    getDocumentRequirement,
} from '../lib/document-requirements.ts';
import {
    describeBlockedStatusChange,
    getReconcileBlockers,
    getStatusBlockers,
    getStatusChangeError,
} from '../lib/status-transition.ts';

test('with no minimum, every required document type is needed', () => {
    const requirement = getDocumentRequirement({
        requiredTypes: 2,
        minRequired: 0,
        attachedTypes: 1,
    });
    assert.deepEqual(requirement, {
        applies: true,
        needed: 2,
        attached: 1,
        total: 2,
        missing: 1,
        met: false,
    });
    assert.equal(
        describeDocumentProgress(requirement),
        '1 of 2 required document types attached',
    );
    assert.equal(
        describeDocumentAction(requirement),
        'Attach 1 more required document type',
    );
});

test('a minimum asks for that many types, capped at the required ones', () => {
    const some = getDocumentRequirement({
        requiredTypes: 3,
        minRequired: 2,
        attachedTypes: 2,
    });
    assert.equal(some.needed, 2);
    assert.equal(some.met, true);
    assert.equal(describeDocumentAction(some), null);
    assert.equal(
        describeDocumentProgress(some),
        '2 of 2 required document types attached (any 2 of 3)',
    );

    const capped = getDocumentRequirement({
        requiredTypes: 1,
        minRequired: 5,
        attachedTypes: 0,
    });
    assert.equal(capped.needed, 1);
    assert.equal(capped.missing, 1);
});

test('nothing is required when settings name no document types', () => {
    const requirement = getDocumentRequirement({
        requiredTypes: 0,
        attachedTypes: 0,
    });
    assert.equal(requirement.applies, false);
    assert.equal(requirement.met, true);
    assert.equal(describeDocumentProgress(requirement), '');
});

test('a status moves one step forward at a time', () => {
    assert.equal(getStatusChangeError('draft', 'pending'), null);
    assert.equal(getStatusChangeError('completed', 'reconciled'), null);
    assert.equal(getStatusChangeError('pending', 'pending'), null);
    assert.match(
        getStatusChangeError('draft', 'completed') ?? '',
        /one status at a time/,
    );
    assert.match(getStatusChangeError('reconciled', 'pending') ?? '', /back/);
    assert.notEqual(getStatusChangeError('unknown', 'pending'), null);
});

test('leaving Draft needs a customer, and both accounts in double-entry mode', () => {
    const blockers = getStatusBlockers({
        status: 'draft',
        transaction: { payee: null, creditAccountId: 'a1' },
        doubleEntryMode: true,
    });
    assert.deepEqual(
        blockers.map(({ id, met }) => [id, met]),
        [
            ['customer', false],
            ['accounts', false],
        ],
    );
    assert.equal(
        describeBlockedStatusChange('pending', blockers),
        'Before Pending: Select a customer; Set the credit and debit accounts.',
    );
});

test('reconciling uses the server check over what the client knows', () => {
    const transaction = { payeeCustomerId: 'c1' };
    const documents = { requiredTypes: 2, attachedTypes: 2 };
    const local = getStatusBlockers({
        status: 'completed',
        transaction,
        documents,
    });
    assert.deepEqual(
        local.map(({ id, met }) => [id, met]),
        [
            ['customer', true],
            ['documents', true],
        ],
    );

    const server = getStatusBlockers({
        status: 'completed',
        transaction,
        documents,
        reconciliation: {
            isReconciled: false,
            requiredDocuments: {
                attachedTypes: 1,
                neededTypes: 2,
                requiredTypes: 2,
                met: false,
            },
            conditions: [{ name: 'hasReceipt', met: true }],
        },
    });
    assert.deepEqual(
        server.map(({ id, met }) => [id, met]),
        [
            ['customer', true],
            ['documents', false],
            ['hasReceipt', true],
        ],
    );
});

test('reconcile blockers label known conditions and keep unknown ones', () => {
    const blockers = getReconcileBlockers({
        isReconciled: false,
        conditions: [
            { name: 'hasReceipt', met: false },
            { name: 'somethingNew', met: false },
        ],
    });
    assert.deepEqual(
        blockers.map(({ label, action }) => [label, action]),
        [
            ['A document is attached', 'Attach a document'],
            ['somethingNew', 'somethingNew'],
        ],
    );
});

test('a reconciled transaction has nothing left to block', () => {
    assert.deepEqual(
        getStatusBlockers({ status: 'reconciled', transaction: {} }),
        [],
    );
});
