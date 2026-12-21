import {
    type InfiniteData,
    keepPreviousData,
    useInfiniteQuery,
} from '@tanstack/react-query';
import type { InferResponseType } from 'hono';

import type { AuditReferences } from '@/lib/audit-format';
import { client } from '@/lib/hono';

export type AuditEventFilters = {
    resourceType?: string;
    resourceId?: string;
    actorUserId?: string;
    actorType?: 'user' | 'system' | 'integration';
    action?: string;
    /** An ISO timestamp or `yyyy-MM-dd` (a whole UTC day). */
    from?: string;
    to?: string;
    source?: string;
    /** Events per page; the server caps it at 200. */
    limit?: number;
};

type AuditEventsPage = InferResponseType<
    (typeof client.api)['audit-events']['$get'],
    200
>;

export type AuditEvent = AuditEventsPage['data'][number];

const flattenPages = (data: InfiniteData<AuditEventsPage>) => ({
    events: data.pages.flatMap((page) => page.data),
    references: Object.assign(
        {},
        ...data.pages.map((page) => page.references),
    ) as AuditReferences,
});

/**
 * The user's audit events, newest first, a page at a time: `data.events`
 * holds every page loaded so far, and `fetchNextPage` loads the next.
 */
export const useGetAuditEvents = (filters?: AuditEventFilters) =>
    useInfiniteQuery({
        queryKey: ['audit-events', filters],
        placeholderData: keepPreviousData,
        initialPageParam: undefined as string | undefined,
        queryFn: async ({ pageParam }) => {
            const response = await client.api['audit-events'].$get({
                query: {
                    resourceType: filters?.resourceType,
                    resourceId: filters?.resourceId,
                    actorUserId: filters?.actorUserId,
                    actorType: filters?.actorType,
                    action: filters?.action,
                    from: filters?.from,
                    to: filters?.to,
                    source: filters?.source,
                    cursor: pageParam,
                    limit: filters?.limit?.toString(),
                },
            });

            if (!response.ok) {
                throw new Error('Failed to fetch audit events.');
            }

            return (await response.json()) as AuditEventsPage;
        },
        getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
        select: flattenPages,
    });
