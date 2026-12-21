export const DEFAULT_AUDIT_EVENT_LIMIT = 100;
export const MAX_AUDIT_EVENT_LIMIT = 200;

export const normalizeAuditEventLimit = (value?: number | null) => {
    if (!Number.isFinite(value) || !value || value < 1) {
        return DEFAULT_AUDIT_EVENT_LIMIT;
    }

    return Math.min(Math.floor(value), MAX_AUDIT_EVENT_LIMIT);
};

export const normalizeAuditEventSource = (value?: string | null) => {
    const source = value?.trim();
    return source ? source : undefined;
};

export const normalizeAuditEventDate = (value?: string | null) => {
    if (!value) {
        return undefined;
    }

    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? undefined : date;
};

/** Page size for the readable audit log. */
export const AUDIT_EVENT_PAGE_SIZE = 50;

/**
 * The audit middleware names a resource after its route (`transactions`,
 * `api_keys`), while the services write singular types (`transaction`).
 * These are the plural forms it can write, mapped to the singular type.
 */
const PLURAL_RESOURCE_TYPES: Record<string, string> = {
    accounting_periods: 'accounting_period',
    accounts: 'account',
    api_keys: 'api_key',
    bank_accounts: 'bank_account',
    customer_ibans: 'customer_iban',
    customers: 'customer',
    document_types: 'document_type',
    documents: 'document',
    reports: 'report',
    tags: 'tag',
    transactions: 'transaction',
};

const SINGULAR_TO_PLURAL = Object.fromEntries(
    Object.entries(PLURAL_RESOURCE_TYPES).map(([plural, singular]) => [
        singular,
        plural,
    ]),
);

/** The singular resource type for a stored one (`api_keys` → `api_key`). */
export const normalizeResourceType = (value: string) => {
    const type = value.trim().toLowerCase().replaceAll('-', '_');
    return PLURAL_RESOURCE_TYPES[type] ?? type;
};

/**
 * The stored types a resource filter matches: the singular type and, where
 * the middleware writes one, its plural.
 */
export const resourceTypeFilterValues = (value: string) => {
    const singular = normalizeResourceType(value);
    const plural = SINGULAR_TO_PLURAL[singular];
    return plural ? [singular, plural] : [singular];
};

// `createdAt` keeps microseconds, which a JS Date would round away, so the
// cursor carries the timestamp as Postgres prints it (`to_char … .US`).
const CURSOR_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}$/;
const CURSOR_TIMESTAMP_LENGTH = 26;

export type AuditEventCursor = { createdAt: string; id: string };

/** An opaque "load more" cursor for the last event of a page. */
export const encodeAuditCursor = ({ createdAt, id }: AuditEventCursor) =>
    `${createdAt}_${id}`;

/** Reads a cursor from `encodeAuditCursor`; anything else is `null`. */
export const decodeAuditCursor = (
    value?: string | null,
): AuditEventCursor | null => {
    if (!value) {
        return null;
    }

    const createdAt = value.slice(0, CURSOR_TIMESTAMP_LENGTH);
    const id = value.slice(CURSOR_TIMESTAMP_LENGTH + 1);

    if (
        !CURSOR_TIMESTAMP.test(createdAt) ||
        value[CURSOR_TIMESTAMP_LENGTH] !== '_' ||
        !id
    ) {
        return null;
    }

    return { createdAt, id };
};
