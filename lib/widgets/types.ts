import type { ComponentType } from 'react';

/**
 * Widget types supported in the dashboard. `graph` and `chart` keep their
 * stored names; the app calls them Trend and Breakdown.
 */
export type WidgetType =
    | 'financial-summary'
    | 'graph'
    | 'chart'
    | 'monthly-cashflow'
    | 'needs-attention'
    | 'recent-activity';

/**
 * Base configuration that all widgets share
 */
export interface BaseWidgetConfig {
    id: string;
    type: WidgetType;
    title?: string;
    // Grid layout options (1-4 columns on desktop)
    colSpan?: number; // 1-4, defaults to 1
    isCollapsed?: boolean; // For accordion/collapse
}

/**
 * One headline figure. Layouts saved before Cash and Net can hold
 * `balance` (income minus expenses); the server converts it on read, see
 * `migrateLegacyWidgets`.
 */
export type SummaryType = 'cash' | 'income' | 'expenses' | 'net';

/**
 * Configuration for Financial Summary widget
 */
export interface FinancialSummaryWidgetConfig extends BaseWidgetConfig {
    type: 'financial-summary';
    summaryType: SummaryType; // Which summary card to display
    accountId?: string; // Optional account filter - if not set, shows total
}

/**
 * Trend: income and expenses over time, as an area, bar or line chart.
 */
export interface GraphWidgetConfig extends BaseWidgetConfig {
    type: 'graph';
    chartType: 'area' | 'bar' | 'line';
    accumulation?: 'none' | 'week' | 'month'; // Accumulation period
}

/**
 * Breakdown: spending by tag, as a pie, radar or radial chart.
 */
export interface ChartWidgetConfig extends BaseWidgetConfig {
    type: 'chart';
    chartType: 'pie' | 'radar' | 'radial';
}

/** Income and expense bars per month, with a net line. */
export interface MonthlyCashflowWidgetConfig extends BaseWidgetConfig {
    type: 'monthly-cashflow';
}

/** Unlinked payees, missing documents and drafts, linked to the list. */
export interface NeedsAttentionWidgetConfig extends BaseWidgetConfig {
    type: 'needs-attention';
}

/** The latest changes, from the audit log. */
export interface RecentActivityWidgetConfig extends BaseWidgetConfig {
    type: 'recent-activity';
}

/**
 * Union type of all widget configurations
 */
export type WidgetConfig =
    | FinancialSummaryWidgetConfig
    | GraphWidgetConfig
    | ChartWidgetConfig
    | MonthlyCashflowWidgetConfig
    | NeedsAttentionWidgetConfig
    | RecentActivityWidgetConfig;

/**
 * Widget definition in the registry
 */
export interface WidgetDefinition<T extends WidgetConfig = WidgetConfig> {
    type: WidgetType;
    name: string;
    description: string;
    icon: ComponentType<{ className?: string }>;
    component: ComponentType<{ config: WidgetConfig }>;
    /** A small sketch of the widget for "Add widget". */
    preview: ComponentType;
    defaultConfig: Omit<T, 'id'>;
    configSchema?: {
        fields: WidgetConfigField[];
    };
}

/**
 * Configuration field definition for widget settings
 */
export interface WidgetConfigField {
    name: string;
    label: string;
    type: 'text' | 'number' | 'boolean' | 'select' | 'account';
    options?: { label: string; value: string | number | boolean }[];
    defaultValue?: string | number | boolean;
    description?: string;
}

/**
 * Dashboard layout configuration
 */
export interface DashboardLayout {
    widgets: WidgetConfig[];
}
