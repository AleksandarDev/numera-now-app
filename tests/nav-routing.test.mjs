import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
    isActiveRoute,
    preservedQuery,
} from '../components/shell/nav-routing.ts';

test('overview only matches the root', () => {
    assert.equal(isActiveRoute('/', '/'), true);
    assert.equal(isActiveRoute('/transactions', '/'), false);
});

test('sections match their nested routes', () => {
    assert.equal(isActiveRoute('/reports', '/reports'), true);
    assert.equal(isActiveRoute('/reports/balance-sheet', '/reports'), true);
    assert.equal(isActiveRoute('/accounts/abc123', '/accounts'), true);
    assert.equal(isActiveRoute('/accountsx', '/accounts'), false);
    assert.equal(isActiveRoute('/transactions', '/accounts'), false);
});

test('only the period survives navigation', () => {
    const params = new URLSearchParams(
        'from=2025-01-01&to=2025-12-31&transactionId=t1&accountId=a1&section=audit',
    );
    assert.deepEqual(preservedQuery(params), {
        from: '2025-01-01',
        to: '2025-12-31',
    });
    assert.deepEqual(preservedQuery(new URLSearchParams('accountId=a1')), {});
});
