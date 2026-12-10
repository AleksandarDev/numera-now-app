import { ChartCard } from '@/components/chart-card';
import { Skeleton } from '@/components/ui/skeleton';
import { PieVariant } from './pie-variant';
import { RadarVariant } from './radar-variant';
import { RadialVariant } from './radial-variant';

type PieChartConfigurableProps = {
    title: string;
    data?: {
        name: string;
        value: number;
    }[];
    chartType: 'pie' | 'radar' | 'radial';
    isLoading?: boolean;
};

export const PieChartConfigurable = ({
    title,
    data = [],
    chartType,
    isLoading = false,
}: PieChartConfigurableProps) => {
    return (
        <ChartCard title={title} loading={isLoading} empty={data.length === 0}>
            {chartType === 'pie' && <PieVariant data={data} />}
            {chartType === 'radar' && <RadarVariant data={data} />}
            {chartType === 'radial' && <RadialVariant data={data} />}
        </ChartCard>
    );
};

export const PieChartConfigurableLoading = () => {
    return <ChartCard title={<Skeleton className="h-7 w-32" />} loading />;
};
