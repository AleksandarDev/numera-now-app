import { AreaChart, BarChart3, LineChart } from 'lucide-react';
import { useState } from 'react';
import { ChartCard } from '@/components/chart-card';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';

import { AreaVariant } from './area-variant';
import { BarVariant } from './bar-variant';
import { LineVariant } from './line-variant';

type ChartProps = {
    data?: {
        date: string;
        income: number;
        expenses: number;
    }[];
};

export const Chart = ({ data = [] }: ChartProps) => {
    type ChartType = 'area' | 'bar' | 'line';
    const [chartType, setChartType] = useState<ChartType>('area');

    const onTypeChange = (type: ChartType) => {
        setChartType(type);
    };
    return (
        <ChartCard
            title="Transactions"
            empty={data.length === 0}
            actions={
                <Select defaultValue={chartType} onValueChange={onTypeChange}>
                    <SelectTrigger className="rounded-md px-3 lg:w-auto">
                        <SelectValue placeholder="Chart type" />
                    </SelectTrigger>

                    <SelectContent>
                        <SelectItem value="area">
                            <div className="flex items-center">
                                <AreaChart className="mr-2 size-4 shrink-0" />

                                <p className="line-clamp-1">Area chart</p>
                            </div>
                        </SelectItem>

                        <SelectItem value="line">
                            <div className="flex items-center">
                                <LineChart className="mr-2 size-4 shrink-0" />

                                <p className="line-clamp-1">Line chart</p>
                            </div>
                        </SelectItem>

                        <SelectItem value="bar">
                            <div className="flex items-center">
                                <BarChart3 className="mr-2 size-4 shrink-0" />

                                <p className="line-clamp-1">Bar chart</p>
                            </div>
                        </SelectItem>
                    </SelectContent>
                </Select>
            }
        >
            {chartType === 'area' && <AreaVariant data={data} />}
            {chartType === 'bar' && <BarVariant data={data} />}
            {chartType === 'line' && <LineVariant data={data} />}
        </ChartCard>
    );
};

export const ChartLoading = () => {
    return (
        <ChartCard
            title={<Skeleton className="h-7 w-48" />}
            actions={<Skeleton className="h-8 w-full lg:w-[120px]" />}
            loading
        />
    );
};
