import assert from 'node:assert/strict';
import test from 'node:test';
import { migrateLegacyWidgets } from '../lib/widgets/migrate-legacy.ts';

test('a layout without legacy widgets is left as it is', () => {
    const widgets = [
        { id: 'a', type: 'financial-summary', summaryType: 'cash' },
        {
            id: 'n',
            type: 'financial-summary',
            summaryType: 'net',
            accountId: 'acc_1',
        },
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
        ['first', 'grid-net', 'grid-expenses', 'last'],
    );
    // Its "Balance" was income minus expenses: Net now.
    assert.deepEqual(result.widgets[1], {
        id: 'grid-net',
        type: 'financial-summary',
        refreshRate: 30,
        summaryType: 'net',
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
        ['net', 'income', 'expenses'],
    );
});

test('a Balance card without an account becomes Net, the same figure', () => {
    const result = migrateLegacyWidgets([
        { id: 'cash', type: 'financial-summary', summaryType: 'cash' },
        {
            id: 'b',
            type: 'financial-summary',
            summaryType: 'balance',
            title: 'Left over',
            colSpan: 2,
        },
        {
            id: 'empty',
            type: 'financial-summary',
            summaryType: 'balance',
            accountId: '',
        },
    ]);
    assert.equal(result.changed, true);
    assert.deepEqual(result.widgets, [
        { id: 'cash', type: 'financial-summary', summaryType: 'cash' },
        {
            id: 'b',
            type: 'financial-summary',
            summaryType: 'net',
            title: 'Left over',
            colSpan: 2,
        },
        {
            id: 'empty',
            type: 'financial-summary',
            summaryType: 'net',
            accountId: '',
        },
    ]);
});

test('a Balance card with an account becomes Cash for that account', () => {
    const result = migrateLegacyWidgets([
        { id: 'g', type: 'graph', chartType: 'bar' },
        {
            id: 'b',
            type: 'financial-summary',
            summaryType: 'balance',
            accountId: 'acc_bank',
            colSpan: 1,
        },
    ]);
    assert.equal(result.changed, true);
    assert.deepEqual(result.widgets[1], {
        id: 'b',
        type: 'financial-summary',
        summaryType: 'cash',
        accountId: 'acc_bank',
        colSpan: 1,
    });
    assert.deepEqual(result.widgets[0], {
        id: 'g',
        type: 'graph',
        chartType: 'bar',
    });
});

test('converting a converted layout changes nothing', () => {
    const first = migrateLegacyWidgets([
        { id: 'grid', type: 'data-grid', showIncome: false },
        { id: 'charts', type: 'data-charts' },
        { id: 'b1', type: 'financial-summary', summaryType: 'balance' },
        {
            id: 'b2',
            type: 'financial-summary',
            summaryType: 'balance',
            accountId: 'acc_bank',
        },
    ]);
    assert.equal(first.changed, true);
    assert.ok(first.widgets.every((w) => w.summaryType !== 'balance'));

    const second = migrateLegacyWidgets(first.widgets);
    assert.equal(second.changed, false);
    assert.deepEqual(second.widgets, first.widgets);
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
