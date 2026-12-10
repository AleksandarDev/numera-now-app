import { ChartCard } from '@/components/chart-card';
import { Skeleton } from '@/components/ui/skeleton';
import { AreaVariant } from './area-variant';
import { BarVariant } from './bar-variant';
import { LineVariant } from './line-variant';

type ChartConfigurableProps = {
    title: string;
    data?: {
        date: string;
        income: number;
        expenses: number;
    }[];
    chartType: 'area' | 'bar' | 'line';
    isLoading?: boolean;
};

export const ChartConfigurable = ({
    title,
    data = [],
    chartType,
    isLoading = false,
}: ChartConfigurableProps) => {
    return (
        <ChartCard title={title} loading={isLoading} empty={data.length === 0}>
            {chartType === 'area' && <AreaVariant data={data} />}
            {chartType === 'bar' && <BarVariant data={data} />}
            {chartType === 'line' && <LineVariant data={data} />}
        </ChartCard>
    );
};

export const ChartConfigurableLoading = () => {
    return <ChartCard title={<Skeleton className="h-7 w-32" />} loading />;
};
