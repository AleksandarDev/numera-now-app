import { createId } from '@paralleldrive/cuid2';
import type {
    AuditAction,
    AuditActorType,
    AuditEventInput,
} from './audit-core';

type MutationAuditContext = {
    method: string;
    path: string;
    status: number;
    userId: string;
    actorUserId?: string | null;
    actorType?: AuditActorType;
    requestId?: string | null;
    responseJson?: unknown;
    source?: string;
};

const mutationMethods = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const collectionActionSegments = new Set([
    'bulk-create',
    'bulk-delete',
    'bulk-update',
    'create-split',
    'from-payees',
    'generate-upload-url',
    'generate-standalone-upload-url',
    'mcp-uploads',
    'standalone',
    'sync',
    'test',
    'types',
]);

const getPathSegments = (path: string) =>
    path
        .split('?')[0]
        .split('/')
        .filter(Boolean)
        .filter((segment) => segment !== 'api');

const getRecordId = (value: unknown): string | null => {
    if (!value || typeof value !== 'object' || !('id' in value)) {
        return null;
    }

    const id = (value as { id?: unknown }).id;
    return typeof id === 'string' && id ? id : null;
};

const getResponseData = (responseJson: unknown) => {
    if (
        responseJson &&
        typeof responseJson === 'object' &&
        'data' in responseJson
    ) {
        return (responseJson as { data?: unknown }).data;
    }

    return undefined;
};

export const shouldAuditHttpMutation = (method: string, status: number) =>
    mutationMethods.has(method.toUpperCase()) && status >= 200 && status < 400;

/**
 * POST routes that only read: they take a body too large for a query string
 * (the import duplicate check sends every row, the bulk edit preview every
 * selected id) and change nothing.
 */
const readOnlyPostPaths = new Set([
    'import/check',
    'transactions/bulk-update/preview',
]);

export const isReadOnlyPost = (method: string, path: string) =>
    method.toUpperCase() === 'POST' &&
    readOnlyPostPaths.has(getPathSegments(path).join('/'));

export const inferAuditAction = (method: string, path: string): AuditAction => {
    const segments = getPathSegments(path);
    const methodName = method.toUpperCase();

    if (segments.includes('sync')) {
        return 'sync';
    }

    if (segments.includes('link')) {
        return 'link';
    }

    if (segments.includes('unlink')) {
        return 'unlink';
    }

    // "Read with AI" fills in a document's details; it creates nothing.
    if (segments[0] === 'documents' && segments[2] === 'extract') {
        return 'update';
    }

    if (segments[0] === 'transactions') {
        if (segments[1] === 'bulk-create') return 'import';
        if (segments[1] === 'bulk-update') return 'update';
        if (segments[2] === 'split') return 'update';
        if (segments[2] === 'unreconcile' || segments[2] === 'uncomplete') {
            return 'status_change';
        }
    }

    if (segments.includes('bulk-delete') || methodName === 'DELETE') {
        return 'delete';
    }

    if (methodName === 'PATCH' || methodName === 'PUT') {
        return 'update';
    }

    if (
        segments.includes('test') ||
        segments.includes('generate-upload-url') ||
        segments.includes('generate-standalone-upload-url') ||
        (segments[1] === 'mcp-uploads' && !segments[2])
    ) {
        return 'integration_event';
    }

    return 'create';
};

export const inferAuditResourceType = (path: string) =>
    getPathSegments(path)[0]?.replaceAll('-', '_') ?? 'unknown';

export const inferAuditResourceId = (
    path: string,
    responseJson: unknown,
    requestId: string,
) => {
    const responseData = getResponseData(responseJson);
    const responseId = Array.isArray(responseData)
        ? null
        : getRecordId(responseData);

    if (responseId) {
        return responseId;
    }

    const [, maybeId] = getPathSegments(path);
    if (maybeId && !collectionActionSegments.has(maybeId)) {
        return maybeId;
    }

    return `operation:${requestId}`;
};

export const getAuditResponseRecords = (responseJson: unknown) => {
    const responseData = getResponseData(responseJson);

    if (Array.isArray(responseData)) {
        return responseData.filter((entry) => getRecordId(entry));
    }

    return getRecordId(responseData) ? [responseData] : [];
};

export const buildMutationAuditEvents = ({
    method,
    path,
    status,
    userId,
    actorUserId = userId,
    actorType = 'user',
    requestId = createId(),
    responseJson,
    source = 'hono_route',
}: MutationAuditContext): AuditEventInput[] => {
    if (
        !shouldAuditHttpMutation(method, status) ||
        isReadOnlyPost(method, path)
    ) {
        return [];
    }

    const resolvedRequestId = requestId || createId();
    const action = inferAuditAction(method, path);
    const resourceType = inferAuditResourceType(path);
    const sourceMetadata = {
        method,
        path,
        status,
        source,
    };
    const events: AuditEventInput[] = [
        {
            userId,
            actorUserId,
            actorType,
            action,
            resourceType,
            resourceId: inferAuditResourceId(
                path,
                responseJson,
                resolvedRequestId,
            ),
            sourceMetadata: {
                ...sourceMetadata,
                auditLevel: 'operation',
            },
            requestId: resolvedRequestId,
        },
    ];

    for (const record of getAuditResponseRecords(responseJson)) {
        const recordId = getRecordId(record);
        if (!recordId) continue;

        events.push({
            userId,
            actorUserId,
            actorType,
            action,
            resourceType,
            resourceId: recordId,
            after: record,
            sourceMetadata: {
                ...sourceMetadata,
                auditLevel: 'record',
            },
            requestId: resolvedRequestId,
        });
    }

    return events;
};
