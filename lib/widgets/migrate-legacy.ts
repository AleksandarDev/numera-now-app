/**
 * Saved dashboards can still hold the two legacy widgets, "Financial
 * Summary (Legacy)" (`data-grid`) and "Analytics Charts (Legacy)"
 * (`data-charts`). The server rewrites them once, on read, into the widgets
 * that replaced them, in the same place in the layout:
 *
 * - `data-grid` → one `financial-summary` card per summary it showed
 * - `data-charts` → a daily transactions `graph` and a spending-by-tag
 *   `chart`, the same data the legacy pair showed
 *
 * Pure and dependency-free, so it is tested directly.
 */

type SavedWidget = { id: string; type: string; [key: string]: unknown };

const SUMMARY_TYPES = ['balance', 'income', 'expenses'] as const;
const SUMMARY_FLAGS = {
    balance: 'showBalance',
    income: 'showIncome',
    expenses: 'showExpenses',
} as const;
const GRAPH_TYPES = ['area', 'bar', 'line'];
const PIE_TYPES = ['pie', 'radar', 'radial'];

const isSavedWidget = (value: unknown): value is SavedWidget =>
    typeof value === 'object' &&
    value !== null &&
    typeof (value as SavedWidget).id === 'string' &&
    typeof (value as SavedWidget).type === 'string';

const refreshRateOf = (widget: SavedWidget) =>
    typeof widget.refreshRate === 'number' ? widget.refreshRate : 60;

function migrateDataGrid(widget: SavedWidget): SavedWidget[] {
    const shown = SUMMARY_TYPES.filter(
        (summary) => widget[SUMMARY_FLAGS[summary]] !== false,
    );
    // A widget that hid every card still rendered all three.
    const summaries = shown.length > 0 ? shown : SUMMARY_TYPES;
    return summaries.map((summaryType) => ({
        id: `${widget.id}-${summaryType}`,
        type: 'financial-summary',
        refreshRate: refreshRateOf(widget),
        summaryType,
    }));
}

function migrateDataCharts(widget: SavedWidget): SavedWidget[] {
    const chartType = GRAPH_TYPES.includes(widget.defaultChartType as string)
        ? widget.defaultChartType
        : 'area';
    const pieType = PIE_TYPES.includes(widget.defaultPieType as string)
        ? widget.defaultPieType
        : 'pie';
    return [
        {
            id: `${widget.id}-graph`,
            type: 'graph',
            refreshRate: refreshRateOf(widget),
            dataSource: 'transactions',
            chartType,
            colSpan: 2,
        },
        {
            id: `${widget.id}-chart`,
            type: 'chart',
            refreshRate: refreshRateOf(widget),
            dataSource: 'tags',
            chartType: pieType,
            colSpan: 2,
        },
    ];
}

/**
 * Returns the layout with legacy widgets replaced, and whether anything
 * changed (so the caller saves only when it must). Entries that aren't
 * widgets at all are dropped.
 */
export function migrateLegacyWidgets(widgets: unknown): {
    widgets: SavedWidget[];
    changed: boolean;
} {
    if (!Array.isArray(widgets)) {
        return { widgets: [], changed: widgets !== undefined };
    }

    let changed = false;
    const migrated: SavedWidget[] = [];
    for (const widget of widgets) {
        if (!isSavedWidget(widget)) {
            changed = true;
            continue;
        }
        if (widget.type === 'data-grid') {
            changed = true;
            migrated.push(...migrateDataGrid(widget));
        } else if (widget.type === 'data-charts') {
            changed = true;
            migrated.push(...migrateDataCharts(widget));
        } else {
            migrated.push(widget);
        }
    }
    return { widgets: migrated, changed };
}
