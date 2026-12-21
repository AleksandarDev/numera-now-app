'use client';

import { format, formatDistanceToNowStrict } from 'date-fns';
import { History } from 'lucide-react';
import Link from 'next/link';
import { useMemo } from 'react';
import { EmptyState } from '@/components/empty-state';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useGetAuditEvents } from '@/features/audit/api/use-get-audit-events';
import {
    ActionIcon,
    AuditSentenceText,
} from '@/features/audit/components/audit-event-list';
import {
    formatAuditEvent,
    groupAuditRequests,
    summarizeAuditRequest,
} from '@/lib/audit-format';
import type { RecentActivityWidgetConfig } from '@/lib/widgets/types';

interface RecentActivityWidgetProps {
    config: RecentActivityWidgetConfig;
}

/** Rows shown: one per request, so an import is one row. */
const SHOWN = 8;
/**
 * Events fetched: the middleware writes copies of many events that
 * `collapseAuditEvents` drops, so fetch extra to still have eight.
 */
const FETCHED = 40;

const skeletonKeys = Array.from(
    { length: 5 },
    (_, index) => `activity-skeleton-${index}`,
);

/** The latest changes, as the audit log's sentences. */
export function RecentActivityWidget(_props: RecentActivityWidgetProps) {
    const { data, isLoading, isError, hasNextPage } = useGetAuditEvents({
        limit: FETCHED,
    });

    const requests = useMemo(() => {
        const groups = groupAuditRequests(data?.events ?? []);
        const last = groups.at(-1);
        return groups.slice(0, SHOWN).map((group) => ({
            ...group,
            // The last request may go on past the page fetched.
            more: hasNextPage && group === last,
        }));
    }, [data?.events, hasNextPage]);

    return (
        <Card className="flex h-full flex-col">
            <CardHeader>
                <CardTitle>Recent activity</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-1 flex-col">
                {isLoading ? (
                    <ul className="space-y-3" aria-busy="true">
                        {skeletonKeys.map((key) => (
                            <li key={key} className="flex gap-3">
                                <Skeleton className="size-6 rounded-full" />
                                <Skeleton className="h-5 flex-1" />
                            </li>
                        ))}
                    </ul>
                ) : isError ? (
                    <p className="text-sm text-muted-foreground">
                        Couldn’t load recent activity. Try again later.
                    </p>
                ) : requests.length === 0 ? (
                    <EmptyState
                        className="flex-1"
                        icon={History}
                        title="No activity yet"
                        description="Changes to your books show up here."
                    />
                ) : (
                    <ul className="flex-1 space-y-3">
                        {requests.map(({ key, events, more }) => {
                            const [event] = events;
                            const single = events.length === 1 && !more;
                            const { sentence, link } = formatAuditEvent(event, {
                                references: data?.references,
                            });
                            const date = new Date(event.createdAt);
                            return (
                                <li key={key} className="flex gap-3">
                                    <ActionIcon event={event} />
                                    <div className="min-w-0 flex-1">
                                        <p className="break-words text-sm">
                                            {single ? (
                                                <AuditSentenceText
                                                    sentence={sentence}
                                                    link={link}
                                                />
                                            ) : (
                                                summarizeAuditRequest(events, {
                                                    more,
                                                })
                                            )}
                                        </p>
                                        <time
                                            dateTime={date.toISOString()}
                                            title={format(
                                                date,
                                                'MMM d, yyyy HH:mm',
                                            )}
                                            className="text-xs text-muted-foreground"
                                        >
                                            {formatDistanceToNowStrict(date, {
                                                addSuffix: true,
                                            })}
                                        </time>
                                    </div>
                                </li>
                            );
                        })}
                    </ul>
                )}
                <Link
                    href="/settings/audit"
                    className="mt-4 self-start rounded-sm text-sm font-medium underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                    View audit log
                </Link>
            </CardContent>
        </Card>
    );
}
