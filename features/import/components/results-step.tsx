'use client';

import type { ColumnDef } from '@tanstack/react-table';
import { ArrowRight, Paperclip, RotateCcw } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useMemo } from 'react';
import { Amount } from '@/components/amount';
import { DataTable } from '@/components/data-table';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { usePeriod } from '@/features/period/use-period';
import { useOpenTransaction } from '@/features/transactions/hooks/use-open-transaction';
import type { ImportRow } from '@/lib/import/types';
import { convertAmountFromMiliunits } from '@/lib/utils';
import type { CommitResult } from '../api/use-commit-import';
import { formatDay } from './review-step';

type Outcome = CommitResult['outcome'] | 'skipped';

type ResultRow = {
    row: ImportRow;
    outcome: Outcome;
    transactionId?: string;
    message?: string;
    documentsUploaded: number;
};

const OUTCOMES: Record<
    Outcome,
    { label: string; variant: 'positive' | 'info' | 'neutral' | 'destructive' }
> = {
    created: { label: 'Created', variant: 'positive' },
    updated: { label: 'Updated', variant: 'info' },
    skipped: { label: 'Skipped', variant: 'neutral' },
    failed: { label: 'Failed', variant: 'destructive' },
};

const ORDER: Outcome[] = ['failed', 'created', 'updated', 'skipped'];

function OpenButton({ id }: { id?: string }) {
    const { onOpen } = useOpenTransaction();
    if (!id) return null;
    return (
        <Button size="xs" variant="outline" onClick={() => onOpen(id)}>
            Open
        </Button>
    );
}

const columns: ColumnDef<ResultRow>[] = [
    {
        id: 'outcome',
        header: 'Result',
        cell: ({ row }) => {
            const outcome = OUTCOMES[row.original.outcome];
            return <Badge variant={outcome.variant}>{outcome.label}</Badge>;
        },
    },
    {
        id: 'date',
        header: 'Date',
        cell: ({ row }) => (
            <span className="whitespace-nowrap tabular-nums">
                {row.original.row.date ? formatDay(row.original.row.date) : '—'}
            </span>
        ),
    },
    {
        id: 'payee',
        header: 'Payee',
        cell: ({ row }) => (
            <div className="min-w-0 max-w-80 space-y-0.5">
                <p className="truncate">{row.original.row.payee || '—'}</p>
                {row.original.message && (
                    <p
                        className={
                            row.original.outcome === 'failed'
                                ? 'text-xs text-destructive'
                                : 'text-xs text-muted-foreground'
                        }
                    >
                        {row.original.message}
                    </p>
                )}
                {row.original.documentsUploaded > 0 && (
                    <p className="flex items-center gap-1 text-xs text-muted-foreground">
                        <Paperclip aria-hidden="true" className="size-3" />
                        {row.original.documentsUploaded === 1
                            ? '1 file attached'
                            : `${row.original.documentsUploaded} files attached`}
                    </p>
                )}
            </div>
        ),
    },
    {
        id: 'amount',
        header: () => <span className="block text-right">Amount</span>,
        cell: ({ row }) =>
            row.original.row.amount === null ? null : (
                <Amount
                    className="block text-right"
                    value={convertAmountFromMiliunits(row.original.row.amount)}
                    showPlus
                />
            ),
    },
    {
        id: 'open',
        header: () => <span className="sr-only">Open</span>,
        cell: ({ row }) => (
            <div className="text-right">
                <OpenButton id={row.original.transactionId} />
            </div>
        ),
    },
];

export function ResultsStep({
    rows,
    results,
    onRestart,
}: {
    rows: ImportRow[];
    results: CommitResult[];
    onRestart: () => void;
}) {
    const router = useRouter();
    const period = usePeriod();
    const { onOpen } = useOpenTransaction();

    const resultRows = useMemo<ResultRow[]>(() => {
        const byKey = new Map(results.map((result) => [result.key, result]));
        return rows
            .map((row) => {
                const result = byKey.get(row.key);
                return result
                    ? {
                          row,
                          outcome: result.outcome,
                          transactionId: result.transactionId,
                          message: result.error,
                          documentsUploaded: result.documentsUploaded,
                      }
                    : {
                          row,
                          outcome: 'skipped' as const,
                          message: row.errors[0],
                          documentsUploaded: 0,
                      };
            })
            .sort(
                (a, b) => ORDER.indexOf(a.outcome) - ORDER.indexOf(b.outcome),
            );
    }, [rows, results]);

    const counts = useMemo(() => {
        const result: Record<Outcome, number> = {
            created: 0,
            updated: 0,
            skipped: 0,
            failed: 0,
        };
        for (const item of resultRows) result[item.outcome] += 1;
        return result;
    }, [resultRows]);

    const importedDays = resultRows
        .filter((item) => item.transactionId && item.row.date)
        .map((item) => item.row.date as string)
        .sort();

    const viewInTransactions = () => {
        const from = importedDays[0];
        const to = importedDays[importedDays.length - 1];
        period.setRange(from, to);
        router.push(`/transactions?from=${from}&to=${to}`);
    };

    return (
        <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                {(['created', 'updated', 'skipped', 'failed'] as const).map(
                    (outcome) => (
                        <Card key={outcome}>
                            <CardContent className="space-y-1 p-4">
                                <p className="text-sm text-muted-foreground">
                                    {OUTCOMES[outcome].label}
                                </p>
                                <p
                                    className={
                                        outcome === 'failed' &&
                                        counts.failed > 0
                                            ? 'text-2xl font-semibold tabular-nums text-destructive'
                                            : 'text-2xl font-semibold tabular-nums'
                                    }
                                >
                                    {counts[outcome]}
                                </p>
                            </CardContent>
                        </Card>
                    ),
                )}
            </div>

            <DataTable
                columns={columns}
                data={resultRows}
                getRowId={(item) => item.row.key}
                paginationKey="imported"
                canClickRow={(item) => !!item.transactionId}
                onRowClick={(row) => {
                    if (row.original.transactionId) {
                        onOpen(row.original.transactionId);
                    }
                }}
                renderCard={(row) => (
                    <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 space-y-1">
                            <Badge
                                variant={OUTCOMES[row.original.outcome].variant}
                            >
                                {OUTCOMES[row.original.outcome].label}
                            </Badge>
                            <p className="truncate font-medium">
                                {row.original.row.payee || '—'}
                            </p>
                            <p className="text-sm text-muted-foreground tabular-nums">
                                {row.original.row.date
                                    ? formatDay(row.original.row.date)
                                    : 'No date'}
                            </p>
                            {row.original.message && (
                                <p className="text-xs text-muted-foreground">
                                    {row.original.message}
                                </p>
                            )}
                        </div>
                        <div className="flex flex-col items-end gap-2">
                            {row.original.row.amount !== null && (
                                <Amount
                                    value={convertAmountFromMiliunits(
                                        row.original.row.amount,
                                    )}
                                    showPlus
                                />
                            )}
                            <OpenButton id={row.original.transactionId} />
                        </div>
                    </div>
                )}
            />

            <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-between">
                <Button variant="ghost" onClick={onRestart}>
                    <RotateCcw aria-hidden="true" className="mr-2 size-4" />
                    Import another file
                </Button>
                {importedDays.length > 0 && (
                    <Button onClick={viewInTransactions}>
                        View in Transactions
                        <ArrowRight
                            aria-hidden="true"
                            className="ml-2 size-4"
                        />
                    </Button>
                )}
            </div>
        </div>
    );
}
