// Turns audit events into readable sentences: "API key ‘Gredice’ created by
// you", with field changes in human terms. Pure (no React, no fetch), so the
// audit log, record histories and the dashboard's recent activity share it,
// and the tests import it directly.

import { format, isSameDay, isSameYear, subDays } from 'date-fns';

import { normalizeResourceType } from './audit-query.ts';

export { normalizeResourceType } from './audit-query.ts';

export type AuditActor = {
    /** The actor's name from Clerk, when they are a user and have one. */
    name: string | null;
    /** The actor is the signed-in user. */
    isYou: boolean;
};

/** The fields of an audit event the formatter reads. */
export type AuditEventLike = {
    id: string;
    action: string;
    actorType: string;
    actor?: AuditActor | null;
    resourceType: string;
    resourceId: string;
    resourceLabel?: string | null;
    before?: unknown;
    after?: unknown;
    fieldDelta?: unknown;
    sourceMetadata?: unknown;
    requestId?: string | null;
    revertedFromEventId?: string | null;
    createdAt: string | Date;
};

/** Record names by id, for ids in field values (accounts, customers…). */
export type AuditReferences = Record<string, string>;

export type AuditFormatOptions = {
    references?: AuditReferences;
};

type JsonObject = Record<string, unknown>;

const isObject = (value: unknown): value is JsonObject =>
    !!value && typeof value === 'object' && !Array.isArray(value);

const truncate = (value: string, max: number) =>
    value.length > max ? `${value.slice(0, max - 1)}…` : value;

/** `lastSyncAt` → "Last sync at", `api_key` → "Api key". */
const humanize = (value: string) => {
    const words = value
        .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
        .replaceAll('_', ' ')
        .trim()
        .toLowerCase();
    return words.charAt(0).toUpperCase() + words.slice(1);
};

// Resources

const RESOURCE_NAMES: Record<string, { name: string; plural: string }> = {
    transaction: { name: 'Transaction', plural: 'transactions' },
    customer: { name: 'Customer', plural: 'customers' },
    customer_iban: { name: 'IBAN', plural: 'IBANs' },
    account: { name: 'Account', plural: 'accounts' },
    document: { name: 'Document', plural: 'documents' },
    document_type: { name: 'Document type', plural: 'document types' },
    tag: { name: 'Tag', plural: 'tags' },
    api_key: { name: 'API key', plural: 'API keys' },
    settings: { name: 'Settings', plural: 'settings' },
    accounting_period: {
        name: 'Accounting period',
        plural: 'accounting periods',
    },
    bank_account: { name: 'Bank account', plural: 'bank accounts' },
    banking: { name: 'Bank connection', plural: 'bank connections' },
    stripe: { name: 'Stripe', plural: 'Stripe events' },
    dashboard: { name: 'Dashboard', plural: 'dashboards' },
    open_finances: {
        name: 'Open Finances page',
        plural: 'Open Finances pages',
    },
    import: { name: 'Import', plural: 'imports' },
    external: { name: 'External import', plural: 'external imports' },
    report: { name: 'Report', plural: 'reports' },
};

/** The resource types the audit log filter offers, in menu order. */
export const AUDIT_RESOURCE_FILTERS = [
    'transaction',
    'document',
    'customer',
    'customer_iban',
    'account',
    'tag',
    'document_type',
    'api_key',
    'settings',
    'banking',
    'stripe',
    'accounting_period',
] as const;

/** A resource type's display name: `api_keys` → "API key" / "API keys". */
export const describeAuditResource = (type: string) => {
    const kind = normalizeResourceType(type);
    const known = RESOURCE_NAMES[kind];
    if (known) return known;

    const name = humanize(kind) || 'Record';
    return { name, plural: `${name.toLowerCase()}s` };
};

const getSnapshot = (event: Pick<AuditEventLike, 'before' | 'after'>) =>
    isObject(event.after)
        ? event.after
        : isObject(event.before)
          ? event.before
          : null;

/**
 * The singular resource type of an event. IBAN routes live under
 * `/customers`, so the middleware files their records as customers; the
 * snapshot tells them apart.
 */
export const resolveAuditResourceKind = (
    event: Pick<AuditEventLike, 'resourceType' | 'before' | 'after'>,
) => {
    const kind = normalizeResourceType(event.resourceType);
    const snapshot = getSnapshot(event);

    if (
        kind === 'customer' &&
        snapshot &&
        typeof snapshot.iban === 'string' &&
        typeof snapshot.customerId === 'string'
    ) {
        return 'customer_iban';
    }

    return kind;
};

const stringField = (snapshot: JsonObject, key: string) => {
    const value = snapshot[key];
    return typeof value === 'string' && value.trim() ? value.trim() : null;
};

/** A record's name, from its own fields (as stored in an audit snapshot). */
export const getAuditSnapshotLabel = (
    kind: string,
    snapshot: unknown,
): string | null => {
    if (!isObject(snapshot)) return null;

    switch (kind) {
        case 'transaction':
            return stringField(snapshot, 'payee');
        case 'customer':
            return (
                stringField(snapshot, 'friendlyName') ??
                stringField(snapshot, 'name')
            );
        case 'customer_iban':
            return stringField(snapshot, 'iban');
        case 'account': {
            const name = stringField(snapshot, 'name');
            const code = stringField(snapshot, 'code');
            return name && code ? `${code} ${name}` : name;
        }
        case 'document':
            return stringField(snapshot, 'fileName');
        case 'bank_account':
            return (
                stringField(snapshot, 'name') ?? stringField(snapshot, 'iban')
            );
        case 'tag':
        case 'document_type':
        case 'api_key':
            return stringField(snapshot, 'name');
        default:
            return null;
    }
};

// Fields

/** Fields that hold a record id, and the kind of record they point to. */
export const AUDIT_ID_FIELDS: Record<string, string> = {
    payeeCustomerId: 'customer',
    customerId: 'customer',
    accountId: 'account',
    creditAccountId: 'account',
    debitAccountId: 'account',
    linkedAccountId: 'account',
    documentTypeId: 'document_type',
    transactionId: 'transaction',
    tagId: 'tag',
    tagIds: 'tag',
};

const FIELD_LABELS: Record<string, string> = {
    accountClass: 'Class',
    accountId: 'Account',
    accountType: 'Type',
    address: 'Address',
    amount: 'Amount',
    avatarImage: 'Logo',
    bankName: 'Bank',
    closedAt: 'Closed',
    code: 'Code',
    color: 'Color',
    contactEmail: 'Email',
    contactTelephone: 'Phone',
    country: 'Country',
    creditAccountId: 'Credit account',
    customerId: 'Customer',
    date: 'Date',
    debitAccountId: 'Debit account',
    description: 'Description',
    documentTypeId: 'Document type',
    endDate: 'End date',
    expiresAt: 'Expires',
    fileName: 'File name',
    fileSize: 'File size',
    friendlyName: 'Display name',
    iban: 'IBAN',
    isComplete: 'Profile complete',
    isOpen: 'Open',
    isOwnFirm: 'Own firm',
    isReadOnly: 'Read-only',
    lastSyncAt: 'Last sync',
    linkedAccountId: 'Linked account',
    name: 'Name',
    notes: 'Notes',
    openingBalance: 'Opening balance',
    payee: 'Payee',
    payeeCustomerId: 'Customer',
    revokedAt: 'Revoked',
    scopes: 'Scopes',
    splitGroupId: 'Split group',
    splitType: 'Split',
    startDate: 'Start date',
    status: 'Status',
    stripePaymentId: 'Stripe payment',
    tagId: 'Tag',
    tagIds: 'Tags',
    tagType: 'Tag type',
    transactionId: 'Transaction',
    vatNumber: 'VAT number',
    website: 'Website',
};

/** Bookkeeping fields every change touches; they say nothing on their own. */
const HIDDEN_FIELDS = new Set([
    'id',
    'userId',
    'createdAt',
    'updatedAt',
    'deletedAt',
    'deletedBy',
    'deleteReason',
    'restoredAt',
    'restoredBy',
    'restoreReason',
    'isDeleted',
    'statusChangedAt',
    'statusChangedBy',
    'uploadedBy',
    'uploadedAt',
    'keyHash',
    'storagePath',
    'blobEtag',
    'sha256',
]);

/** Amounts in miliunits. */
const MONEY_FIELDS = new Set(['amount', 'openingBalance', 'balance']);
/** Calendar days, stored as midnight timestamps. */
const DAY_FIELDS = new Set([
    'date',
    'startDate',
    'endDate',
    'dueDate',
    'documentDate',
]);
/** Values from a fixed list (`pending`, `asset`…). */
const ENUM_FIELDS = new Set([
    'status',
    'accountClass',
    'accountType',
    'splitType',
    'tagType',
    'systemRole',
]);

/** A field's label: `creditAccountId` → "Credit account". */
export const getAuditFieldLabel = (field: string) =>
    FIELD_LABELS[field] ?? humanize(field);

const moneyFormat = new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'EUR',
    minimumFractionDigits: 2,
});

const formatDay = (value: unknown) => {
    if (typeof value !== 'string' && !(value instanceof Date)) return null;

    // The day part as written, so a midnight-UTC date doesn't shift a day
    // west of Greenwich.
    const iso = value instanceof Date ? value.toISOString() : value;
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
    if (!match) return null;

    const [, year, month, day] = match;
    return format(
        new Date(Number(year), Number(month) - 1, Number(day)),
        'MMM d, yyyy',
    );
};

const formatInstant = (value: unknown) => {
    if (typeof value !== 'string' && !(value instanceof Date)) return null;
    const date = new Date(value);
    return Number.isNaN(date.getTime())
        ? null
        : format(date, 'MMM d, yyyy HH:mm');
};

const formatReference = (value: unknown, references: AuditReferences) => {
    if (typeof value !== 'string' || !value) return null;
    return references[value] ?? 'an unknown record';
};

/**
 * A field value in human terms: amounts as money, days and times as dates,
 * ids as the record's name. Empty values are `null`.
 */
export const formatAuditValue = (
    field: string,
    value: unknown,
    options: AuditFormatOptions = {},
): string | null => {
    const references = options.references ?? {};

    if (value === null || value === undefined || value === '') return null;
    if (value === '[REDACTED]') return 'hidden';

    if (Array.isArray(value)) {
        const items = value
            .map((item) => formatAuditValue(field, item, options))
            .filter((item): item is string => item !== null);
        return items.length > 0 ? items.join(', ') : null;
    }

    if (field in AUDIT_ID_FIELDS) {
        return formatReference(value, references);
    }

    if (MONEY_FIELDS.has(field)) {
        const amount = typeof value === 'number' ? value : Number(value);
        return Number.isFinite(amount)
            ? moneyFormat.format(amount / 1000)
            : String(value);
    }

    if (DAY_FIELDS.has(field)) {
        return formatDay(value) ?? String(value);
    }

    if (field.endsWith('At')) {
        return formatInstant(value) ?? String(value);
    }

    if (typeof value === 'boolean') return value ? 'Yes' : 'No';
    if (typeof value === 'number') return String(value);

    if (typeof value === 'string') {
        return ENUM_FIELDS.has(field)
            ? humanize(value)
            : truncate(value.trim(), 120) || null;
    }

    return truncate(JSON.stringify(value), 120);
};

export type AuditFieldChange = {
    field: string;
    label: string;
    /** `null` when the field was empty. */
    before: string | null;
    after: string | null;
};

const isFieldDelta = (
    value: unknown,
): value is { before: unknown; after: unknown } =>
    isObject(value) && 'before' in value && 'after' in value;

/**
 * What an update changed, field by field. Only events that recorded the
 * record before the change have real changes: the middleware stores just
 * the result, which would read as every field going from empty to its value.
 */
export const formatAuditChanges = (
    event: AuditEventLike,
    options: AuditFormatOptions = {},
): AuditFieldChange[] => {
    if (
        !isObject(event.before) ||
        !isObject(event.fieldDelta) ||
        ['delete', 'restore', 'purge'].includes(event.action)
    ) {
        return [];
    }

    return Object.entries(event.fieldDelta)
        .filter(
            ([field, delta]) =>
                !HIDDEN_FIELDS.has(field) && isFieldDelta(delta),
        )
        .map(([field, delta]) => {
            const { before, after } = delta as {
                before: unknown;
                after: unknown;
            };
            return {
                field,
                label: getAuditFieldLabel(field),
                before: formatAuditValue(field, before, options),
                after: formatAuditValue(field, after, options),
            };
        })
        .filter((change) => change.before !== change.after);
};

/** The fields worth showing when a record is created, per resource. */
const CREATED_DETAIL_FIELDS: Record<string, string[]> = {
    transaction: [
        'amount',
        'date',
        'payeeCustomerId',
        'debitAccountId',
        'creditAccountId',
        'accountId',
    ],
    customer: ['vatNumber', 'country'],
    customer_iban: ['bankName'],
    account: ['accountClass'],
    document: ['documentTypeId'],
    api_key: ['scopes', 'expiresAt'],
};

/**
 * Facts about the event that aren't changes: the key fields of a created
 * record, and the reason given for the change.
 */
export const formatAuditDetails = (
    event: AuditEventLike,
    options: AuditFormatOptions = {},
): AuditFieldChange[] => {
    const details: AuditFieldChange[] = [];
    const kind = resolveAuditResourceKind(event);

    if (
        (event.action === 'create' || event.action === 'import') &&
        isObject(event.after)
    ) {
        const after = event.after;
        for (const field of CREATED_DETAIL_FIELDS[kind] ?? []) {
            const value = formatAuditValue(field, after[field], options);
            if (value !== null) {
                details.push({
                    field,
                    label: getAuditFieldLabel(field),
                    before: null,
                    after: value,
                });
            }
        }
    }

    const reason = isObject(event.sourceMetadata)
        ? event.sourceMetadata.reason
        : null;
    if (typeof reason === 'string' && reason.trim()) {
        details.push({
            field: 'reason',
            label: 'Reason',
            before: null,
            after: truncate(reason.trim(), 200),
        });
    }

    return details;
};

// Sentences

const ACTION_VERBS: Record<string, string> = {
    create: 'created',
    update: 'updated',
    delete: 'deleted',
    restore: 'restored',
    purge: 'permanently deleted',
    import: 'imported',
    sync: 'synced',
    status_change: 'status changed',
    link: 'linked',
    unlink: 'unlinked',
    settings_update: 'updated',
    integration_event: 'received',
};

/** The actions the audit log filter offers, with their labels. */
export const AUDIT_ACTION_FILTERS = [
    { value: 'create', label: 'Created' },
    { value: 'update', label: 'Updated' },
    { value: 'delete', label: 'Deleted' },
    { value: 'restore', label: 'Restored' },
    { value: 'purge', label: 'Permanently deleted' },
    { value: 'import', label: 'Imported' },
    { value: 'sync', label: 'Synced' },
    { value: 'status_change', label: 'Status changed' },
    { value: 'link', label: 'Linked' },
    { value: 'unlink', label: 'Unlinked' },
    { value: 'settings_update', label: 'Settings changed' },
    { value: 'integration_event', label: 'Integration events' },
] as const;

const getSource = (event: Pick<AuditEventLike, 'sourceMetadata'>) =>
    isObject(event.sourceMetadata) &&
    typeof event.sourceMetadata.source === 'string'
        ? event.sourceMetadata.source
        : null;

const getAuditLevel = (event: Pick<AuditEventLike, 'sourceMetadata'>) =>
    isObject(event.sourceMetadata) &&
    typeof event.sourceMetadata.auditLevel === 'string'
        ? event.sourceMetadata.auditLevel
        : null;

const getStatusAfter = (event: AuditEventLike) => {
    if (!isObject(event.fieldDelta)) return null;
    const status = event.fieldDelta.status;
    return isFieldDelta(status) && typeof status.after === 'string'
        ? status.after
        : null;
};

/** The verb for "Read with AI" on a document. */
export const AI_READ_VERB = 'details read with AI';

const AI_EXTRACTION_SOURCES = new Set([
    'documents_extract',
    'documents_upload_extract',
]);

/** Customers made from imported payees, and the transactions they got. */
export const CUSTOMERS_FROM_PAYEES_SOURCE = 'customers_from_payees';

const PAYEE_CUSTOMER_VERBS: Record<string, string> = {
    customer: 'created from a payee',
    transaction: 'linked to a customer',
};

const getSourcePath = (event: Pick<AuditEventLike, 'sourceMetadata'>) =>
    isObject(event.sourceMetadata) &&
    typeof event.sourceMetadata.path === 'string'
        ? event.sourceMetadata.path
        : null;

/**
 * "Read with AI" on a document: its own event, the middleware's copy of the
 * request (which older events record as a create), or the reading that
 * runs after an upload.
 */
const isAiExtraction = (event: AuditEventLike) =>
    AI_EXTRACTION_SOURCES.has(getSource(event) ?? '') ||
    /\/documents\/[^/]+\/extract\/?$/.test(
        getSourcePath(event)?.split('?')[0] ?? '',
    );

/** The past-tense verb: "created", "marked completed", "reverted". */
export const getAuditVerb = (event: AuditEventLike) => {
    if (event.revertedFromEventId) return 'reverted';
    if (isAiExtraction(event)) return AI_READ_VERB;
    if (getSource(event) === CUSTOMERS_FROM_PAYEES_SOURCE) {
        const verb = PAYEE_CUSTOMER_VERBS[resolveAuditResourceKind(event)];
        if (verb) return verb;
    }

    if (event.action === 'status_change') {
        const status = getStatusAfter(event);
        return status ? `marked ${humanize(status).toLowerCase()}` : 'updated';
    }

    return ACTION_VERBS[event.action] ?? humanize(event.action).toLowerCase();
};

/** Who did it, as it reads after "by": "you", "Ana Horvat", "Stripe". */
export const describeAuditActor = (event: AuditEventLike) => {
    if (event.actor?.isYou) return 'you';
    if (event.actor?.name) return event.actor.name;

    const source = getSource(event) ?? '';
    if (source.startsWith('stripe')) return 'Stripe';
    if (source.startsWith('banking') || source.startsWith('gocardless')) {
        return 'bank sync';
    }

    if (event.actorType === 'integration') return 'an integration';
    if (event.actorType === 'system') return 'Numera';
    return 'another user';
};

/** How a change came in, when not through the app: "via MCP", "via the API". */
export const getAuditVia = (event: AuditEventLike) => {
    const source = getSource(event) ?? '';
    if (source === 'mcp' || source.startsWith('mcp_')) return 'via MCP';
    if (source === 'external_api') return 'via the API';
    return null;
};

export type AuditSentence = {
    /** "Transaction", "API key", "Stripe event". */
    resource: string;
    /** The record's name, quoted in the sentence when present. */
    label: string | null;
    /** The rest: "updated by you", "created via the API". */
    predicate: string;
    /** The whole sentence. */
    text: string;
};

const joinSentence = (
    resource: string,
    label: string | null,
    predicate: string,
): AuditSentence => ({
    resource,
    label,
    predicate,
    text: label
        ? `${resource} ‘${label}’ ${predicate}`
        : `${resource} ${predicate}`,
});

const buildPredicate = (event: AuditEventLike, verb: string) => {
    const via = getAuditVia(event);
    // "created via the API" says enough; "by an integration" adds nothing.
    const by =
        event.actorType === 'integration' && via
            ? ''
            : ` by ${describeAuditActor(event)}`;
    return `${verb}${by}${via ? ` ${via}` : ''}`;
};

/** One sentence for one event: "API key ‘Gredice’ created by you". */
export const formatAuditSentence = (event: AuditEventLike): AuditSentence => {
    const kind = resolveAuditResourceKind(event);
    const { name } = describeAuditResource(kind);
    const label = event.resourceLabel?.trim()
        ? truncate(event.resourceLabel.trim(), 60)
        : null;

    if (event.action === 'integration_event') {
        return joinSentence(`${name} event`, label, 'received');
    }

    return joinSentence(
        name,
        label,
        buildPredicate(event, getAuditVerb(event)),
    );
};

const countRecords = (count: number, kind: string, plus: string) => {
    const { name, plural } = describeAuditResource(kind);
    const noun = count === 1 && !plus ? name.toLowerCase() : plural;
    return `${count}${plus} ${noun}`;
};

/**
 * "3 customers created from payees by you, 14 transactions linked": the
 * request makes records of three kinds, which would otherwise read as "and
 * 16 other changes". IBANs go without saying.
 */
const summarizeCustomersFromPayees = (
    events: AuditEventLike[],
    plus: string,
) => {
    const [first] = events;
    const countOf = (kind: string) =>
        events.filter((event) => resolveAuditResourceKind(event) === kind)
            .length;
    const customers = countOf('customer');
    const transactions = countOf('transaction');
    const by = describeAuditActor(first);

    if (customers === 0) {
        return transactions === 0
            ? null
            : `${countRecords(transactions, 'transaction', plus)} linked to new customers by ${by}`;
    }
    const created = `${countRecords(customers, 'customer', plus && transactions === 0 ? plus : '')} created from payees by ${by}`;
    return transactions === 0
        ? created
        : `${created}, ${countRecords(transactions, 'transaction', plus)} linked`;
};

/**
 * One sentence for the events of one request: the event's own sentence for
 * one, "3 transactions imported by you" when they share a kind and a verb.
 * With `more`, the request has events beyond these: "40+ transactions…".
 */
export const summarizeAuditRequest = (
    events: AuditEventLike[],
    { more = false }: { more?: boolean } = {},
): string => {
    const [first] = events;
    if (!first) return '';
    if (events.length === 1 && !more) return formatAuditSentence(first).text;
    const plus = more ? '+' : '';

    if (
        events.every(
            (event) => getSource(event) === CUSTOMERS_FROM_PAYEES_SOURCE,
        )
    ) {
        const summary = summarizeCustomersFromPayees(events, plus);
        if (summary) return summary;
    }

    const kind = resolveAuditResourceKind(first);
    const verb = getAuditVerb(first);
    const alike = events.every(
        (event) =>
            resolveAuditResourceKind(event) === kind &&
            getAuditVerb(event) === verb &&
            event.action !== 'integration_event',
    );

    if (alike) {
        return `${events.length}${plus} ${describeAuditResource(kind).plural} ${buildPredicate(first, verb)}`;
    }

    const others = events.length - 1;
    return `${formatAuditSentence(first).text} and ${others}${plus} other ${
        others === 1 && !more ? 'change' : 'changes'
    }`;
};

// Links

export type AuditRecordLink = {
    kind: 'transaction' | 'customer' | 'account' | 'document';
    id: string;
};

/**
 * Where the event's record can be opened, if anywhere. Deleted records have
 * no page to open; an IBAN opens its customer.
 */
export const getAuditRecordLink = (
    event: AuditEventLike,
): AuditRecordLink | null => {
    if (
        event.action === 'delete' ||
        event.action === 'purge' ||
        !event.resourceId ||
        event.resourceId.startsWith('operation:')
    ) {
        return null;
    }

    const kind = resolveAuditResourceKind(event);

    if (
        kind === 'transaction' ||
        kind === 'customer' ||
        kind === 'account' ||
        kind === 'document'
    ) {
        return { kind, id: event.resourceId };
    }

    if (kind === 'customer_iban') {
        const snapshot = getSnapshot(event);
        const customerId =
            (isObject(event.sourceMetadata) &&
            typeof event.sourceMetadata.customerId === 'string'
                ? event.sourceMetadata.customerId
                : null) ??
            (snapshot && typeof snapshot.customerId === 'string'
                ? snapshot.customerId
                : null);
        return customerId ? { kind: 'customer', id: customerId } : null;
    }

    return null;
};

// Grouping

/** How far apart the middleware's copy and the service's event can be. */
const DUPLICATE_WINDOW_MS = 10_000;

const timeOf = (event: Pick<AuditEventLike, 'createdAt'>) =>
    new Date(event.createdAt).getTime();

export type CollapsedAuditEvent<T extends AuditEventLike> = {
    event: T;
    /** Events with the same key came from one request. */
    requestKey: string;
};

/**
 * Drops the audit middleware's copies of events a service already wrote.
 *
 * Every API mutation gets an `operation` event from the middleware, plus a
 * `record` event per returned record, which only knows the result. Routes
 * that audit themselves also write a full event (before, after, reason). So
 * per request: the operation event goes when other events exist, and a
 * middleware event goes when a service event for the same record sits within
 * a few seconds. That service event then joins the middleware's request,
 * since services don't record one.
 */
export const collapseAuditEvents = <T extends AuditEventLike>(
    events: T[],
): CollapsedAuditEvent<T>[] => {
    const requestsWithRecords = new Set(
        events
            .filter((event) => getAuditLevel(event) !== 'operation')
            .map((event) => event.requestId)
            .filter(Boolean),
    );
    const serviceEventsByResource = new Map<string, T[]>();
    for (const event of events) {
        if (getAuditLevel(event)) continue;
        const list = serviceEventsByResource.get(event.resourceId) ?? [];
        list.push(event);
        serviceEventsByResource.set(event.resourceId, list);
    }

    const adoptedRequests = new Map<string, string>();
    const kept: T[] = [];

    for (const event of events) {
        const level = getAuditLevel(event);
        if (!level) {
            kept.push(event);
            continue;
        }

        if (
            level === 'operation' &&
            event.requestId &&
            requestsWithRecords.has(event.requestId)
        ) {
            continue;
        }

        const twin = serviceEventsByResource
            .get(event.resourceId)
            ?.find(
                (candidate) =>
                    Math.abs(timeOf(candidate) - timeOf(event)) <=
                    DUPLICATE_WINDOW_MS,
            );

        if (twin) {
            if (
                event.requestId &&
                !twin.requestId &&
                !adoptedRequests.has(twin.id)
            ) {
                adoptedRequests.set(twin.id, event.requestId);
            }
            continue;
        }

        kept.push(event);
    }

    return kept.map((event) => ({
        event,
        requestKey:
            event.requestId ??
            adoptedRequests.get(event.id) ??
            `event:${event.id}`,
    }));
};

/** "Today", "Yesterday", "Monday, Dec 15", or "Dec 15, 2025". */
export const formatAuditDay = (value: string | Date, now = new Date()) => {
    const date = new Date(value);
    if (isSameDay(date, now)) return 'Today';
    if (isSameDay(date, subDays(now, 1))) return 'Yesterday';
    return isSameYear(date, now)
        ? format(date, 'EEEE, MMM d')
        : format(date, 'MMM d, yyyy');
};

export type AuditRequestGroup<T extends AuditEventLike> = {
    key: string;
    events: T[];
};

export type AuditDayGroup<T extends AuditEventLike> = {
    /** `yyyy-MM-dd`, in local time. */
    key: string;
    label: string;
    requests: AuditRequestGroup<T>[];
};

/**
 * Collapses duplicates, then groups events by request, in the order each
 * request first appears.
 */
export const groupAuditRequests = <T extends AuditEventLike>(
    events: T[],
): AuditRequestGroup<T>[] => {
    const requests = new Map<string, AuditRequestGroup<T>>();
    for (const { event, requestKey } of collapseAuditEvents(events)) {
        let request = requests.get(requestKey);
        if (!request) {
            request = { key: requestKey, events: [] };
            requests.set(requestKey, request);
        }
        request.events.push(event);
    }
    return [...requests.values()];
};

/**
 * Collapses duplicates, then groups events by local day and, within a day,
 * by request. Groups keep the order of the events they were given.
 */
export const groupAuditEvents = <T extends AuditEventLike>(
    events: T[],
    { now = new Date() }: { now?: Date } = {},
): AuditDayGroup<T>[] => {
    const days: AuditDayGroup<T>[] = [];
    const dayIndex = new Map<
        string,
        { day: AuditDayGroup<T>; requests: Map<string, AuditRequestGroup<T>> }
    >();

    for (const { event, requestKey } of collapseAuditEvents(events)) {
        const date = new Date(event.createdAt);
        const key = format(date, 'yyyy-MM-dd');
        let entry = dayIndex.get(key);
        if (!entry) {
            const day = { key, label: formatAuditDay(date, now), requests: [] };
            entry = { day, requests: new Map() };
            dayIndex.set(key, entry);
            days.push(day);
        }

        let request = entry.requests.get(requestKey);
        if (!request) {
            request = { key: requestKey, events: [] };
            entry.requests.set(requestKey, request);
            entry.day.requests.push(request);
        }
        request.events.push(event);
    }

    return days;
};

/** Everything the log shows for one event. */
export const formatAuditEvent = (
    event: AuditEventLike,
    options: AuditFormatOptions = {},
) => ({
    kind: resolveAuditResourceKind(event),
    sentence: formatAuditSentence(event),
    changes: formatAuditChanges(event, options),
    details: formatAuditDetails(event, options),
    link: getAuditRecordLink(event),
});

/** Ids in an event's field values that name another record, by kind. */
export const collectAuditReferenceIds = (events: AuditEventLike[]) => {
    const ids = new Map<string, Set<string>>();
    const add = (field: string, value: unknown) => {
        const kind = AUDIT_ID_FIELDS[field];
        if (!kind) return;
        const values = Array.isArray(value) ? value : [value];
        for (const id of values) {
            if (typeof id !== 'string' || !id) continue;
            const set = ids.get(kind) ?? new Set<string>();
            set.add(id);
            ids.set(kind, set);
        }
    };

    for (const event of events) {
        if (isObject(event.fieldDelta)) {
            for (const [field, delta] of Object.entries(event.fieldDelta)) {
                if (isFieldDelta(delta)) {
                    add(field, delta.before);
                    add(field, delta.after);
                }
            }
        }
        if (isObject(event.after)) {
            for (const [field, value] of Object.entries(event.after)) {
                add(field, value);
            }
        }
    }

    return ids;
};
