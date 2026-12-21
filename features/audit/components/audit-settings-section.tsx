'use client';

import { endOfDay, startOfDay } from 'date-fns';
import { ChevronDown } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import type { AuditEvent } from '@/features/audit/api/use-get-audit-events';
import { useGetAuditEvents } from '@/features/audit/api/use-get-audit-events';
import { useRevertCustomerAuditEvent } from '@/features/audit/api/use-revert-customer-audit-event';
import {
    type AuditDateRange,
    AuditDateRangeFilter,
} from '@/features/audit/components/audit-date-range-filter';
import { AuditEventList } from '@/features/audit/components/audit-event-list';
import { AuditTrash } from '@/features/audit/components/audit-trash';
import { useConfirm } from '@/hooks/use-confirm';
import {
    AUDIT_ACTION_FILTERS,
    AUDIT_RESOURCE_FILTERS,
    describeAuditResource,
} from '@/lib/audit-format';
import { AUDIT_EVENT_PAGE_SIZE } from '@/lib/audit-query';
import { cn } from '@/lib/utils';

export function AuditSettingsSection() {
    const [resourceType, setResourceType] = useState('all');
    const [action, setAction] = useState('all');
    const [dateRange, setDateRange] = useState<AuditDateRange>(null);
    const [showMoreFilters, setShowMoreFilters] = useState(false);
    const [resourceId, setResourceId] = useState('');
    const [source, setSource] = useState('');
    const [revertingEventId, setRevertingEventId] = useState<string | null>(
        null,
    );

    const filters = useMemo(
        () => ({
            resourceType: resourceType === 'all' ? undefined : resourceType,
            action: action === 'all' ? undefined : action,
            // Local days, sent as instants so the server needn't know the
            // time zone.
            from: dateRange
                ? startOfDay(dateRange.from).toISOString()
                : undefined,
            to: dateRange ? endOfDay(dateRange.to).toISOString() : undefined,
            resourceId: resourceId.trim() || undefined,
            source: source.trim() || undefined,
            limit: AUDIT_EVENT_PAGE_SIZE,
        }),
        [action, dateRange, resourceId, resourceType, source],
    );

    const auditEventsQuery = useGetAuditEvents(filters);
    const revertCustomerAuditEvent = useRevertCustomerAuditEvent();
    const [ConfirmRevertDialog, confirmRevert] = useConfirm(
        'Revert this change?',
        'The customer goes back to how it was before this change. The revert is recorded in the audit log.',
        { confirmLabel: 'Revert' },
    );

    const handleRevertCustomerEvent = async (
        event: AuditEvent,
        customerId: string,
    ) => {
        if (!(await confirmRevert())) {
            return;
        }

        setRevertingEventId(event.id);
        try {
            await revertCustomerAuditEvent.mutateAsync({
                customerId,
                auditEventId: event.id,
                reason: 'Reverted from audit log',
            });
        } finally {
            setRevertingEventId(null);
        }
    };

    const hasMoreFilterValues = Boolean(resourceId.trim() || source.trim());

    return (
        <Card>
            <ConfirmRevertDialog />
            <CardContent className="pt-6">
                <Tabs defaultValue="log" className="space-y-6">
                    <TabsList>
                        <TabsTrigger value="log">Log</TabsTrigger>
                        <TabsTrigger value="trash">Trash</TabsTrigger>
                    </TabsList>

                    <TabsContent value="log" className="space-y-4">
                        <div className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-3">
                            <div className="space-y-1.5">
                                <Label htmlFor="audit-resource-type">
                                    Record
                                </Label>
                                <Select
                                    value={resourceType}
                                    onValueChange={(value) =>
                                        setResourceType(value || 'all')
                                    }
                                >
                                    <SelectTrigger id="audit-resource-type">
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="all">
                                            All records
                                        </SelectItem>
                                        {AUDIT_RESOURCE_FILTERS.map((type) => (
                                            <SelectItem key={type} value={type}>
                                                {
                                                    describeAuditResource(type)
                                                        .name
                                                }
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </div>
                            <div className="space-y-1.5">
                                <Label htmlFor="audit-action">Action</Label>
                                <Select
                                    value={action}
                                    onValueChange={(value) =>
                                        setAction(value || 'all')
                                    }
                                >
                                    <SelectTrigger id="audit-action">
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="all">
                                            All actions
                                        </SelectItem>
                                        {AUDIT_ACTION_FILTERS.map((item) => (
                                            <SelectItem
                                                key={item.value}
                                                value={item.value}
                                            >
                                                {item.label}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </div>
                            <div className="space-y-1.5 sm:col-span-2 2xl:col-span-1">
                                <Label htmlFor="audit-date-range">Dates</Label>
                                <AuditDateRangeFilter
                                    id="audit-date-range"
                                    value={dateRange}
                                    onChange={setDateRange}
                                />
                            </div>
                        </div>

                        <div className="space-y-3">
                            <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className="-ml-2 h-8 px-2 text-muted-foreground"
                                aria-expanded={showMoreFilters}
                                aria-controls="audit-more-filters"
                                onClick={() =>
                                    setShowMoreFilters((value) => !value)
                                }
                            >
                                <ChevronDown
                                    aria-hidden="true"
                                    className={cn(
                                        'mr-1 size-4 transition-transform',
                                        !showMoreFilters && '-rotate-90',
                                    )}
                                />
                                More filters
                                {hasMoreFilterValues && !showMoreFilters
                                    ? ' (on)'
                                    : ''}
                            </Button>
                            {showMoreFilters && (
                                <div
                                    id="audit-more-filters"
                                    className="grid gap-3 sm:grid-cols-2"
                                >
                                    <div className="space-y-1.5">
                                        <Label htmlFor="audit-resource-id">
                                            Record ID
                                        </Label>
                                        <Input
                                            id="audit-resource-id"
                                            value={resourceId}
                                            onChange={(event) =>
                                                setResourceId(
                                                    event.target.value,
                                                )
                                            }
                                        />
                                    </div>
                                    <div className="space-y-1.5">
                                        <Label htmlFor="audit-source">
                                            Source
                                        </Label>
                                        <Input
                                            id="audit-source"
                                            placeholder="e.g. mcp, stripe_webhook"
                                            value={source}
                                            onChange={(event) =>
                                                setSource(event.target.value)
                                            }
                                        />
                                    </div>
                                </div>
                            )}
                        </div>

                        <AuditEventList
                            events={auditEventsQuery.data?.events}
                            references={auditEventsQuery.data?.references}
                            isLoading={auditEventsQuery.isLoading}
                            isError={auditEventsQuery.isError}
                            onRevertCustomerEvent={handleRevertCustomerEvent}
                            revertingEventId={revertingEventId}
                            hasMore={auditEventsQuery.hasNextPage}
                            isLoadingMore={auditEventsQuery.isFetchingNextPage}
                            onLoadMore={() => auditEventsQuery.fetchNextPage()}
                        />
                    </TabsContent>

                    <TabsContent value="trash">
                        <AuditTrash />
                    </TabsContent>
                </Tabs>
            </CardContent>
        </Card>
    );
}
