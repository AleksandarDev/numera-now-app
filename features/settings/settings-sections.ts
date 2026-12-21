// The settings sections, their sidebar groups, and where old settings links
// go now. Plain data and functions so the tests can import it directly.

export const SETTINGS_GROUPS = [
    { id: 'workspace', label: 'Workspace' },
    { id: 'data', label: 'Data' },
    { id: 'connections', label: 'Connections' },
    { id: 'developers', label: 'Developers' },
    { id: 'public', label: 'Public page' },
    { id: 'security', label: 'Security & audit' },
] as const;

export type SettingsGroupId = (typeof SETTINGS_GROUPS)[number]['id'];

export const SETTINGS_SECTIONS = [
    {
        slug: 'general',
        group: 'workspace',
        label: 'General',
        description: 'How Numera looks, and defaults for new records.',
    },
    {
        slug: 'accounting',
        group: 'workspace',
        label: 'Accounting & periods',
        description: 'Bookkeeping mode, accounting periods and closing a year.',
    },
    {
        slug: 'automation',
        group: 'workspace',
        label: 'Automation & reconciliation',
        description:
            'Status changes Numera makes for you, and what reconciling needs.',
    },
    {
        slug: 'tags',
        group: 'data',
        label: 'Tags',
        description: 'Labels for grouping and filtering transactions.',
    },
    {
        slug: 'documents',
        group: 'data',
        label: 'Document types',
        description: 'The kinds of documents you attach to transactions.',
    },
    {
        slug: 'connections',
        group: 'connections',
        label: 'Integrations',
        description: 'Import bank transactions and Stripe payments.',
    },
    {
        slug: 'api-keys',
        group: 'developers',
        label: 'API keys',
        description:
            'Keys that let other systems send receipts and invoices to Numera.',
    },
    {
        slug: 'mcp',
        group: 'developers',
        label: 'MCP server',
        description:
            'Connect AI assistants and coding tools to your Numera data.',
    },
    {
        slug: 'open-finances',
        group: 'public',
        label: 'Open Finances',
        description: 'A public page that shares selected figures.',
    },
    {
        slug: 'audit',
        group: 'security',
        label: 'Audit log',
        description: 'Who changed what, and when.',
    },
] as const satisfies ReadonlyArray<{
    slug: string;
    group: SettingsGroupId;
    label: string;
    description: string;
}>;

export type SettingsSection = (typeof SETTINGS_SECTIONS)[number];
export type SettingsSlug = SettingsSection['slug'];

export const DEFAULT_SETTINGS_SLUG: SettingsSlug = 'general';

export const settingsHref = (slug: SettingsSlug) => `/settings/${slug}`;

export function isSettingsSlug(value: string): value is SettingsSlug {
    return SETTINGS_SECTIONS.some((section) => section.slug === value);
}

export function getSettingsSection(slug: SettingsSlug): SettingsSection {
    const section = SETTINGS_SECTIONS.find((item) => item.slug === slug);
    if (!section) throw new Error(`Unknown settings section: ${slug}`);
    return section;
}

/** The sections of each group, in sidebar order. */
export function groupedSettingsSections() {
    return SETTINGS_GROUPS.map((group) => ({
        ...group,
        sections: SETTINGS_SECTIONS.filter(
            (section) => section.group === group.id,
        ),
    }));
}

/** `?section=` values from the old tabbed page that changed their name. */
const RENAMED_SECTIONS: Record<string, SettingsSlug> = {
    integrations: 'connections',
};

/**
 * The bank sends the user back to `/settings` (the redirect URL registered
 * with the provider) with these params. The bank card reads them.
 */
const BANK_CALLBACK_PARAMS = ['code', 'state', 'ref', 'error'];

export function hasBankCallback(search: Pick<URLSearchParams, 'has'>) {
    return BANK_CALLBACK_PARAMS.some((key) => search.has(key));
}

export type SettingsSearchParams = Record<
    string,
    string | string[] | undefined
>;

function toSearchParams(params: SettingsSearchParams | URLSearchParams) {
    if (params instanceof URLSearchParams) return new URLSearchParams(params);
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
        if (value === undefined) continue;
        for (const item of Array.isArray(value) ? value : [value]) {
            search.append(key, item);
        }
    }
    return search;
}

function withQuery(pathname: string, search: URLSearchParams) {
    const query = search.toString();
    return query ? `${pathname}?${query}` : pathname;
}

/**
 * Where a `/settings` URL should go, or null to show the section list.
 * - `?section=x` from the old tabbed page goes to `/settings/x`.
 * - A bank sign-in callback goes to the banking sheet, keeping its params.
 * Other params (the period, say) come along.
 */
export function resolveSettingsRedirect(
    params: SettingsSearchParams | URLSearchParams,
): string | null {
    const search = toSearchParams(params);

    const section = search.get('section');
    if (section !== null) {
        search.delete('section');
        const slug =
            RENAMED_SECTIONS[section] ??
            (isSettingsSlug(section) ? section : DEFAULT_SETTINGS_SLUG);
        return withQuery(settingsHref(slug), search);
    }

    if (hasBankCallback(search)) {
        search.set('connection', 'banking');
        return withQuery(settingsHref('connections'), search);
    }

    return null;
}
