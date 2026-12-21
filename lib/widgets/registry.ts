import {
    BarChart3,
    BellDot,
    Grid3x3,
    History,
    LineChart,
    PieChart,
} from 'lucide-react';
import {
    ActivityPreview,
    AttentionPreview,
    BreakdownPreview,
    CashflowPreview,
    SummaryPreview,
    TrendPreview,
} from '@/components/dashboard/widget-previews';
import { ChartWidget } from '@/components/widgets/chart-widget';
import { FinancialSummaryWidget } from '@/components/widgets/financial-summary-widget';
import { GraphWidget } from '@/components/widgets/graph-widget';
import { MonthlyCashflowWidget } from '@/components/widgets/monthly-cashflow-widget';
import { NeedsAttentionWidget } from '@/components/widgets/needs-attention-widget';
import { RecentActivityWidget } from '@/components/widgets/recent-activity-widget';
import type {
    ChartWidgetConfig,
    FinancialSummaryWidgetConfig,
    GraphWidgetConfig,
    MonthlyCashflowWidgetConfig,
    NeedsAttentionWidgetConfig,
    RecentActivityWidgetConfig,
    WidgetConfig,
    WidgetDefinition,
    WidgetType,
} from '@/lib/widgets/types';

/**
 * Registry of all official widgets, in the order "Add widget" lists them.
 */
const widgetRegistry: Record<WidgetType, WidgetDefinition> = {
    'financial-summary': {
        type: 'financial-summary',
        name: 'Financial summary',
        description:
            'One figure for the period: cash, income, expenses or net, with its monthly trend.',
        icon: Grid3x3,
        component: FinancialSummaryWidget as WidgetDefinition['component'],
        preview: SummaryPreview,
        defaultConfig: {
            type: 'financial-summary',
            summaryType: 'balance',
        } as Omit<FinancialSummaryWidgetConfig, 'id'>,
        configSchema: {
            fields: [
                {
                    name: 'summaryType',
                    label: 'Figure',
                    type: 'select',
                    options: [
                        { label: 'Cash', value: 'balance' },
                        { label: 'Income', value: 'income' },
                        { label: 'Expenses', value: 'expenses' },
                        { label: 'Net', value: 'net' },
                    ],
                    defaultValue: 'balance',
                    description:
                        'Cash is the balance at the end of the period; the others are totals for the period.',
                },
                {
                    name: 'accountId',
                    label: 'Account',
                    type: 'account',
                    description:
                        'Optional. For Cash, pick your bank account or its group; empty adds up every asset account.',
                },
            ],
        },
    },
    'monthly-cashflow': {
        type: 'monthly-cashflow',
        name: 'Monthly cashflow',
        description:
            'Income and expenses side by side for each month, with the net as a line.',
        icon: BarChart3,
        component: MonthlyCashflowWidget as WidgetDefinition['component'],
        preview: CashflowPreview,
        defaultConfig: {
            type: 'monthly-cashflow',
            colSpan: 3,
        } as Omit<MonthlyCashflowWidgetConfig, 'id'>,
    },
    'needs-attention': {
        type: 'needs-attention',
        name: 'Needs attention',
        description:
            'Payees without a customer, missing documents and drafts, each linked to the list.',
        icon: BellDot,
        component: NeedsAttentionWidget as WidgetDefinition['component'],
        preview: AttentionPreview,
        defaultConfig: {
            type: 'needs-attention',
        } as Omit<NeedsAttentionWidgetConfig, 'id'>,
    },
    'recent-activity': {
        type: 'recent-activity',
        name: 'Recent activity',
        description: 'The latest eight changes, from the audit log.',
        icon: History,
        component: RecentActivityWidget as WidgetDefinition['component'],
        preview: ActivityPreview,
        defaultConfig: {
            type: 'recent-activity',
            colSpan: 2,
        } as Omit<RecentActivityWidgetConfig, 'id'>,
    },
    chart: {
        type: 'chart',
        name: 'Breakdown',
        description:
            'Spending by tag for the period, as a pie, radar or radial chart.',
        icon: PieChart,
        component: ChartWidget as WidgetDefinition['component'],
        preview: BreakdownPreview,
        defaultConfig: {
            type: 'chart',
            chartType: 'pie',
            colSpan: 2,
        } as Omit<ChartWidgetConfig, 'id'>,
        configSchema: {
            fields: [
                {
                    name: 'chartType',
                    label: 'Chart type',
                    type: 'select',
                    options: [
                        { label: 'Pie', value: 'pie' },
                        { label: 'Radar', value: 'radar' },
                        { label: 'Radial', value: 'radial' },
                    ],
                    defaultValue: 'pie',
                },
            ],
        },
    },
    graph: {
        type: 'graph',
        name: 'Trend',
        description:
            'Income and expenses over the period, by day, week or month.',
        icon: LineChart,
        component: GraphWidget as WidgetDefinition['component'],
        preview: TrendPreview,
        defaultConfig: {
            type: 'graph',
            chartType: 'area',
            colSpan: 2,
        } as Omit<GraphWidgetConfig, 'id'>,
        configSchema: {
            fields: [
                {
                    name: 'chartType',
                    label: 'Chart type',
                    type: 'select',
                    options: [
                        { label: 'Area', value: 'area' },
                        { label: 'Bar', value: 'bar' },
                        { label: 'Line', value: 'line' },
                    ],
                    defaultValue: 'area',
                },
                {
                    name: 'accumulation',
                    label: 'Group by',
                    type: 'select',
                    options: [
                        { label: 'Day', value: 'none' },
                        { label: 'Week', value: 'week' },
                        { label: 'Month', value: 'month' },
                    ],
                    defaultValue: 'none',
                },
            ],
        },
    },
};

/**
 * Get all available widget definitions
 */
export function getAvailableWidgets(): WidgetDefinition[] {
    return Object.values(widgetRegistry);
}

/**
 * Get a specific widget definition by type
 * @param type The widget type to look up
 * @returns The widget definition, or undefined if the type is not found
 */
export function getWidgetDefinition(
    type: WidgetType,
): WidgetDefinition | undefined {
    return widgetRegistry[type];
}

/**
 * What a placed widget is called in edit mode: a summary goes by its figure
 * ("Cash", "Net"), since a dashboard usually has several.
 */
export function getWidgetLabel(widget: WidgetConfig): string {
    const definition = getWidgetDefinition(widget.type);
    if (!definition) return 'Widget';
    if (widget.type === 'financial-summary') {
        const figure = definition.configSchema?.fields
            .find((field) => field.name === 'summaryType')
            ?.options?.find(
                (option) => option.value === (widget.summaryType ?? 'balance'),
            );
        if (figure) return figure.label;
    }
    return definition.name;
}

/**
 * Create a new widget instance with default configuration
 */
export function createWidgetInstance(type: WidgetType): WidgetConfig {
    const definition = getWidgetDefinition(type);
    if (!definition) {
        throw new Error(`Unknown widget type: ${type}`);
    }

    return {
        ...definition.defaultConfig,
        id: generateWidgetId(),
    } as WidgetConfig;
}

/**
 * Generate a unique widget ID
 */
export function generateWidgetId(): string {
    return `widget-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

/**
 * The layout new dashboards start with, and Reset returns to: the four key
 * figures, then monthly cashflow beside what needs attention, then spending
 * by tag beside recent activity. Saved layouts keep their own.
 */
export function createDefaultWidgets(): WidgetConfig[] {
    const summary = (
        summaryType: FinancialSummaryWidgetConfig['summaryType'],
    ): FinancialSummaryWidgetConfig => ({
        id: generateWidgetId(),
        type: 'financial-summary',
        summaryType,
    });

    return [
        summary('balance'),
        summary('income'),
        summary('expenses'),
        summary('net'),
        {
            id: generateWidgetId(),
            type: 'monthly-cashflow',
            colSpan: 3,
        },
        { id: generateWidgetId(), type: 'needs-attention' },
        {
            id: generateWidgetId(),
            type: 'chart',
            chartType: 'pie',
            colSpan: 2,
        },
        { id: generateWidgetId(), type: 'recent-activity', colSpan: 2 },
    ];
}
