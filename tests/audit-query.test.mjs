import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
    DEFAULT_AUDIT_EVENT_LIMIT,
    decodeAuditCursor,
    encodeAuditCursor,
    MAX_AUDIT_EVENT_LIMIT,
    normalizeAuditEventDate,
    normalizeAuditEventLimit,
    normalizeAuditEventSource,
    normalizeResourceType,
    resourceTypeFilterValues,
} from '../lib/audit-query.ts';

test('normalizeAuditEventLimit defaults invalid limits', () => {
    assert.equal(normalizeAuditEventLimit(), DEFAULT_AUDIT_EVENT_LIMIT);
    assert.equal(normalizeAuditEventLimit(0), DEFAULT_AUDIT_EVENT_LIMIT);
    assert.equal(
        normalizeAuditEventLimit(Number.NaN),
        DEFAULT_AUDIT_EVENT_LIMIT,
    );
});

test('normalizeAuditEventLimit clamps and floors valid limits', () => {
    assert.equal(normalizeAuditEventLimit(25.9), 25);
    assert.equal(
        normalizeAuditEventLimit(MAX_AUDIT_EVENT_LIMIT + 50),
        MAX_AUDIT_EVENT_LIMIT,
    );
});

test('normalizeAuditEventSource trims empty source filters', () => {
    assert.equal(
        normalizeAuditEventSource('  customers_update  '),
        'customers_update',
    );
    assert.equal(normalizeAuditEventSource('   '), undefined);
});

test('normalizeAuditEventDate returns undefined for invalid dates', () => {
    assert.equal(normalizeAuditEventDate('not-a-date'), undefined);
    assert.equal(
        normalizeAuditEventDate('2026-06-29T12:00:00.000Z')?.toISOString(),
        '2026-06-29T12:00:00.000Z',
    );
});

test('normalizeResourceType maps the middleware plural types to singular', () => {
    assert.equal(normalizeResourceType('transactions'), 'transaction');
    assert.equal(normalizeResourceType('api_keys'), 'api_key');
    assert.equal(normalizeResourceType('document-types'), 'document_type');
    assert.equal(normalizeResourceType('customer'), 'customer');
    assert.equal(normalizeResourceType('settings'), 'settings');
    assert.equal(normalizeResourceType('stripe'), 'stripe');
});

test('resourceTypeFilterValues matches both forms of a resource type', () => {
    assert.deepEqual(resourceTypeFilterValues('transaction'), [
        'transaction',
        'transactions',
    ]);
    assert.deepEqual(resourceTypeFilterValues('api_keys'), [
        'api_key',
        'api_keys',
    ]);
    assert.deepEqual(resourceTypeFilterValues('settings'), ['settings']);
});

test('audit cursors round-trip and reject anything else', () => {
    const cursor = {
        createdAt: '2026-12-21T09:15:30.123456',
        id: 'clx0abc123',
    };
    const encoded = encodeAuditCursor(cursor);

    assert.deepEqual(decodeAuditCursor(encoded), cursor);
    assert.deepEqual(
        decodeAuditCursor(
            encodeAuditCursor({ ...cursor, id: 'id_with_underscores' }),
        ),
        { ...cursor, id: 'id_with_underscores' },
    );
    assert.equal(decodeAuditCursor(undefined), null);
    assert.equal(decodeAuditCursor(''), null);
    assert.equal(decodeAuditCursor('2026-12-21T09:15:30.123Z_abc'), null);
    assert.equal(decodeAuditCursor('2026-12-21T09:15:30.123456_'), null);
    assert.equal(decodeAuditCursor('garbage'), null);
});
