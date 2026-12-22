import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
    collapseAuditEvents,
    collectAuditReferenceIds,
    describeAuditActor,
    describeAuditResource,
    formatAuditChanges,
    formatAuditDay,
    formatAuditDetails,
    formatAuditEvent,
    formatAuditSentence,
    formatAuditValue,
    getAuditFieldLabel,
    getAuditRecordLink,
    getAuditSnapshotLabel,
    groupAuditEvents,
    groupAuditRequests,
    resolveAuditResourceKind,
    summarizeAuditRequest,
} from '../lib/audit-format.ts';

const you = { name: 'Ana Horvat', isYou: true };

let sequence = 0;
const event = (overrides = {}) => ({
    id: `evt_${++sequence}`,
    action: 'update',
    actorType: 'user',
    actor: you,
    resourceType: 'transaction',
    resourceId: 'tx_1',
    resourceLabel: null,
    before: null,
    after: null,
    fieldDelta: null,
    sourceMetadata: null,
    requestId: null,
    revertedFromEventId: null,
    createdAt: '2026-12-15T12:00:00.000Z',
    ...overrides,
});

const middleware = (level, overrides = {}) =>
    event({
        sourceMetadata: {
            method: 'PATCH',
            path: '/api/transactions/tx_1',
            status: 200,
            source: 'hono_route',
            auditLevel: level,
        },
        ...overrides,
    });

test('describeAuditResource names plural and singular types alike', () => {
    assert.deepEqual(describeAuditResource('api_keys'), {
        name: 'API key',
        plural: 'API keys',
    });
    assert.equal(describeAuditResource('transaction').name, 'Transaction');
    assert.equal(describeAuditResource('customers').plural, 'customers');
    assert.deepEqual(describeAuditResource('widget_layout'), {
        name: 'Widget layout',
        plural: 'widget layouts',
    });
});

test('resolveAuditResourceKind tells IBAN records under /customers apart', () => {
    assert.equal(
        resolveAuditResourceKind({ resourceType: 'customers', after: null }),
        'customer',
    );
    assert.equal(
        resolveAuditResourceKind({
            resourceType: 'customers',
            after: {
                id: 'iban_1',
                iban: 'HR1210010051863000160',
                customerId: 'c1',
            },
        }),
        'customer_iban',
    );
});

test('formatAuditSentence reads like a sentence', () => {
    assert.equal(
        formatAuditSentence(
            event({
                action: 'create',
                resourceType: 'api_keys',
                resourceLabel: 'Gredice',
            }),
        ).text,
        'API key ‘Gredice’ created by you',
    );
    assert.equal(
        formatAuditSentence(
            event({
                action: 'delete',
                actor: { name: 'Marko Marić', isYou: false },
                resourceLabel: 'Konzum',
            }),
        ).text,
        'Transaction ‘Konzum’ deleted by Marko Marić',
    );
    assert.equal(
        formatAuditSentence(event({ action: 'purge', resourceLabel: null }))
            .text,
        'Transaction permanently deleted by you',
    );
});

test('formatAuditSentence splits out the label for linking', () => {
    const sentence = formatAuditSentence(
        event({ resourceType: 'customer', resourceLabel: 'Acme d.o.o.' }),
    );
    assert.equal(sentence.resource, 'Customer');
    assert.equal(sentence.label, 'Acme d.o.o.');
    assert.equal(sentence.predicate, 'updated by you');
});

test('formatAuditSentence names integrations and channels', () => {
    assert.equal(
        formatAuditSentence(
            event({
                action: 'create',
                actorType: 'integration',
                actor: { name: null, isYou: false },
                resourceLabel: 'Stripe payment',
                sourceMetadata: { source: 'stripe_webhook' },
            }),
        ).text,
        'Transaction ‘Stripe payment’ created by Stripe',
    );
    assert.equal(
        formatAuditSentence(
            event({
                action: 'integration_event',
                actorType: 'integration',
                actor: { name: null, isYou: false },
                resourceType: 'stripe',
                resourceLabel: 'charge.succeeded',
                sourceMetadata: { source: 'stripe_webhook' },
            }),
        ).text,
        'Stripe event ‘charge.succeeded’ received',
    );
    assert.equal(
        formatAuditSentence(
            event({
                action: 'create',
                resourceType: 'document',
                resourceLabel: 'invoice.pdf',
                sourceMetadata: { source: 'mcp' },
            }),
        ).text,
        'Document ‘invoice.pdf’ created by you via MCP',
    );
    assert.equal(
        formatAuditSentence(
            event({
                action: 'create',
                actorType: 'integration',
                actor: { name: null, isYou: false },
                resourceType: 'document',
                resourceLabel: 'receipt.jpg',
                sourceMetadata: { source: 'external_api' },
            }),
        ).text,
        'Document ‘receipt.jpg’ created via the API',
    );
});

test('formatAuditSentence says marked for status changes and reverted for reverts', () => {
    assert.equal(
        formatAuditSentence(
            event({
                action: 'status_change',
                resourceLabel: 'Konzum',
                fieldDelta: {
                    status: { before: 'pending', after: 'reconciled' },
                },
            }),
        ).text,
        'Transaction ‘Konzum’ marked reconciled by you',
    );
    assert.equal(
        formatAuditSentence(
            event({
                resourceType: 'customer',
                resourceLabel: 'Acme',
                revertedFromEventId: 'evt_0',
            }),
        ).text,
        'Customer ‘Acme’ reverted by you',
    );
});

test('describeAuditActor falls back without a name', () => {
    assert.equal(
        describeAuditActor(event({ actor: { name: null, isYou: false } })),
        'another user',
    );
    assert.equal(
        describeAuditActor(
            event({ actorType: 'system', actor: null, sourceMetadata: null }),
        ),
        'Numera',
    );
});

test('formatAuditValue formats money, days, times, ids and enums', () => {
    assert.equal(formatAuditValue('amount', -12500), '-€12.50');
    assert.equal(formatAuditValue('openingBalance', 1000000), '€1,000.00');
    assert.equal(
        formatAuditValue('date', '2026-03-01T00:00:00.000Z'),
        'Mar 1, 2026',
    );
    assert.match(
        formatAuditValue('lastSyncAt', '2026-03-01T10:15:00.000Z'),
        /^Mar 1, 2026 \d{2}:\d{2}$/,
    );
    assert.equal(
        formatAuditValue('debitAccountId', 'acc_1', {
            references: { acc_1: '1000 Bank' },
        }),
        '1000 Bank',
    );
    assert.equal(
        formatAuditValue('payeeCustomerId', 'gone'),
        'an unknown record',
    );
    assert.equal(
        formatAuditValue('tagIds', ['t1', 't2'], {
            references: { t1: 'Food', t2: 'Travel' },
        }),
        'Food, Travel',
    );
    assert.equal(formatAuditValue('status', 'pending'), 'Pending');
    assert.equal(formatAuditValue('isOwnFirm', true), 'Yes');
    assert.equal(formatAuditValue('notes', ''), null);
    assert.equal(formatAuditValue('notes', null), null);
    assert.equal(formatAuditValue('apiKey', '[REDACTED]'), 'hidden');
});

test('getAuditFieldLabel uses human labels and humanizes the rest', () => {
    assert.equal(getAuditFieldLabel('creditAccountId'), 'Credit account');
    assert.equal(getAuditFieldLabel('vatNumber'), 'VAT number');
    assert.equal(getAuditFieldLabel('lastUsedIp'), 'Last used ip');
});

test('formatAuditChanges lists real changes with labels and formatted values', () => {
    const changes = formatAuditChanges(
        event({
            before: { amount: 10000 },
            after: { amount: 12000 },
            fieldDelta: {
                amount: { before: 10000, after: 12000 },
                debitAccountId: { before: null, after: 'acc_1' },
                updatedAt: {
                    before: '2026-01-01T00:00:00.000Z',
                    after: '2026-01-02T00:00:00.000Z',
                },
            },
        }),
        { references: { acc_1: 'Bank' } },
    );

    assert.deepEqual(changes, [
        {
            field: 'amount',
            label: 'Amount',
            before: '€10.00',
            after: '€12.00',
        },
        {
            field: 'debitAccountId',
            label: 'Debit account',
            before: null,
            after: 'Bank',
        },
    ]);
});

test('formatAuditChanges ignores after-only middleware deltas and lifecycle events', () => {
    assert.deepEqual(
        formatAuditChanges(
            middleware('record', {
                after: { name: 'Food' },
                fieldDelta: { name: { before: null, after: 'Food' } },
            }),
        ),
        [],
    );
    assert.deepEqual(
        formatAuditChanges(
            event({
                action: 'delete',
                before: { deletedAt: null },
                fieldDelta: { deletedAt: { before: null, after: 'x' } },
            }),
        ),
        [],
    );
});

test('formatAuditDetails shows key fields of created records and the reason', () => {
    const details = formatAuditDetails(
        event({
            action: 'create',
            after: {
                amount: 4599,
                date: '2026-12-01T00:00:00.000Z',
                debitAccountId: 'acc_1',
                notes: 'ignored',
            },
            sourceMetadata: { source: 'hono_route', reason: 'Imported twice' },
        }),
        { references: { acc_1: 'Bank' } },
    );

    assert.deepEqual(
        details.map((detail) => [detail.label, detail.after]),
        [
            ['Amount', '€4.60'],
            ['Date', 'Dec 1, 2026'],
            ['Debit account', 'Bank'],
            ['Reason', 'Imported twice'],
        ],
    );
});

test('getAuditSnapshotLabel reads names from record snapshots', () => {
    assert.equal(
        getAuditSnapshotLabel('customer', {
            name: 'Acme d.o.o.',
            friendlyName: 'Acme',
        }),
        'Acme',
    );
    assert.equal(
        getAuditSnapshotLabel('account', { name: 'Bank', code: '1000' }),
        '1000 Bank',
    );
    assert.equal(
        getAuditSnapshotLabel('api_key', { name: 'Gredice' }),
        'Gredice',
    );
    assert.equal(getAuditSnapshotLabel('transaction', { payee: '  ' }), null);
    assert.equal(getAuditSnapshotLabel('settings', { name: 'x' }), null);
    assert.equal(getAuditSnapshotLabel('tag', null), null);
});

test('getAuditRecordLink links records that can be opened', () => {
    assert.deepEqual(getAuditRecordLink(event()), {
        kind: 'transaction',
        id: 'tx_1',
    });
    assert.deepEqual(
        getAuditRecordLink(
            event({ resourceType: 'accounts', resourceId: 'a1' }),
        ),
        { kind: 'account', id: 'a1' },
    );
    assert.deepEqual(
        getAuditRecordLink(
            event({
                resourceType: 'customer_iban',
                resourceId: 'iban_1',
                sourceMetadata: { customerId: 'c1' },
            }),
        ),
        { kind: 'customer', id: 'c1' },
    );
    assert.equal(getAuditRecordLink(event({ action: 'delete' })), null);
    assert.equal(
        getAuditRecordLink(event({ resourceId: 'operation:req_1' })),
        null,
    );
    assert.equal(getAuditRecordLink(event({ resourceType: 'api_keys' })), null);
});

test('collapseAuditEvents drops middleware copies of service events', () => {
    const service = event({
        id: 'service',
        resourceType: 'customer',
        resourceId: 'c1',
        createdAt: '2026-12-15T12:00:00.000Z',
    });
    const operation = middleware('operation', {
        id: 'operation',
        resourceType: 'customers',
        resourceId: 'c1',
        requestId: 'req_1',
        createdAt: '2026-12-15T12:00:00.400Z',
    });
    const record = middleware('record', {
        id: 'record',
        resourceType: 'customers',
        resourceId: 'c1',
        requestId: 'req_1',
        createdAt: '2026-12-15T12:00:00.400Z',
    });

    const collapsed = collapseAuditEvents([record, operation, service]);

    assert.deepEqual(
        collapsed.map(({ event, requestKey }) => [event.id, requestKey]),
        [['service', 'req_1']],
    );
});

test('collapseAuditEvents keeps middleware events without a twin', () => {
    const operation = middleware('operation', {
        id: 'operation',
        resourceType: 'api_keys',
        resourceId: 'key_1',
        requestId: 'req_2',
    });
    const record = middleware('record', {
        id: 'record',
        resourceType: 'api_keys',
        resourceId: 'key_1',
        requestId: 'req_2',
    });
    const lone = middleware('operation', {
        id: 'lone',
        resourceType: 'banking',
        resourceId: 'operation:req_3',
        requestId: 'req_3',
    });
    const farAway = event({
        id: 'far',
        resourceType: 'api_key',
        resourceId: 'key_1',
        createdAt: '2026-12-15T13:00:00.000Z',
    });

    const collapsed = collapseAuditEvents([farAway, record, operation, lone]);

    assert.deepEqual(
        collapsed.map(({ event, requestKey }) => [event.id, requestKey]),
        [
            ['far', 'event:far'],
            ['record', 'req_2'],
            ['lone', 'req_3'],
        ],
    );
});

test('groupAuditEvents groups by day, then by request', () => {
    // Local times, so the days don't depend on the machine's time zone.
    const now = new Date('2026-12-15T18:00:00');
    const events = [
        event({ id: 'a', requestId: 'r1', createdAt: '2026-12-15T12:00:02' }),
        event({ id: 'b', requestId: 'r1', createdAt: '2026-12-15T12:00:01' }),
        event({ id: 'c', createdAt: '2026-12-15T11:00:00' }),
        event({ id: 'd', requestId: 'r2', createdAt: '2026-12-13T12:00:00' }),
    ];

    const days = groupAuditEvents(events, { now });

    assert.deepEqual(
        days.map((day) => ({
            label: day.label,
            requests: day.requests.map((request) =>
                request.events.map((item) => item.id),
            ),
        })),
        [
            { label: 'Today', requests: [['a', 'b'], ['c']] },
            { label: 'Sunday, Dec 13', requests: [['d']] },
        ],
    );
});

test('formatAuditDay says Today and Yesterday, then dates', () => {
    const now = new Date('2026-12-15T09:00:00');
    assert.equal(formatAuditDay(new Date('2026-12-15T23:00:00'), now), 'Today');
    assert.equal(
        formatAuditDay(new Date('2026-12-14T08:00:00'), now),
        'Yesterday',
    );
    assert.equal(
        formatAuditDay(new Date('2026-12-01T08:00:00'), now),
        'Tuesday, Dec 1',
    );
    assert.equal(
        formatAuditDay(new Date('2025-11-30T08:00:00'), now),
        'Nov 30, 2025',
    );
});

test('summarizeAuditRequest counts alike events and lists mixed ones', () => {
    const imports = [1, 2, 3].map((n) =>
        event({ action: 'import', resourceId: `tx_${n}`, requestId: 'r' }),
    );
    assert.equal(
        summarizeAuditRequest(imports),
        '3 transactions imported by you',
    );

    const mixed = [
        event({
            action: 'create',
            resourceType: 'customer',
            resourceLabel: 'Acme',
        }),
        event({ action: 'create', resourceType: 'customer_iban' }),
        event({ action: 'update', resourceLabel: 'Konzum' }),
    ];
    assert.equal(
        summarizeAuditRequest(mixed),
        'Customer ‘Acme’ created by you and 2 other changes',
    );
    assert.equal(summarizeAuditRequest([]), '');
});

test('summarizeAuditRequest marks a request that goes on past the page', () => {
    const imports = [1, 2].map((n) =>
        event({ action: 'import', resourceId: `tx_${n}`, requestId: 'r' }),
    );
    assert.equal(
        summarizeAuditRequest(imports, { more: true }),
        '2+ transactions imported by you',
    );
    assert.equal(
        summarizeAuditRequest(imports.slice(0, 1), { more: true }),
        '1+ transactions imported by you',
    );

    const mixed = [
        event({
            action: 'create',
            resourceType: 'customer',
            resourceLabel: 'Acme',
        }),
        event({ action: 'update', resourceLabel: 'Konzum' }),
    ];
    assert.equal(
        summarizeAuditRequest(mixed, { more: true }),
        'Customer ‘Acme’ created by you and 1+ other changes',
    );
});

test('customers made from payees read as one change', () => {
    const made = (resourceType, count) =>
        Array.from({ length: count }, (_, n) =>
            event({
                action: resourceType === 'transaction' ? 'link' : 'create',
                resourceType,
                resourceId: `${resourceType}_${n}`,
                resourceLabel: 'Konzum',
                sourceMetadata: { source: 'customers_from_payees' },
                requestId: 'r',
            }),
        );

    assert.equal(
        summarizeAuditRequest([
            ...made('customer', 3),
            ...made('customer_iban', 2),
            ...made('transaction', 14),
        ]),
        '3 customers created from payees by you, 14 transactions linked',
    );
    assert.equal(
        summarizeAuditRequest([
            ...made('customer', 1),
            ...made('transaction', 1),
        ]),
        '1 customer created from payees by you, 1 transaction linked',
    );
    // Cut off by the page: customers come first, so theirs is the full count.
    assert.equal(
        summarizeAuditRequest(
            [...made('customer', 2), ...made('transaction', 5)],
            { more: true },
        ),
        '2 customers created from payees by you, 5+ transactions linked',
    );
    assert.equal(
        summarizeAuditRequest(made('customer', 40), { more: true }),
        '40+ customers created from payees by you',
    );
    assert.equal(
        summarizeAuditRequest(made('transaction', 6)),
        '6 transactions linked to new customers by you',
    );
    assert.equal(
        summarizeAuditRequest(made('customer', 1)),
        'Customer ‘Konzum’ created from a payee by you',
    );
});

test('the operation event goes when a service logged the same request', () => {
    const operation = middleware('operation', {
        action: 'create',
        resourceType: 'customers',
        resourceId: 'operation:r',
        requestId: 'r',
    });
    const service = event({
        action: 'create',
        resourceType: 'customer',
        resourceId: 'c1',
        sourceMetadata: { source: 'customers_from_payees' },
        requestId: 'r',
    });
    const ids = (events) =>
        groupAuditRequests(events).map((group) =>
            group.events.map((item) => item.id),
        );
    assert.deepEqual(ids([operation, service]), [[service.id]]);
    // On its own, or beside another request's event, it stays.
    assert.deepEqual(ids([operation]), [[operation.id]]);
    assert.deepEqual(ids([operation, { ...service, requestId: 'other' }]), [
        [operation.id],
        [service.id],
    ]);
});

test('groupAuditRequests groups by request in first-seen order', () => {
    const a1 = event({ action: 'import', resourceId: 'tx_a1', requestId: 'a' });
    const b = event({ action: 'delete', resourceId: 'tx_b' });
    const a2 = event({ action: 'import', resourceId: 'tx_a2', requestId: 'a' });
    const groups = groupAuditRequests([a1, b, a2]);
    assert.deepEqual(
        groups.map((group) => group.events.map((item) => item.id)),
        [[a1.id, a2.id], [b.id]],
    );
    assert.deepEqual(groupAuditRequests([]), []);
});

test('formatAuditEvent bundles sentence, changes, details and link', () => {
    const formatted = formatAuditEvent(
        event({
            resourceLabel: 'Konzum',
            before: { notes: null },
            fieldDelta: { notes: { before: null, after: 'Groceries' } },
        }),
    );

    assert.equal(formatted.kind, 'transaction');
    assert.equal(
        formatted.sentence.text,
        'Transaction ‘Konzum’ updated by you',
    );
    assert.deepEqual(formatted.changes, [
        { field: 'notes', label: 'Notes', before: null, after: 'Groceries' },
    ]);
    assert.deepEqual(formatted.details, []);
    assert.deepEqual(formatted.link, { kind: 'transaction', id: 'tx_1' });
});

test('collectAuditReferenceIds finds ids in deltas and snapshots by kind', () => {
    const ids = collectAuditReferenceIds([
        event({
            fieldDelta: {
                debitAccountId: { before: 'acc_1', after: 'acc_2' },
                notes: { before: null, after: 'x' },
            },
        }),
        event({
            action: 'create',
            after: { payeeCustomerId: 'c1', tagIds: ['t1', 't2'], amount: 5 },
        }),
    ]);

    assert.deepEqual(
        Object.fromEntries(
            [...ids].map(([kind, set]) => [kind, [...set].sort()]),
        ),
        {
            account: ['acc_1', 'acc_2'],
            customer: ['c1'],
            tag: ['t1', 't2'],
        },
    );
});

test('reading a document with AI says so, old and new events alike', () => {
    const document = {
        resourceType: 'document',
        resourceId: 'doc_1',
        resourceLabel: 'invoice-42.pdf',
    };

    // The extraction's own event.
    assert.equal(
        formatAuditSentence(
            event({
                ...document,
                sourceMetadata: { source: 'documents_extract' },
            }),
        ).text,
        'Document ‘invoice-42.pdf’ details read with AI by you',
    );

    // The reading that runs after an upload.
    assert.equal(
        formatAuditSentence(
            event({
                ...document,
                actor: null,
                actorType: 'system',
                sourceMetadata: { source: 'documents_upload_extract' },
            }),
        ).text,
        'Document ‘invoice-42.pdf’ details read with AI by Numera',
    );

    // The middleware's copy, which events before this fix recorded as a create.
    assert.equal(
        formatAuditSentence(
            event({
                ...document,
                action: 'create',
                sourceMetadata: {
                    method: 'POST',
                    path: '/api/documents/doc_1/extract',
                    status: 200,
                    source: 'hono_route',
                    auditLevel: 'record',
                },
            }),
        ).text,
        'Document ‘invoice-42.pdf’ details read with AI by you',
    );

    // Other document events are unchanged.
    assert.equal(
        formatAuditSentence(
            event({
                ...document,
                action: 'create',
                sourceMetadata: {
                    path: '/api/documents',
                    source: 'hono_route',
                },
            }),
        ).text,
        'Document ‘invoice-42.pdf’ created by you',
    );
});
