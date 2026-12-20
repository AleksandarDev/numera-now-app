import assert from 'node:assert/strict';
import test from 'node:test';
import { migrateLegacyWidgets } from '../lib/widgets/migrate-legacy.ts';

test('a layout without legacy widgets is left as it is', () => {
    const widgets = [
        { id: 'a', type: 'financial-summary', summaryType: 'balance' },
        {
            id: 'b',
            type: 'graph',
            dataSource: 'transactions',
            chartType: 'bar',
        },
    ];
    const result = migrateLegacyWidgets(widgets);
    assert.equal(result.changed, false);
    assert.deepEqual(result.widgets, widgets);
});

test('the legacy summary becomes one card per summary it showed, in place', () => {
    const result = migrateLegacyWidgets([
        { id: 'first', type: 'chart', dataSource: 'tags', chartType: 'pie' },
        {
            id: 'grid',
            type: 'data-grid',
            refreshRate: 30,
            showBalance: true,
            showIncome: false,
        },
        {
            id: 'last',
            type: 'graph',
            dataSource: 'transactions',
            chartType: 'line',
        },
    ]);
    assert.equal(result.changed, true);
    assert.deepEqual(
        result.widgets.map((w) => w.id),
        ['first', 'grid-balance', 'grid-expenses', 'last'],
    );
    assert.deepEqual(result.widgets[1], {
        id: 'grid-balance',
        type: 'financial-summary',
        refreshRate: 30,
        summaryType: 'balance',
    });
});

test('a legacy summary that hid every card keeps all three', () => {
    const result = migrateLegacyWidgets([
        {
            id: 'g',
            type: 'data-grid',
            showBalance: false,
            showIncome: false,
            showExpenses: false,
        },
    ]);
    assert.deepEqual(
        result.widgets.map((w) => w.summaryType),
        ['balance', 'income', 'expenses'],
    );
});

test('legacy charts become a transactions graph and a tags chart', () => {
    const result = migrateLegacyWidgets([
        {
            id: 'c',
            type: 'data-charts',
            defaultChartType: 'bar',
            defaultPieType: 'radial',
        },
    ]);
    assert.deepEqual(result.widgets, [
        {
            id: 'c-graph',
            type: 'graph',
            refreshRate: 60,
            dataSource: 'transactions',
            chartType: 'bar',
            colSpan: 2,
        },
        {
            id: 'c-chart',
            type: 'chart',
            refreshRate: 60,
            dataSource: 'tags',
            chartType: 'radial',
            colSpan: 2,
        },
    ]);
});

test('unknown chart types fall back to the defaults', () => {
    const result = migrateLegacyWidgets([
        { id: 'c', type: 'data-charts', defaultChartType: 'scatter' },
    ]);
    assert.equal(result.widgets[0].chartType, 'area');
    assert.equal(result.widgets[1].chartType, 'pie');
});

test('malformed saved layouts are cleaned up', () => {
    assert.deepEqual(migrateLegacyWidgets(undefined), {
        widgets: [],
        changed: false,
    });
    assert.deepEqual(migrateLegacyWidgets('oops'), {
        widgets: [],
        changed: true,
    });
    const result = migrateLegacyWidgets([null, { type: 'graph' }]);
    assert.deepEqual(result, { widgets: [], changed: true });
});
