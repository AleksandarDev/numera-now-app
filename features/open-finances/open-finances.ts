// The public Open Finances page: what it shows, how the settings preview
// overlays unsaved edits, and the embedding policy. Plain data and
// functions so the tests can import it directly.

export const METRIC_KEYS = [
    'revenue',
    'expenses',
    'profit',
    'balance',
] as const;

export type MetricKey = (typeof METRIC_KEYS)[number];

/**
 * Default labels, and the period each value covers. Revenue, expenses and
 * profit add up every transaction ever booked; balance is the current one.
 */
export const METRIC_DEFAULTS: Record<
    MetricKey,
    { label: string; period: string }
> = {
    revenue: { label: 'Revenue', period: 'All time' },
    expenses: { label: 'Expenses', period: 'All time' },
    profit: { label: 'Profit', period: 'All time' },
    balance: { label: 'Balance', period: 'Current' },
};

export const DEFAULT_PAGE_TITLE = 'Financial Transparency';
export const DEFAULT_PAGE_DESCRIPTION =
    'Live financial metrics, calculated from real transactions.';

export type MetricConfig = { enabled: boolean; label: string };

/** Which metrics are shared, as stored in `exposed_metrics`. */
export type ExposedMetrics = Partial<Record<MetricKey, MetricConfig>>;

export type OpenFinancesMetric = {
    enabled: boolean;
    label: string;
    period: string;
    /** Already formatted as currency. */
    value: string;
};

/** What the public page renders, and what the preview endpoint returns. */
export type OpenFinancesPayload = {
    pageTitle: string | null;
    pageDescription: string | null;
    metrics: Partial<Record<MetricKey, OpenFinancesMetric>>;
    allowEmbedding: boolean;
    /** When the values were calculated, on the server (ISO 8601). */
    asOf: string;
};

function isMetricKey(key: string): key is MetricKey {
    return (METRIC_KEYS as readonly string[]).includes(key);
}

/**
 * Reads the stored `exposed_metrics` JSON. Unknown keys and malformed
 * entries are dropped, and a missing label falls back to the default.
 */
export function parseExposedMetrics(
    json: string | null | undefined,
): ExposedMetrics {
    if (!json) return {};
    let raw: unknown;
    try {
        raw = JSON.parse(json);
    } catch {
        return {};
    }
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};

    const metrics: ExposedMetrics = {};
    for (const [key, value] of Object.entries(raw)) {
        if (!isMetricKey(key) || !value || typeof value !== 'object') continue;
        const { enabled, label } = value as Record<string, unknown>;
        metrics[key] = {
            enabled: enabled === true,
            label:
                typeof label === 'string' && label.trim()
                    ? label
                    : METRIC_DEFAULTS[key].label,
        };
    }
    return metrics;
}

/** Turns one metric on or off, keeping its label. */
export function toggleExposedMetric(
    metrics: ExposedMetrics,
    key: MetricKey,
): ExposedMetrics {
    return {
        ...metrics,
        [key]: {
            enabled: !metrics[key]?.enabled,
            label: metrics[key]?.label || METRIC_DEFAULTS[key].label,
        },
    };
}

/**
 * Builds the page's data from the stored settings and the calculated
 * values. The public page gets only the shared metrics; the signed-in
 * preview gets all of them, so a metric switched on in the form shows its
 * value before it's saved.
 */
export function buildOpenFinancesPayload({
    settings,
    values,
    asOf,
    formatValue,
    includeHidden,
}: {
    settings: {
        pageTitle: string | null;
        pageDescription: string | null;
        exposedMetrics: string | null;
        allowEmbedding: boolean;
    };
    values: Record<MetricKey, number>;
    asOf: Date;
    formatValue: (value: number) => string;
    includeHidden: boolean;
}): OpenFinancesPayload {
    const exposed = parseExposedMetrics(settings.exposedMetrics);
    const metrics: OpenFinancesPayload['metrics'] = {};

    for (const key of METRIC_KEYS) {
        const enabled = exposed[key]?.enabled ?? false;
        if (!enabled && !includeHidden) continue;
        metrics[key] = {
            enabled,
            label: exposed[key]?.label ?? METRIC_DEFAULTS[key].label,
            period: METRIC_DEFAULTS[key].period,
            value: formatValue(values[key]),
        };
    }

    return {
        pageTitle: settings.pageTitle,
        pageDescription: settings.pageDescription,
        metrics,
        allowEmbedding: settings.allowEmbedding,
        asOf: asOf.toISOString(),
    };
}

/** Unsaved edits from the settings form. */
export type OpenFinancesDraft = {
    pageTitle: string;
    pageDescription: string;
    metrics: ExposedMetrics;
};

/** The preview payload with the form's unsaved edits on top. */
export function applyOpenFinancesDraft(
    payload: OpenFinancesPayload,
    draft: OpenFinancesDraft,
): OpenFinancesPayload {
    const metrics: OpenFinancesPayload['metrics'] = {};
    for (const key of METRIC_KEYS) {
        const metric = payload.metrics[key];
        if (!metric) continue;
        metrics[key] = {
            ...metric,
            enabled: draft.metrics[key]?.enabled ?? false,
        };
    }
    return {
        ...payload,
        pageTitle: draft.pageTitle,
        pageDescription: draft.pageDescription,
        metrics,
    };
}

/** The shared metrics, always in the same order. */
export function visibleMetrics(
    payload: Pick<OpenFinancesPayload, 'metrics'>,
): Array<OpenFinancesMetric & { key: MetricKey }> {
    return METRIC_KEYS.flatMap((key) => {
        const metric = payload.metrics[key];
        return metric?.enabled ? [{ key, ...metric }] : [];
    });
}

/** The page's title and description, with the defaults for blank ones. */
export function pageText(
    payload: Pick<OpenFinancesPayload, 'pageTitle' | 'pageDescription'>,
) {
    return {
        title: payload.pageTitle?.trim() || DEFAULT_PAGE_TITLE,
        description: payload.pageDescription?.trim() || null,
    };
}

const asOfFormat = new Intl.DateTimeFormat('en-GB', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'UTC',
});

/**
 * "21 Dec 2026, 14:03 UTC". Always in UTC, so the server and the browser
 * write the same text and every visitor sees the same time.
 */
export function formatAsOf(iso: string): string {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '';
    return `${asOfFormat.format(date)} UTC`;
}

export const NO_FRAMING_POLICY = "frame-ancestors 'none'";

/**
 * The `frame-ancestors` policy for a public page. Pages that don't allow
 * embedding, are off, or don't exist can't be framed anywhere.
 */
export function frameAncestorsPolicy(
    settings: { isEnabled: boolean; allowEmbedding: boolean } | null,
    allowedOrigins?: string,
): string {
    if (!settings?.isEnabled || !settings.allowEmbedding) {
        return NO_FRAMING_POLICY;
    }
    return `frame-ancestors ${allowedOrigins?.trim() || "'self' *"}`;
}

/** The user ID in a public page's path, or null for any other path. */
export function userIdFromOpenFinancesPath(pathname: string): string | null {
    const match = /^\/open-finances\/([^/]+)\/?$/.exec(pathname);
    if (!match) return null;
    try {
        return decodeURIComponent(match[1]);
    } catch {
        return null;
    }
}

/**
 * Preview screen sizes, in CSS pixels. The embed is as wide as the space it
 * has and as tall as the iframe in the embed code.
 */
export const PREVIEW_FRAMES = {
    desktop: { label: 'Desktop', width: 1024, height: 640 },
    mobile: { label: 'Mobile', width: 375, height: 667 },
    embed: { label: 'Embed', width: null, height: 600 },
} as const;

export type PreviewFrame = keyof typeof PREVIEW_FRAMES;

/** How far to shrink a frame so it fits the space it has; never enlarged. */
export function previewZoom(
    available: number,
    frameWidth: number | null,
): number {
    if (!frameWidth || !(available > 0)) return 1;
    return Math.min(1, available / frameWidth);
}
