'use client';

import {
    ChevronRight,
    CircleCheck,
    FilePen,
    FileWarning,
    type LucideIcon,
    TriangleAlert,
    UserX,
} from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { preservedQuery } from '@/components/shell/nav-routing';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useGetAttentionCounts } from '@/features/transactions/api/use-get-attention-counts';
import type { NeedsAttentionWidgetConfig } from '@/lib/widgets/types';

interface NeedsAttentionWidgetProps {
    config: NeedsAttentionWidgetConfig;
}

type Row = {
    key: string;
    label: string;
    count: number;
    icon: LucideIcon;
    /** The Transactions list filter this count matches. */
    filter: Record<string, string>;
};

/**
 * Transactions in the period that want a look: payees with no customer,
 * missing documents and drafts. Each count opens the Transactions list
 * filtered to exactly those rows.
 */
export function NeedsAttentionWidget(_props: NeedsAttentionWidgetProps) {
    const { data, isLoading, isError } = useGetAttentionCounts();
    const searchParams = useSearchParams();

    const hrefFor = (filter: Record<string, string>) =>
        `/transactions?${new URLSearchParams({
            ...preservedQuery(searchParams),
            ...filter,
        }).toString()}`;

    const rows: Row[] = data
        ? [
              {
                  key: 'customer',
                  label: 'Customer not linked',
                  count: data.unlinkedPayees,
                  icon: UserX,
                  filter: { attention: 'customer' },
              },
              {
                  key: 'documents',
                  label: 'Missing documents',
                  count: data.missingDocuments,
                  icon: FileWarning,
                  filter: { attention: 'documents' },
              },
              {
                  key: 'drafts',
                  label: 'Drafts',
                  count: data.drafts,
                  icon: FilePen,
                  filter: { status: 'draft' },
              },
              // Only when there are any: closed accounts, unusual entries…
              ...(data.other > 0
                  ? [
                        {
                            key: 'other',
                            label: 'Other warnings',
                            count: data.other,
                            icon: TriangleAlert,
                            filter: { attention: 'other' },
                        },
                    ]
                  : []),
          ]
        : [];

    return (
        <Card className="flex h-full flex-col">
            <CardHeader>
                <CardTitle>Needs attention</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-1 flex-col">
                {isLoading ? (
                    <div className="space-y-3" aria-busy="true">
                        <Skeleton className="h-10 w-full" />
                        <Skeleton className="h-10 w-full" />
                        <Skeleton className="h-10 w-full" />
                        <span className="sr-only">Loading</span>
                    </div>
                ) : isError || !data ? (
                    <p className="text-sm text-muted-foreground">
                        Couldn’t load the counts. Try again later.
                    </p>
                ) : data.total === 0 ? (
                    <div className="flex flex-1 flex-col items-center justify-center gap-2 py-6 text-center">
                        <CircleCheck
                            aria-hidden="true"
                            className="size-8 text-positive"
                        />
                        <p className="font-medium">All caught up</p>
                        <p className="text-sm text-muted-foreground">
                            Nothing in this period needs a look.
                        </p>
                    </div>
                ) : (
                    <>
                        <ul className="-mx-2 flex-1 space-y-0.5">
                            {rows.map((row) => (
                                <li key={row.key}>
                                    <Link
                                        href={hrefFor(row.filter)}
                                        aria-label={`${row.label}: ${row.count}`}
                                        className="flex min-h-10 items-center gap-3 rounded-md px-2 py-2 text-sm transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                    >
                                        <row.icon
                                            aria-hidden="true"
                                            className={
                                                row.count > 0
                                                    ? 'size-4 shrink-0 text-warning'
                                                    : 'size-4 shrink-0 text-muted-foreground'
                                            }
                                        />
                                        <span className="min-w-0 flex-1">
                                            {row.label}
                                        </span>
                                        <span
                                            className={
                                                row.count > 0
                                                    ? 'font-semibold tabular-nums'
                                                    : 'tabular-nums text-muted-foreground'
                                            }
                                        >
                                            {row.count}
                                        </span>
                                        <ChevronRight
                                            aria-hidden="true"
                                            className="size-4 shrink-0 text-muted-foreground"
                                        />
                                    </Link>
                                </li>
                            ))}
                        </ul>
                        <Link
                            href={hrefFor({ attention: '1' })}
                            className="mt-3 self-start rounded-sm text-sm font-medium underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                            Review all {data.total}
                        </Link>
                    </>
                )}
            </CardContent>
        </Card>
    );
}
