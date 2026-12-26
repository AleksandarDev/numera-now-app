'use client';

import type { ColumnDef, ColumnFiltersState } from '@tanstack/react-table';
import { format } from 'date-fns';
import { CalendarRange, Download, Search } from 'lucide-react';
import Link from 'next/link';
import { use, useMemo, useState } from 'react';
import { Amount } from '@/components/amount';
import { CardSkeleton } from '@/components/card-skeleton';
import { DataTable } from '@/components/data-table';
import { DataTableSearch } from '@/components/data-table-search';
import { DateFilter } from '@/components/date-filter';
import { EmptyState } from '@/components/empty-state';
import { PageHeader, PageShell } from '@/components/shell/page-shell';
import { StatusBadge } from '@/components/status-badge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
    type AccountLedgerEntry,
    type AccountLedgerMonth,
    useGetAccountLedger,
} from '@/features/accounts/api/use-get-account-ledger';
import { downloadLedgerCsv } from '@/features/accounts/export-ledger';
import { useOpenTransaction } from '@/features/transactions/hooks/use-open-transaction';
import { ACCOUNT_CLASS_LABELS } from '@/lib/accounting';
import { formatDayLong, formatPeriodLabel } from '@/lib/period';
import { toDisplayDate } from '@/lib/transaction-date';
import { toTransactionStatus } from '@/lib/transaction-status';
import { cn } from '@/lib/utils';

const SEARCH_COLUMN = 'description';

type Props = {
    params: Promise<{
        id: string;
    }>;
};

/** `2025-03` → `March 2025` */
const formatMonth = (month: string) => {
    const [year, monthIndex] = month.split('-').map(Number);
    return format(new Date(year, monthIndex - 1, 1), 'MMMM yyyy');
};

const formatEntryDate = (date: string) =>
    format(toDisplayDate(date), 'dd.MM.yyyy');

const entryName = (entry: AccountLedgerEntry) =>
    entry.customerName || entry.payee;

function CounterAccount({ entry }: { entry: AccountLedgerEntry }) {
    const account = entry.counterAccount;
    if (!account) {
        return <span className="text-sm text-muted-foreground">—</span>;
    }
    return (
        <Link
            href={`/accounts/${account.id}`}
            title={`Open the ${account.name} ledger`}
            className="inline-flex max-w-56 items-baseline gap-1.5 rounded-sm text-sm hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
            {account.code && (
                <span className="shrink-0 font-mono text-xs text-muted-foreground">
                    {account.code}
                </span>
            )}
            <span className="truncate">{account.name}</span>
        </Link>
    );
}

const postingAmount = (value: number) =>
    value > 0 ? <Amount value={value} tone="none" className="text-sm" /> : null;

const columns: ColumnDef<AccountLedgerEntry>[] = [
    {
        accessorKey: 'date',
        header: 'Date',
        // The rows arrive in ledger order, so sort by that order: entries on
        // the same day keep their place, and newest-first is a plain reverse.
        sortingFn: (a, b) => a.index - b.index,
        sortDescFirst: true,
        enableHiding: false,
        cell: ({ row }) => formatEntryDate(row.original.date),
        meta: { cellClassName: 'whitespace-nowrap text-sm tabular-nums' },
    },
    {
        id: SEARCH_COLUMN,
        header: 'Description',
        // What the search looks through.
        accessorFn: (entry) =>
            [
                entry.customerName,
                entry.payee,
                entry.notes,
                entry.counterAccount?.code,
                entry.counterAccount?.name,
            ]
                .filter(Boolean)
                .join(' '),
        filterFn: 'includesString',
        enableSorting: false,
        enableHiding: false,
        cell: ({ row }) => {
            const entry = row.original;
            const name = entryName(entry);
            return (
                <div className="min-w-40 max-w-md text-sm">
                    <p className="truncate font-medium">
                        {name || (
                            <span className="font-normal text-muted-foreground">
                                No customer
                            </span>
                        )}
                    </p>
                    {entry.notes && (
                        <p className="truncate text-xs text-muted-foreground">
                            {entry.notes}
                        </p>
                    )}
                </div>
            );
        },
    },
    {
        id: 'counterAccount',
        header: 'Counter-account',
        accessorFn: (entry) => entry.counterAccount?.name ?? '',
        enableSorting: false,
        cell: ({ row }) => <CounterAccount entry={row.original} />,
    },
    {
        accessorKey: 'status',
        header: 'Status',
        enableSorting: false,
        cell: ({ row }) => (
            <StatusBadge status={toTransactionStatus(row.original.status)} />
        ),
    },
    {
        accessorKey: 'debit',
        header: 'Debit',
        enableSorting: false,
        cell: ({ row }) => postingAmount(row.original.debit),
        meta: { align: 'right' },
    },
    {
        accessorKey: 'credit',
        header: 'Credit',
        enableSorting: false,
        cell: ({ row }) => postingAmount(row.original.credit),
        meta: { align: 'right' },
    },
    {
        accessorKey: 'balance',
        header: 'Balance',
        enableSorting: false,
        enableHiding: false,
        cell: ({ row }) => (
            <Amount
                value={row.original.balance}
                tone="negative"
                className="text-sm font-medium"
            />
        ),
        meta: { align: 'right' },
    },
];

/** An entry in the mobile list: who, when, the other account, the amounts. */
function LedgerCard({ entry }: { entry: AccountLedgerEntry }) {
    const name = entryName(entry);
    const counter = entry.counterAccount;
    return (
        <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
                <p className="truncate font-medium">
                    {name || (
                        <span className="font-normal text-muted-foreground">
                            No customer
                        </span>
                    )}
                </p>
                <p className="truncate text-sm text-muted-foreground">
                    {formatEntryDate(entry.date)}
                    {counter &&
                        ` · ${counter.code ? `${counter.code} ` : ''}${counter.name}`}
                </p>
                <div className="flex min-w-0 items-center gap-2">
                    <StatusBadge status={toTransactionStatus(entry.status)} />
                    {entry.notes && (
                        <span className="truncate text-xs text-muted-foreground">
                            {entry.notes}
                        </span>
                    )}
                </div>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-1 text-sm">
                {entry.debit > 0 && (
                    <span>
                        <span className="text-xs text-muted-foreground">
                            Debit{' '}
                        </span>
                        <Amount value={entry.debit} tone="none" />
                    </span>
                )}
                {entry.credit > 0 && (
                    <span>
                        <span className="text-xs text-muted-foreground">
                            Credit{' '}
                        </span>
                        <Amount value={entry.credit} tone="none" />
                    </span>
                )}
                <span className="text-muted-foreground">
                    <span className="text-xs">Balance </span>
                    <Amount
                        value={entry.balance}
                        tone="negative"
                        className="font-medium"
                    />
                </span>
            </div>
        </div>
    );
}

function Figure({
    label,
    value,
    strong = false,
}: {
    label: string;
    value: number;
    strong?: boolean;
}) {
    return (
        <div className="flex items-baseline gap-1">
            <dt>{label}</dt>
            <dd className={cn('text-foreground', strong && 'font-medium')}>
                <Amount value={value} tone="negative" />
            </dd>
        </div>
    );
}

/** A month's heading: the balance it opened and closed at, and its totals. */
function MonthHeader({
    month,
    summary,
}: {
    month: string;
    summary: AccountLedgerMonth | undefined;
}) {
    return (
        <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
            <span className="font-medium text-foreground">
                {formatMonth(month)}
            </span>
            {summary && (
                <dl className="flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-muted-foreground">
                    <Figure label="Opening" value={summary.opening} />
                    <Figure label="Debits" value={summary.debit} />
                    <Figure label="Credits" value={summary.credit} />
                    <Figure label="Closing" value={summary.closing} strong />
                </dl>
            )}
        </div>
    );
}

export default function AccountLedgerPage({ params }: Props) {
    const { id } = use(params);
    const { onOpen } = useOpenTransaction();
    const ledgerQuery = useGetAccountLedger(id);
    const [columnFilters, setColumnFilters] = useState<ColumnFiltersState>([]);

    const ledger = ledgerQuery.data;
    const monthsByKey = useMemo(
        () => new Map(ledger?.months.map((month) => [month.month, month])),
        [ledger?.months],
    );

    if (ledgerQuery.isLoading) {
        return (
            <PageShell>
                <CardSkeleton rows={8} />
            </PageShell>
        );
    }

    if (!ledger) {
        return (
            <PageShell>
                <PageHeader
                    back={{ href: '/accounts', label: 'Accounts' }}
                    title="Account not found"
                />
            </PageShell>
        );
    }

    const { account } = ledger;
    const isSearching = columnFilters.length > 0;
    const balanceLabel = ledger.to
        ? `Balance on ${formatDayLong(ledger.to)}`
        : 'Balance';
    const periodLabel =
        ledger.from && ledger.to
            ? formatPeriodLabel({ from: ledger.from, to: ledger.to })
            : 'All time';

    return (
        <PageShell>
            <PageHeader
                back={{ href: '/accounts', label: 'Accounts' }}
                title={account.name}
                description={
                    <div className="flex flex-wrap items-center gap-2">
                        <span>General ledger</span>
                        {account.code && (
                            <Badge variant="neutral" className="font-mono">
                                {account.code}
                            </Badge>
                        )}
                        {account.accountClass && (
                            <Badge variant="info">
                                {ACCOUNT_CLASS_LABELS[account.accountClass]}
                            </Badge>
                        )}
                    </div>
                }
                period={<DateFilter />}
                actions={
                    <Button
                        variant="outline"
                        size="sm"
                        className="h-10"
                        onClick={() => downloadLedgerCsv(ledger)}
                    >
                        <Download aria-hidden="true" className="size-4" />
                        Export CSV
                    </Button>
                }
            />

            <section
                aria-labelledby="ledger-balance"
                className="rounded-lg border bg-card p-4 text-card-foreground shadow-sm"
            >
                <h2
                    id="ledger-balance"
                    className="text-sm text-muted-foreground"
                >
                    {balanceLabel}
                </h2>
                <p className="mt-1 text-3xl font-semibold tracking-tight">
                    <Amount value={ledger.closingBalance} tone="negative" />
                </p>
                <dl className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted-foreground">
                    <div className="flex items-baseline gap-1">
                        <dt className="sr-only">Period</dt>
                        <dd className="text-foreground">{periodLabel}</dd>
                    </div>
                    <Figure label="Opening" value={ledger.openingBalance} />
                    <Figure label="Debits" value={ledger.debit} />
                    <Figure label="Credits" value={ledger.credit} />
                </dl>
            </section>

            <Card>
                <CardContent className="pt-2">
                    <DataTable
                        columns={columns}
                        data={ledger.entries}
                        getRowId={(entry) => entry.id}
                        onRowClick={(row) => onOpen(row.original.id)}
                        renderCard={(row) => (
                            <LedgerCard entry={row.original} />
                        )}
                        getGroupKey={(entry) => entry.month}
                        renderGroupHeader={(month) => (
                            <MonthHeader
                                month={month}
                                summary={monthsByKey.get(month)}
                            />
                        )}
                        busy={
                            ledgerQuery.isFetching &&
                            ledgerQuery.isPlaceholderData
                        }
                        paginationKey="ledger"
                        defaultPageSize={100}
                        pageResetKey={`${ledger.from}|${ledger.to}`}
                        columnFilters={columnFilters}
                        onColumnFiltersChange={setColumnFilters}
                        toolbar={
                            <DataTableSearch
                                filterKey={SEARCH_COLUMN}
                                placeholder="Search entries..."
                                columnFilters={columnFilters}
                                onColumnFiltersChange={setColumnFilters}
                                className="w-full md:w-[260px]"
                            />
                        }
                        emptyState={
                            isSearching ? (
                                <EmptyState
                                    icon={Search}
                                    title="No matching entries"
                                    description="Try a different search."
                                />
                            ) : (
                                <EmptyState
                                    icon={CalendarRange}
                                    title="No entries in this period"
                                    description="Nothing was posted to this account in the period. Pick another period to see its activity."
                                />
                            )
                        }
                    />
                </CardContent>
            </Card>
        </PageShell>
    );
}
