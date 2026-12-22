/**
 * Saved dashboards can still hold widgets from before the redesign. The
 * server rewrites them once, on read, into what replaced them, in the same
 * place in the layout:
 *
 * - "Financial Summary (Legacy)" (`data-grid`) → one `financial-summary`
 *   card per summary it showed
 * - "Analytics Charts (Legacy)" (`data-charts`) → a daily transactions
 *   `graph` and a spending-by-tag `chart`, the same data the pair showed
 * - a "Balance" summary card (`summaryType: 'balance'`) → Net, or Cash when
 *   it had an account (see `migrateBalanceCard`)
 *
 * Pure and dependency-free, so it is tested directly.
 */

type SavedWidget = { id: string; type: string; [key: string]: unknown };

/**
 * The legacy grid's cards and what each is now. Its "Balance" was income
 * minus expenses for the period, which is Net.
 */
const LEGACY_SUMMARIES = [
    { flag: 'showBalance', summaryType: 'net' },
    { flag: 'showIncome', summaryType: 'income' },
    { flag: 'showExpenses', summaryType: 'expenses' },
] as const;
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
    const shown = LEGACY_SUMMARIES.filter(
        (summary) => widget[summary.flag] !== false,
    );
    // A widget that hid every card still rendered all three.
    const summaries = shown.length > 0 ? shown : LEGACY_SUMMARIES;
    return summaries.map(({ summaryType }) => ({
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

const isBalanceCard = (widget: SavedWidget) =>
    widget.type === 'financial-summary' && widget.summaryType === 'balance';

/**
 * The "Balance" card showed, for the period, income minus expenses, or
 * with an account picked, that account's debits minus credits (the other
 * way round for credit-normal accounts). Without an account that is Net.
 * With one it becomes Cash for the same account: its "this period" line is
 * that movement, and the headline is the account's balance. Everything
 * else about the card stays.
 */
function migrateBalanceCard(widget: SavedWidget): SavedWidget {
    const hasAccount =
        typeof widget.accountId === 'string' && widget.accountId !== '';
    return { ...widget, summaryType: hasAccount ? 'cash' : 'net' };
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
        } else if (isBalanceCard(widget)) {
            changed = true;
            migrated.push(migrateBalanceCard(widget));
        } else {
            migrated.push(widget);
        }
    }
    return { widgets: migrated, changed };
}
