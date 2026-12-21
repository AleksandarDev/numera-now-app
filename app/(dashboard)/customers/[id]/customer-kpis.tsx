'use client';

import type { ReactNode } from 'react';
import { Amount } from '@/components/amount';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useGetCustomerSummary } from '@/features/customers/api/use-get-customer-summary';
import { usePeriod } from '@/features/period/use-period';
import { formatDayLong } from '@/lib/period';

function Stat({
    label,
    value,
    allTime,
    isLoading,
}: {
    label: string;
    value: ReactNode;
    allTime: ReactNode;
    isLoading: boolean;
}) {
    return (
        <Card>
            <CardContent className="space-y-1 p-4">
                <p className="text-sm text-muted-foreground">{label}</p>
                {isLoading ? (
                    <>
                        <Skeleton className="h-7 w-24" />
                        <Skeleton className="h-4 w-20" />
                    </>
                ) : (
                    <>
                        <p className="truncate text-lg font-semibold tabular-nums sm:text-2xl">
                            {value}
                        </p>
                        <p className="truncate text-xs text-muted-foreground">
                            All time {allTime}
                        </p>
                    </>
                )}
            </CardContent>
        </Card>
    );
}

/** Income, expenses, net and count for the period, each with its all-time total. */
export function CustomerKpis({ customerId }: { customerId: string }) {
    const period = usePeriod();
    const summaryQuery = useGetCustomerSummary(customerId);
    const summary = summaryQuery.data;
    const isLoading = summaryQuery.isLoading;

    if (summaryQuery.isError) {
        return (
            <p className="text-sm text-muted-foreground">
                Couldn’t load this customer’s totals.
            </p>
        );
    }

    const notes = [
        period.label,
        summary?.firstDate && summary.lastDate
            ? `First transaction ${formatDayLong(summary.firstDate)}, latest ${formatDayLong(summary.lastDate)}`
            : null,
        'Drafts aren’t counted in income or expenses',
    ].filter(Boolean);

    return (
        <section aria-label="Totals" className="space-y-2">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <Stat
                    label="Income"
                    isLoading={isLoading}
                    value={
                        <Amount
                            value={summary?.period.income ?? 0}
                            tone="none"
                        />
                    }
                    allTime={
                        <Amount
                            value={summary?.allTime.income ?? 0}
                            tone="none"
                        />
                    }
                />
                <Stat
                    label="Expenses"
                    isLoading={isLoading}
                    value={
                        <Amount
                            value={summary?.period.expenses ?? 0}
                            tone="none"
                        />
                    }
                    allTime={
                        <Amount
                            value={summary?.allTime.expenses ?? 0}
                            tone="none"
                        />
                    }
                />
                <Stat
                    label="Net"
                    isLoading={isLoading}
                    value={<Amount value={summary?.period.net ?? 0} />}
                    allTime={
                        <Amount value={summary?.allTime.net ?? 0} tone="none" />
                    }
                />
                <Stat
                    label="Transactions"
                    isLoading={isLoading}
                    value={summary?.period.transactionCount ?? 0}
                    allTime={summary?.allTime.transactionCount ?? 0}
                />
            </div>
            {!isLoading && (
                <p className="text-xs text-muted-foreground">
                    {notes.join(' · ')}
                </p>
            )}
        </section>
    );
}
