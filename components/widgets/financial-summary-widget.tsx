'use client';

import { format, parse } from 'date-fns';
import { Landmark, Scale, TrendingDown, TrendingUp } from 'lucide-react';
import { DataCard, DataCardLoading } from '@/components/data-card';
import { Sparkline } from '@/components/sparkline';
import { useGetAccount } from '@/features/accounts/api/use-get-account';
import { usePeriod } from '@/features/period/use-period';
import { useGetSummary } from '@/features/summary/api/use-get-summary';
import { cn, formatCurrency } from '@/lib/utils';
import type { FinancialSummaryWidgetConfig } from '@/lib/widgets/types';

interface FinancialSummaryWidgetProps {
    config: FinancialSummaryWidgetConfig;
}

/** Below a cent either way counts as zero. */
const isZero = (value: number) => Math.abs(value) < 0.005;

const monthLabel = (month: string) =>
    format(parse(month, 'yyyy-MM', new Date()), 'MMM yyyy');

const dayLabel = (day: string) =>
    format(parse(day, 'yyyy-MM-dd', new Date()), 'MMM d, yyyy');

export function FinancialSummaryWidget({
    config,
}: FinancialSummaryWidgetProps) {
    const period = usePeriod();
    // Fetch summary data with optional account filter
    const { data, isLoading } = useGetSummary(config.accountId);

    // Fetch account data if accountId is provided
    const { data: accountData } = useGetAccount(config.accountId);
    const accountLabel =
        config.accountId && accountData
            ? `${accountData.code ? `${accountData.code} - ` : ''}${accountData.name}`
            : null;

    if (isLoading || !data) {
        return <DataCardLoading />;
    }

    type Month = (typeof data.months)[number];
    const trendFor = (title: string, pick: (month: Month) => number) => (
        <Sparkline
            title={title}
            points={data.months.map((month) => ({
                label: monthLabel(month.month),
                value: pick(month),
            }))}
            formatValue={(value) => formatCurrency(value)}
        />
    );

    if (config.summaryType === 'balance') {
        const change = data.cashAmount - data.cashOpening;
        const subtitle =
            accountLabel ??
            (data.cashAccountCount === 0
                ? 'No asset accounts yet'
                : 'Asset accounts');
        const asOf = period.to ? dayLabel(period.to) : 'today';

        return (
            <DataCard
                title="Cash"
                value={data.cashAmount}
                icon={Landmark}
                variant="default"
                dateRange={`${subtitle} · ${asOf}`}
                change={
                    <p
                        className={cn(
                            'line-clamp-1 text-sm text-muted-foreground',
                            change > 0 && 'text-positive',
                            change < 0 && 'text-negative',
                        )}
                    >
                        {isZero(change)
                            ? 'No change this period.'
                            : `${formatCurrency(change, { signDisplay: 'always' })} this period.`}
                    </p>
                }
                trend={trendFor(
                    'Cash at the end of each month',
                    (month) => month.cash,
                )}
            />
        );
    }

    const subtitle = accountLabel ?? period.label;

    if (config.summaryType === 'income') {
        return (
            <DataCard
                title="Income"
                value={data.incomeAmount}
                percentageChange={data.incomeChange}
                icon={TrendingUp}
                variant="success"
                dateRange={subtitle}
                trend={trendFor('Income by month', (month) => month.income)}
            />
        );
    }

    if (config.summaryType === 'expenses') {
        return (
            <DataCard
                title="Expenses"
                value={Math.abs(data.expensesAmount)}
                percentageChange={data.expensesChange}
                increaseIsGood={false}
                icon={TrendingDown}
                variant="danger"
                dateRange={subtitle}
                trend={trendFor('Expenses by month', (month) => month.expenses)}
            />
        );
    }

    if (config.summaryType === 'net') {
        return (
            <DataCard
                title="Net"
                value={data.netAmount}
                percentageChange={data.netChange}
                icon={Scale}
                variant={
                    isZero(data.netAmount)
                        ? 'default'
                        : data.netAmount > 0
                          ? 'success'
                          : 'danger'
                }
                dateRange={subtitle}
                trend={trendFor('Net by month', (month) => month.net)}
            />
        );
    }

    return null;
}
