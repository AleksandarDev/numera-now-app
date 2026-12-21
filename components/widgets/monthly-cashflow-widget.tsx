'use client';

import { format, parse } from 'date-fns';
import { BarChart3, Table2 } from 'lucide-react';
import { useState } from 'react';
import {
    Bar,
    CartesianGrid,
    ComposedChart,
    Line,
    ReferenceLine,
    ResponsiveContainer,
    Tooltip,
    XAxis,
    YAxis,
} from 'recharts';
import { Amount } from '@/components/amount';
import { ChartCard } from '@/components/chart-card';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import {
    Table,
    TableBody,
    TableCell,
    TableFooter,
    TableHead,
    TableHeader,
    TableRow,
} from '@/components/ui/table';
import { useGetSummary } from '@/features/summary/api/use-get-summary';
import type { MonthlyCashflowWidgetConfig } from '@/lib/widgets/types';

interface MonthlyCashflowWidgetProps {
    config: MonthlyCashflowWidgetConfig;
}

type MonthRow = {
    month: string;
    income: number;
    expenses: number;
    net: number;
};

const compactCurrency = new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'EUR',
    notation: 'compact',
    maximumFractionDigits: 1,
});

const toDate = (month: string) => parse(month, 'yyyy-MM', new Date());

const SERIES = [
    { key: 'income', label: 'Income', swatch: 'bg-chart-1' },
    { key: 'expenses', label: 'Expenses', swatch: 'bg-chart-2' },
] as const;

function Legend() {
    return (
        <ul
            className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground"
            aria-label="Legend"
        >
            {SERIES.map((series) => (
                <li key={series.key} className="flex items-center gap-1.5">
                    <span
                        aria-hidden="true"
                        className={`size-2.5 rounded-[2px] ${series.swatch}`}
                    />
                    {series.label}
                </li>
            ))}
            <li className="flex items-center gap-1.5">
                <span
                    aria-hidden="true"
                    className="h-0.5 w-3.5 rounded-full bg-foreground"
                />
                Net
            </li>
        </ul>
    );
}

function MonthTooltip({
    active,
    payload,
}: {
    active?: boolean;
    payload?: readonly { payload?: MonthRow }[];
}) {
    const row = payload?.[0]?.payload;
    if (!active || !row) return null;

    const lines = [
        { label: 'Income', value: row.income, swatch: 'bg-chart-1' },
        { label: 'Expenses', value: row.expenses, swatch: 'bg-chart-2' },
        { label: 'Net', value: row.net, swatch: 'bg-foreground' },
    ];

    return (
        <div className="overflow-hidden rounded-md border bg-popover text-popover-foreground shadow-md">
            <div className="bg-muted px-3 py-2 text-sm text-muted-foreground">
                {format(toDate(row.month), 'MMMM yyyy')}
            </div>
            <div className="space-y-1 px-3 py-2">
                {lines.map((line) => (
                    <div
                        key={line.label}
                        className="flex items-center justify-between gap-x-6"
                    >
                        <div className="flex items-center gap-x-2">
                            <span
                                aria-hidden="true"
                                className={`size-2 rounded-full ${line.swatch}`}
                            />
                            <span className="text-sm text-muted-foreground">
                                {line.label}
                            </span>
                        </div>
                        <Amount
                            value={line.value}
                            tone="none"
                            className="text-right text-sm font-medium"
                        />
                    </div>
                ))}
            </div>
        </div>
    );
}

function MonthTable({ months }: { months: MonthRow[] }) {
    const total = months.reduce(
        (sum, month) => ({
            income: sum.income + month.income,
            expenses: sum.expenses + month.expenses,
            net: sum.net + month.net,
        }),
        { income: 0, expenses: 0, net: 0 },
    );

    // Expenses are amounts spent, as on the Expenses card; a month with
    // more refunds than spending shows a negative figure.
    return (
        <div className="h-full overflow-auto">
            <Table>
                <TableHeader>
                    <TableRow>
                        <TableHead>Month</TableHead>
                        <TableHead className="text-right">Income</TableHead>
                        <TableHead className="text-right">Expenses</TableHead>
                        <TableHead className="text-right">Net</TableHead>
                    </TableRow>
                </TableHeader>
                <TableBody>
                    {months.map((month) => (
                        <TableRow key={month.month}>
                            <TableCell>
                                {format(toDate(month.month), 'MMM yyyy')}
                            </TableCell>
                            <TableCell className="text-right">
                                <Amount value={month.income} tone="none" />
                            </TableCell>
                            <TableCell className="text-right">
                                <Amount value={month.expenses} tone="none" />
                            </TableCell>
                            <TableCell className="text-right">
                                <Amount value={month.net} />
                            </TableCell>
                        </TableRow>
                    ))}
                </TableBody>
                <TableFooter>
                    <TableRow>
                        <TableCell>Total</TableCell>
                        <TableCell className="text-right">
                            <Amount value={total.income} tone="none" />
                        </TableCell>
                        <TableCell className="text-right">
                            <Amount value={total.expenses} tone="none" />
                        </TableCell>
                        <TableCell className="text-right">
                            <Amount value={total.net} />
                        </TableCell>
                    </TableRow>
                </TableFooter>
            </Table>
        </div>
    );
}

/** Income and expense bars per month, with the net as a line over them. */
export function MonthlyCashflowWidget(_props: MonthlyCashflowWidgetProps) {
    const { data, isLoading } = useGetSummary();
    const [view, setView] = useState<'chart' | 'table'>('chart');

    const months = data?.months ?? [];
    const isEmpty = months.every(
        (month) => month.income === 0 && month.expenses === 0,
    );
    const spansYears =
        months.length > 0 &&
        months[0].month.slice(0, 4) !==
            months[months.length - 1].month.slice(0, 4);
    const hasNegative = months.some((month) => month.net < 0);

    return (
        <ChartCard
            className="h-full"
            title={
                isLoading ? (
                    <Skeleton className="h-7 w-40" />
                ) : (
                    'Monthly cashflow'
                )
            }
            loading={isLoading}
            empty={!isLoading && isEmpty}
            actions={
                !isLoading && !isEmpty ? (
                    <Button
                        variant="ghost"
                        size="sm"
                        aria-pressed={view === 'table'}
                        onClick={() =>
                            setView((current) =>
                                current === 'chart' ? 'table' : 'chart',
                            )
                        }
                    >
                        {view === 'chart' ? (
                            <Table2 aria-hidden="true" className="size-4" />
                        ) : (
                            <BarChart3 aria-hidden="true" className="size-4" />
                        )}
                        {view === 'chart' ? 'Show table' : 'Show chart'}
                    </Button>
                ) : undefined
            }
        >
            {view === 'table' ? (
                <MonthTable months={months} />
            ) : (
                <div className="flex h-full flex-col gap-3">
                    <Legend />
                    <div className="min-h-0 flex-1">
                        <ResponsiveContainer width="100%" height="100%">
                            <ComposedChart
                                data={months}
                                barGap={2}
                                barCategoryGap="24%"
                                margin={{
                                    top: 8,
                                    right: 8,
                                    bottom: 0,
                                    left: 0,
                                }}
                            >
                                <CartesianGrid vertical={false} />
                                <XAxis
                                    dataKey="month"
                                    axisLine={false}
                                    tickLine={false}
                                    tickMargin={10}
                                    minTickGap={8}
                                    tickFormatter={(month: string) =>
                                        format(
                                            toDate(month),
                                            spansYears ? 'MMM yy' : 'MMM',
                                        )
                                    }
                                    style={{ fontSize: '12px' }}
                                />
                                <YAxis
                                    axisLine={false}
                                    tickLine={false}
                                    width={56}
                                    tickFormatter={(value: number) =>
                                        compactCurrency.format(value)
                                    }
                                    style={{
                                        fontSize: '12px',
                                        fontVariantNumeric: 'tabular-nums',
                                    }}
                                />
                                {hasNegative && (
                                    <ReferenceLine
                                        y={0}
                                        stroke="hsl(var(--border))"
                                    />
                                )}
                                <Tooltip
                                    cursor={{ fill: 'hsl(var(--muted))' }}
                                    content={({ active, payload }) => (
                                        <MonthTooltip
                                            active={active}
                                            payload={
                                                payload as readonly {
                                                    payload?: MonthRow;
                                                }[]
                                            }
                                        />
                                    )}
                                />
                                <Bar
                                    dataKey="income"
                                    name="Income"
                                    fill="hsl(var(--chart-1))"
                                    maxBarSize={24}
                                    radius={[4, 4, 0, 0]}
                                />
                                <Bar
                                    dataKey="expenses"
                                    name="Expenses"
                                    fill="hsl(var(--chart-2))"
                                    maxBarSize={24}
                                    radius={[4, 4, 0, 0]}
                                />
                                <Line
                                    dataKey="net"
                                    name="Net"
                                    type="linear"
                                    stroke="hsl(var(--foreground))"
                                    strokeWidth={2}
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    dot={{
                                        r: 4,
                                        fill: 'hsl(var(--foreground))',
                                        stroke: 'hsl(var(--card))',
                                        strokeWidth: 2,
                                    }}
                                    activeDot={{
                                        r: 5,
                                        fill: 'hsl(var(--foreground))',
                                        stroke: 'hsl(var(--card))',
                                        strokeWidth: 2,
                                    }}
                                    isAnimationActive={false}
                                />
                            </ComposedChart>
                        </ResponsiveContainer>
                    </div>
                </div>
            )}
        </ChartCard>
    );
}
