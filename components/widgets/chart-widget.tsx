'use client';

import {
    PieChartConfigurable,
    PieChartConfigurableLoading,
} from '@/components/pie-chart-configurable';
import { useGetSummary } from '@/features/summary/api/use-get-summary';
import type { ChartWidgetConfig } from '@/lib/widgets/types';

interface ChartWidgetProps {
    config: ChartWidgetConfig;
}

/** Breakdown: spending by tag over the period. */
export function ChartWidget({ config }: ChartWidgetProps) {
    const { data, isLoading } = useGetSummary();

    if (isLoading) {
        return <PieChartConfigurableLoading />;
    }

    return (
        <PieChartConfigurable
            title="Spending by tag"
            data={data?.tags}
            chartType={config.chartType}
            isLoading={isLoading}
        />
    );
}
