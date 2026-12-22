'use client';

import { format } from 'date-fns';
import {
    ArchiveRestore,
    ChevronRight,
    CircleCheck,
    Import,
    Link2,
    type LucideIcon,
    Pencil,
    Plus,
    RefreshCw,
    RotateCcw,
    Settings2,
    Sparkles,
    Trash2,
    Undo2,
    Unlink,
    Zap,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { AuditRecordLink } from '@/features/audit/components/audit-record-link';
import {
    AI_READ_VERB,
    type AuditEventLike,
    type AuditFieldChange,
    type AuditRecordLink as AuditRecordLinkTarget,
    type AuditReferences,
    type AuditSentence,
    formatAuditEvent,
    getAuditVerb,
    groupAuditEvents,
    summarizeAuditRequest,
} from '@/lib/audit-format';
import { cn } from '@/lib/utils';

type AuditEventListProps<T extends AuditEventLike> = {
    events?: T[];
    /** Names for ids in field values, from the audit API. */
    references?: AuditReferences;
    isLoading?: boolean;
    isError?: boolean;
    emptyMessage?: string;
    onRevertCustomerEvent?: (event: T, customerId: string) => void;
    revertingEventId?: string | null;
    /** Link record names to their records. Off inside a record's own history. */
    showRecordLinks?: boolean;
    hasMore?: boolean;
    isLoadingMore?: boolean;
    onLoadMore?: () => void;
};

const skeletonKeys = [
    'audit-event-skeleton-1',
    'audit-event-skeleton-2',
    'audit-event-skeleton-3',
    'audit-event-skeleton-4',
];

const MAX_CHANGES_SHOWN = 4;

const ACTION_ICONS: Record<string, LucideIcon> = {
    create: Plus,
    update: Pencil,
    delete: Trash2,
    restore: ArchiveRestore,
    purge: Trash2,
    import: Import,
    sync: RefreshCw,
    status_change: CircleCheck,
    link: Link2,
    unlink: Unlink,
    settings_update: Settings2,
    integration_event: Zap,
};

const isObject = (value: unknown): value is Record<string, unknown> =>
    !!value && typeof value === 'object' && !Array.isArray(value);

/** The customer a revertable event belongs to (customer and IBAN events). */
export const getAuditEventCustomerId = (event: AuditEventLike) => {
    if (event.resourceType === 'customer') {
        return event.resourceId;
    }

    if (
        event.resourceType === 'customer_iban' &&
        isObject(event.sourceMetadata) &&
        typeof event.sourceMetadata.customerId === 'string'
    ) {
        return event.sourceMetadata.customerId;
    }

    return null;
};

export const ActionIcon = ({ event }: { event: AuditEventLike }) => {
    const Icon = event.revertedFromEventId
        ? Undo2
        : getAuditVerb(event) === AI_READ_VERB
          ? Sparkles
          : (ACTION_ICONS[event.action] ?? Pencil);
    return (
        <span
            aria-hidden="true"
            className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground"
        >
            <Icon className="size-3.5" />
        </span>
    );
};

/** An event's sentence, with the record's name linked to the record. */
export const AuditSentenceText = ({
    sentence,
    link,
}: {
    sentence: AuditSentence;
    link: AuditRecordLinkTarget | null;
}) => {
    if (sentence.label) {
        return (
            <>
                {`${sentence.resource} ‘`}
                <AuditRecordLink link={link}>{sentence.label}</AuditRecordLink>
                {`’ ${sentence.predicate}`}
            </>
        );
    }
    if (link) {
        return (
            <>
                <AuditRecordLink link={link}>
                    {sentence.resource}
                </AuditRecordLink>
                {` ${sentence.predicate}`}
            </>
        );
    }
    return <>{sentence.text}</>;
};

const EventTime = ({ value }: { value: string | Date }) => {
    const date = new Date(value);
    return (
        <time
            dateTime={date.toISOString()}
            title={format(date, 'MMM d, yyyy HH:mm:ss')}
            className="shrink-0 text-xs tabular-nums text-muted-foreground"
        >
            {format(date, 'HH:mm')}
        </time>
    );
};

const EmptyValue = () => (
    <span className="text-muted-foreground">
        <span aria-hidden="true">—</span>
        <span className="sr-only">empty</span>
    </span>
);

const FieldChanges = ({ changes }: { changes: AuditFieldChange[] }) => {
    const [showAll, setShowAll] = useState(false);
    const shown = showAll ? changes : changes.slice(0, MAX_CHANGES_SHOWN);
    const hidden = changes.length - shown.length;

    return (
        <div className="space-y-1">
            <dl className="grid grid-cols-[minmax(0,7.5rem)_minmax(0,1fr)] gap-x-3 gap-y-1 text-xs">
                {shown.map((change) => (
                    <div key={change.field} className="contents">
                        <dt className="truncate text-muted-foreground">
                            {change.label}
                        </dt>
                        <dd className="min-w-0 break-words">
                            <span className="text-muted-foreground">
                                {change.before ?? <EmptyValue />}
                            </span>
                            <span
                                aria-hidden="true"
                                className="px-1.5 text-muted-foreground"
                            >
                                →
                            </span>
                            <span className="sr-only"> to </span>
                            {change.after ?? <EmptyValue />}
                        </dd>
                    </div>
                ))}
            </dl>
            {changes.length > MAX_CHANGES_SHOWN && (
                <button
                    type="button"
                    className="rounded-sm text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    onClick={() => setShowAll((value) => !value)}
                >
                    {showAll ? 'Show fewer' : `Show ${hidden} more`}
                </button>
            )}
        </div>
    );
};

const Details = ({ details }: { details: AuditFieldChange[] }) => (
    <p className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
        {details.map((detail) => (
            <span key={detail.field} className="min-w-0 break-words">
                {detail.label}:{' '}
                <span className="text-foreground">{detail.after}</span>
            </span>
        ))}
    </p>
);

type RowProps<T extends AuditEventLike> = {
    event: T;
    references?: AuditReferences;
    showRecordLinks: boolean;
    onRevertCustomerEvent?: (event: T, customerId: string) => void;
    revertingEventId?: string | null;
    /** Inside a request group: no icon, the group shows one. */
    nested?: boolean;
};

const AuditEventRow = <T extends AuditEventLike>({
    event,
    references,
    showRecordLinks,
    onRevertCustomerEvent,
    revertingEventId,
    nested,
}: RowProps<T>) => {
    const { sentence, changes, details, link } = formatAuditEvent(event, {
        references,
    });
    const recordLink = showRecordLinks ? link : null;
    const customerId = getAuditEventCustomerId(event);
    const canRevert =
        !!onRevertCustomerEvent &&
        !!customerId &&
        !event.revertedFromEventId &&
        (event.resourceType === 'customer' ||
            event.resourceType === 'customer_iban');

    return (
        <li className="flex gap-3 px-3 py-2.5">
            {!nested && <ActionIcon event={event} />}
            <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex items-start justify-between gap-3">
                    <p className="min-w-0 break-words text-sm">
                        <AuditSentenceText
                            sentence={sentence}
                            link={recordLink}
                        />
                    </p>
                    <EventTime value={event.createdAt} />
                </div>
                {details.length > 0 && <Details details={details} />}
                {changes.length > 0 && <FieldChanges changes={changes} />}
                {canRevert && (
                    <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={revertingEventId === event.id}
                        onClick={() => onRevertCustomerEvent(event, customerId)}
                    >
                        <RotateCcw className="mr-2 size-4" />
                        Revert
                    </Button>
                )}
            </div>
        </li>
    );
};

const AuditRequestRow = <T extends AuditEventLike>({
    events,
    more,
    ...rowProps
}: Omit<RowProps<T>, 'event' | 'nested'> & {
    events: T[];
    /** The request may have more events on the next page. */
    more: boolean;
}) => {
    const [open, setOpen] = useState(false);
    const [first] = events;

    return (
        <li className="flex gap-3 px-3 py-2.5">
            <ActionIcon event={first} />
            <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex items-start justify-between gap-3">
                    <p className="min-w-0 break-words text-sm">
                        {summarizeAuditRequest(events, { more })}
                    </p>
                    <EventTime value={first.createdAt} />
                </div>
                <button
                    type="button"
                    aria-expanded={open}
                    className="inline-flex items-center gap-1 rounded-sm text-xs text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    onClick={() => setOpen((value) => !value)}
                >
                    <ChevronRight
                        aria-hidden="true"
                        className={cn(
                            'size-3.5 transition-transform',
                            open && 'rotate-90',
                        )}
                    />
                    {open ? 'Hide' : 'Show'} {events.length}
                    {more && '+'} changes
                </button>
                {open && (
                    <ul className="divide-y rounded-md border">
                        {events.map((event) => (
                            <AuditEventRow
                                key={event.id}
                                event={event}
                                nested
                                {...rowProps}
                            />
                        ))}
                    </ul>
                )}
            </div>
        </li>
    );
};

/**
 * Audit events as sentences, grouped by day and by request, with field
 * changes in human terms and links to the records.
 */
export const AuditEventList = <T extends AuditEventLike>({
    events,
    references,
    isLoading,
    isError,
    emptyMessage = 'No audit events found.',
    onRevertCustomerEvent,
    revertingEventId,
    showRecordLinks = true,
    hasMore,
    isLoadingMore,
    onLoadMore,
}: AuditEventListProps<T>) => {
    const days = useMemo(() => groupAuditEvents(events ?? []), [events]);

    if (isLoading) {
        return (
            <div className="space-y-2">
                {skeletonKeys.map((key) => (
                    <div
                        key={key}
                        className="h-16 animate-pulse rounded-md border bg-muted/30"
                    />
                ))}
            </div>
        );
    }

    if (isError) {
        return (
            <div className="rounded-md border border-destructive/30 p-4 text-sm text-destructive">
                Failed to load audit history.
            </div>
        );
    }

    if (days.length === 0 && !hasMore) {
        return (
            <div className="rounded-md border p-4 text-sm text-muted-foreground">
                {emptyMessage}
            </div>
        );
    }

    // Events come newest first, so only the last request can go on.
    const lastRequest = hasMore ? days.at(-1)?.requests.at(-1) : undefined;
    const rowProps = {
        references,
        showRecordLinks,
        onRevertCustomerEvent,
        revertingEventId,
    };

    return (
        <div className="space-y-5">
            {days.map((day) => (
                <section
                    key={day.key}
                    aria-labelledby={`audit-day-${day.key}`}
                    className="space-y-2"
                >
                    <h3
                        id={`audit-day-${day.key}`}
                        className="text-xs font-medium uppercase tracking-wide text-muted-foreground"
                    >
                        {day.label}
                    </h3>
                    <ul className="divide-y rounded-md border">
                        {day.requests.map((request) =>
                            request.events.length === 1 ? (
                                <AuditEventRow
                                    key={request.key}
                                    event={request.events[0]}
                                    {...rowProps}
                                />
                            ) : (
                                <AuditRequestRow
                                    key={request.key}
                                    events={request.events}
                                    more={request === lastRequest}
                                    {...rowProps}
                                />
                            ),
                        )}
                    </ul>
                </section>
            ))}
            {hasMore && onLoadMore && (
                <div className="flex justify-center">
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={isLoadingMore}
                        onClick={onLoadMore}
                    >
                        {isLoadingMore ? 'Loading…' : 'Load more'}
                    </Button>
                </div>
            )}
        </div>
    );
};
