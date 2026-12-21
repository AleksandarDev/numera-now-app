import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
    applyOpenFinancesDraft,
    buildOpenFinancesPayload,
    DEFAULT_PAGE_TITLE,
    formatAsOf,
    frameAncestorsPolicy,
    NO_FRAMING_POLICY,
    pageText,
    parseExposedMetrics,
    previewZoom,
    toggleExposedMetric,
    userIdFromOpenFinancesPath,
    visibleMetrics,
} from '../features/open-finances/open-finances.ts';

const values = { revenue: 1200, expenses: 200, profit: 1000, balance: 5000 };
const formatValue = (value) => `€${value}`;
const asOf = new Date('2026-12-21T14:03:27Z');

const settings = (exposedMetrics, extra = {}) => ({
    pageTitle: 'Our books',
    pageDescription: 'Every euro, in the open.',
    exposedMetrics: JSON.stringify(exposedMetrics),
    allowEmbedding: true,
    ...extra,
});

test('stored metrics: junk, unknown keys and blank labels are cleaned up', () => {
    assert.deepEqual(parseExposedMetrics(null), {});
    assert.deepEqual(parseExposedMetrics('not json'), {});
    assert.deepEqual(parseExposedMetrics('[1,2]'), {});
    assert.deepEqual(
        parseExposedMetrics(
            JSON.stringify({
                revenue: { enabled: true, label: 'Income' },
                expenses: { enabled: 'yes' },
                profit: { enabled: true, label: '  ' },
                salaries: { enabled: true, label: 'Salaries' },
                balance: null,
            }),
        ),
        {
            revenue: { enabled: true, label: 'Income' },
            expenses: { enabled: false, label: 'Expenses' },
            profit: { enabled: true, label: 'Profit' },
        },
    );
});

test('toggling a metric keeps its label, and a new one gets the default', () => {
    const metrics = { revenue: { enabled: true, label: 'Income' } };
    assert.deepEqual(toggleExposedMetric(metrics, 'revenue'), {
        revenue: { enabled: false, label: 'Income' },
    });
    assert.deepEqual(toggleExposedMetric(metrics, 'balance'), {
        revenue: { enabled: true, label: 'Income' },
        balance: { enabled: true, label: 'Balance' },
    });
    // The input isn't changed
    assert.equal(metrics.revenue.enabled, true);
});

test('the public payload has only the shared metrics, with their periods', () => {
    const payload = buildOpenFinancesPayload({
        settings: settings({
            balance: { enabled: true, label: 'Cash' },
            revenue: { enabled: true, label: 'Revenue' },
            expenses: { enabled: false, label: 'Expenses' },
        }),
        values,
        asOf,
        formatValue,
        includeHidden: false,
    });

    assert.deepEqual(payload, {
        pageTitle: 'Our books',
        pageDescription: 'Every euro, in the open.',
        metrics: {
            revenue: {
                enabled: true,
                label: 'Revenue',
                period: 'All time',
                value: '€1200',
            },
            balance: {
                enabled: true,
                label: 'Cash',
                period: 'Current',
                value: '€5000',
            },
        },
        allowEmbedding: true,
        asOf: '2026-12-21T14:03:27.000Z',
    });
});

test('the preview payload has every metric, so the form can switch them on', () => {
    const payload = buildOpenFinancesPayload({
        settings: settings({ profit: { enabled: true, label: 'Profit' } }),
        values,
        asOf,
        formatValue,
        includeHidden: true,
    });

    assert.deepEqual(Object.keys(payload.metrics), [
        'revenue',
        'expenses',
        'profit',
        'balance',
    ]);
    assert.equal(payload.metrics.revenue.enabled, false);
    assert.equal(payload.metrics.expenses.value, '€200');
    assert.equal(payload.metrics.profit.enabled, true);
});

test('unsaved edits from the form override the saved title and switches', () => {
    const payload = buildOpenFinancesPayload({
        settings: settings({ revenue: { enabled: true, label: 'Income' } }),
        values,
        asOf,
        formatValue,
        includeHidden: true,
    });

    const previewed = applyOpenFinancesDraft(payload, {
        pageTitle: 'Typed, not saved',
        pageDescription: '',
        metrics: {
            revenue: { enabled: false, label: 'Income' },
            balance: { enabled: true, label: 'Balance' },
        },
    });

    assert.equal(previewed.pageTitle, 'Typed, not saved');
    assert.equal(previewed.pageDescription, '');
    assert.deepEqual(
        visibleMetrics(previewed).map((metric) => metric.key),
        ['balance'],
    );
    // Values and labels still come from the server
    assert.equal(previewed.metrics.revenue.label, 'Income');
    assert.equal(previewed.metrics.balance.value, '€5000');
    assert.equal(previewed.asOf, payload.asOf);
});

test('visible metrics are always in the same order', () => {
    const metric = (enabled) => ({
        enabled,
        label: 'x',
        period: 'All time',
        value: '€0',
    });
    assert.deepEqual(
        visibleMetrics({
            metrics: {
                balance: metric(true),
                expenses: metric(false),
                revenue: metric(true),
                profit: metric(true),
            },
        }).map((m) => m.key),
        ['revenue', 'profit', 'balance'],
    );
});

test('a blank title gets the default, and a blank description is left out', () => {
    assert.deepEqual(pageText({ pageTitle: '  ', pageDescription: '' }), {
        title: DEFAULT_PAGE_TITLE,
        description: null,
    });
    assert.deepEqual(pageText({ pageTitle: null, pageDescription: null }), {
        title: DEFAULT_PAGE_TITLE,
        description: null,
    });
    assert.deepEqual(pageText({ pageTitle: ' Ours ', pageDescription: 'Hi' }), {
        title: 'Ours',
        description: 'Hi',
    });
});

test('"as of" is written in UTC, whatever the clock it runs on', () => {
    assert.equal(
        formatAsOf('2026-12-21T23:30:00.000Z'),
        '21 Dec 2026, 23:30 UTC',
    );
    assert.equal(formatAsOf('not a date'), '');
});

test('embedding: refused unless the page is on and allows it', () => {
    assert.equal(frameAncestorsPolicy(null), NO_FRAMING_POLICY);
    assert.equal(NO_FRAMING_POLICY, "frame-ancestors 'none'");
    assert.equal(
        frameAncestorsPolicy({ isEnabled: true, allowEmbedding: false }),
        NO_FRAMING_POLICY,
    );
    assert.equal(
        frameAncestorsPolicy({ isEnabled: false, allowEmbedding: true }),
        NO_FRAMING_POLICY,
    );
    assert.equal(
        frameAncestorsPolicy({ isEnabled: true, allowEmbedding: true }),
        "frame-ancestors 'self' *",
    );
    assert.equal(
        frameAncestorsPolicy(
            { isEnabled: true, allowEmbedding: true },
            'https://example.com',
        ),
        'frame-ancestors https://example.com',
    );
    assert.equal(
        frameAncestorsPolicy({ isEnabled: true, allowEmbedding: true }, ' '),
        "frame-ancestors 'self' *",
    );
});

test('only a public page path yields a user ID', () => {
    assert.equal(
        userIdFromOpenFinancesPath('/open-finances/user_2abc'),
        'user_2abc',
    );
    assert.equal(
        userIdFromOpenFinancesPath('/open-finances/user_2abc/'),
        'user_2abc',
    );
    assert.equal(
        userIdFromOpenFinancesPath('/open-finances/user%5F2abc'),
        'user_2abc',
    );
    assert.equal(userIdFromOpenFinancesPath('/open-finances/'), null);
    assert.equal(userIdFromOpenFinancesPath('/open-finances/a/b'), null);
    assert.equal(userIdFromOpenFinancesPath('/settings/open-finances'), null);
    assert.equal(userIdFromOpenFinancesPath('/open-finances/%E0%A4%A'), null);
});

test('preview frames shrink to fit and are never enlarged', () => {
    assert.equal(previewZoom(640, 1280), 0.5);
    assert.equal(previewZoom(500, 375), 1);
    assert.equal(previewZoom(500, null), 1);
    assert.equal(previewZoom(0, 1280), 1);
});
