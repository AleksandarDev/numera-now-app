import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
    BULK_SKIP_REASONS,
    describeBulkSkip,
    planBulkEdit,
    suggestBulkStatus,
    summarizeBulkEdit,
} from '../lib/bulk-transaction-edit.ts';

const row = (overrides = {}) => ({
    id: 't',
    status: 'pending',
    payee: 'Konzum',
    payeeCustomerId: null,
    accountId: null,
    creditAccountId: 'bank',
    debitAccountId: 'costs',
    splitType: null,
    tagIds: [],
    isInClosedPeriod: false,
    ...overrides,
});
const single = { doubleEntryMode: false, autoDraftToPending: false };
const double = { ...single, doubleEntryMode: true };

/** What happens to one row: its new values, or why it's skipped. */
const outcome = (overrides, change, context = single) => {
    const { updates, skipped } = planBulkEdit(
        [row(overrides)],
        change,
        context,
    );
    assert.equal(updates.length + skipped.length, 1);
    return updates[0]?.values ?? skipped[0].reason;
};

test('status moves one step forward only', () => {
    const to = (status) => ({ type: 'status', status });
    assert.deepEqual(outcome({ status: 'draft' }, to('pending')), {
        status: 'pending',
    });
    assert.deepEqual(outcome({}, to('completed')), { status: 'completed' });
    assert.equal(outcome({ status: 'draft' }, to('completed')), 'not-next');
    assert.equal(outcome({ status: 'completed' }, to('pending')), 'not-next');
    assert.equal(outcome({}, to('reconciled')), 'not-next');
    assert.equal(outcome({}, to('pending')), 'unchanged');
});

test('status needs a payee, and both accounts in double-entry mode', () => {
    const change = { type: 'status', status: 'completed' };
    assert.equal(outcome({ payee: null }, change), 'no-customer');
    assert.deepEqual(outcome({ payee: null, payeeCustomerId: 'c' }, change), {
        status: 'completed',
    });
    assert.deepEqual(outcome({ debitAccountId: null }, change), {
        status: 'completed',
    });
    assert.equal(
        outcome({ debitAccountId: null }, change, double),
        'no-accounts',
    );
    assert.equal(
        outcome({ accountId: 'bank' }, change, double),
        'single-account',
    );
});

test('reconciled needs the documents check', () => {
    const change = { type: 'status', status: 'reconciled' };
    assert.equal(outcome({ status: 'completed' }, change), 'documents');
    assert.deepEqual(
        outcome({ status: 'completed' }, change, {
            ...single,
            reconcilableIds: new Set(['t']),
        }),
        { status: 'reconciled' },
    );
});

test('tags are added and removed, and the others stay', () => {
    const tags = (add, remove = []) => ({ type: 'tags', add, remove });
    assert.deepEqual(outcome({ tagIds: ['a', 'b'] }, tags(['c'], ['a'])), {
        tagIds: ['b', 'c'],
    });
    assert.equal(outcome({ tagIds: ['a'] }, tags(['a'], ['z'])), 'unchanged');
    // Tags stay editable once the amounts are locked.
    assert.deepEqual(outcome({ status: 'reconciled' }, tags(['a'])), {
        tagIds: ['a'],
    });
    // Tagging a finished draft doesn't move it on.
    assert.deepEqual(
        outcome({ status: 'draft' }, tags(['a']), {
            ...single,
            autoDraftToPending: true,
        }),
        { tagIds: ['a'] },
    );
});

test('accounts change one side and keep the other', () => {
    const change = { type: 'accounts', debitAccountId: 'travel' };
    assert.deepEqual(outcome({}, change), { debitAccountId: 'travel' });
    assert.equal(outcome({ debitAccountId: 'travel' }, change), 'unchanged');
    assert.equal(outcome({ status: 'completed' }, change), 'locked');
    assert.equal(outcome({ status: 'reconciled' }, change), 'locked');
    assert.equal(outcome({ splitType: 'parent' }, change), 'split');
    assert.deepEqual(outcome({ splitType: 'child' }, change), {
        debitAccountId: 'travel',
    });
    assert.equal(outcome({ accountId: 'bank' }, change), 'single-account');
    assert.equal(
        outcome({ creditAccountId: 'travel' }, change),
        'same-account',
    );
    assert.equal(
        outcome({ creditAccountId: null }, change, double),
        'no-accounts',
    );
    assert.deepEqual(
        outcome({ creditAccountId: null, status: 'draft' }, change, double),
        { debitAccountId: 'travel' },
    );
});

test('completing a draft’s accounts follows the auto-pending setting', () => {
    const change = { type: 'accounts', debitAccountId: 'travel' };
    const auto = { ...double, autoDraftToPending: true };
    const draft = { status: 'draft', debitAccountId: null };
    assert.deepEqual(outcome(draft, change, auto), {
        debitAccountId: 'travel',
        status: 'pending',
    });
    for (const missing of [{ creditAccountId: null }, { payee: null }]) {
        assert.deepEqual(outcome({ ...draft, ...missing }, change, auto), {
            debitAccountId: 'travel',
        });
    }
});

test('nothing changes in a closed period', () => {
    for (const change of [
        { type: 'status', status: 'completed' },
        { type: 'tags', add: ['a'], remove: [] },
        { type: 'accounts', debitAccountId: 'travel' },
    ]) {
        assert.equal(
            outcome({ isInClosedPeriod: true }, change),
            'closed-period',
        );
    }
});

test('the summary counts by reason, and every reason reads as text', () => {
    const change = { type: 'accounts', debitAccountId: 'travel' };
    const plan = planBulkEdit(
        [
            row({ id: '1' }),
            row({ id: '2', status: 'draft' }),
            row({ id: '3', status: 'completed' }),
            row({ id: '4', isInClosedPeriod: true }),
            row({ id: '5', status: 'reconciled' }),
        ],
        change,
        { ...single, autoDraftToPending: true },
    );
    assert.deepEqual(summarizeBulkEdit(plan, change), {
        updated: 2,
        promoted: 1,
        skipped: [
            { reason: 'closed-period', count: 1 },
            { reason: 'locked', count: 2 },
        ],
    });
    for (const reason of BULK_SKIP_REASONS) {
        assert.ok(describeBulkSkip(reason, change));
    }
    const completed = { type: 'status', status: 'completed' };
    assert.equal(describeBulkSkip('unchanged', completed), 'Already Completed');
    assert.equal(
        describeBulkSkip('not-next', completed),
        'Not Pending, so can’t move to Completed',
    );
});

test('the dialog opens on the next status of most of the selection', () => {
    assert.equal(
        suggestBulkStatus(['draft', 'pending', 'pending']),
        'completed',
    );
    assert.equal(suggestBulkStatus(['draft', 'completed']), 'pending');
    assert.equal(suggestBulkStatus(['completed', 'reconciled']), 'reconciled');
    assert.equal(suggestBulkStatus(['reconciled']), 'pending');
    assert.equal(suggestBulkStatus([null, undefined]), 'completed');
});
