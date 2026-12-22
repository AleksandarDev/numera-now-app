'use client';

import { useMemo } from 'react';
import {
    ChartConfigurable,
    ChartConfigurableLoading,
} from '@/components/chart-configurable';
import { useGetSummary } from '@/features/summary/api/use-get-summary';
import { accumulateData } from '@/lib/utils';
import type { GraphWidgetConfig } from '@/lib/widgets/types';

interface GraphWidgetProps {
    config: GraphWidgetConfig;
}

const ACCUMULATION_TITLES = {
    none: 'Income and expenses by day',
    week: 'Income and expenses by week',
    month: 'Income and expenses by month',
} as const;

/** Trend: income and expenses over the period. */
export function GraphWidget({ config }: GraphWidgetProps) {
    const { data, isLoading } = useGetSummary();
    const accumulation = config.accumulation ?? 'none';

    const processedData = useMemo(() => {
        if (!data?.days || data.days.length === 0) return [];
        return accumulateData(data.days, accumulation);
    }, [data?.days, accumulation]);

    if (isLoading) {
        return <ChartConfigurableLoading />;
    }

    return (
        <ChartConfigurable
            title={ACCUMULATION_TITLES[accumulation]}
            data={processedData}
            chartType={config.chartType}
            isLoading={isLoading}
        />
    );
}
