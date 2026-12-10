import { PieChart, Radar, Target } from 'lucide-react';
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

import { PieVariant } from './pie-variant';
import { RadarVariant } from './radar-variant';
import { RadialVariant } from './radial-variant';

type SpendingPieProps = {
    data?: {
        name: string;
        value: number;
    }[];
};

export const SpendingPie = ({ data = [] }: SpendingPieProps) => {
    type ChartType = 'pie' | 'radar' | 'radial';
    const [chartType, setChartType] = useState<ChartType>('pie');

    const onTypeChange = (type: ChartType) => {
        setChartType(type);
    };
    return (
        <ChartCard
            title="Tags"
            empty={data.length === 0}
            actions={
                <Select defaultValue={chartType} onValueChange={onTypeChange}>
                    <SelectTrigger className="rounded-md px-3 lg:w-auto">
                        <SelectValue placeholder="Chart type" />
                    </SelectTrigger>

                    <SelectContent>
                        <SelectItem value="pie">
                            <div className="flex items-center">
                                <PieChart className="mr-2 size-4 shrink-0" />

                                <p className="line-clamp-1">Pie chart</p>
                            </div>
                        </SelectItem>

                        <SelectItem value="radar">
                            <div className="flex items-center">
                                <Radar className="mr-2 size-4 shrink-0" />

                                <p className="line-clamp-1">Radar chart</p>
                            </div>
                        </SelectItem>

                        <SelectItem value="radial">
                            <div className="flex items-center">
                                <Target className="mr-2 size-4 shrink-0" />

                                <p className="line-clamp-1">Radial chart</p>
                            </div>
                        </SelectItem>
                    </SelectContent>
                </Select>
            }
        >
            {chartType === 'pie' && <PieVariant data={data} />}
            {chartType === 'radar' && <RadarVariant data={data} />}
            {chartType === 'radial' && <RadialVariant data={data} />}
        </ChartCard>
    );
};

export const SpendingPieLoading = () => {
    return (
        <ChartCard
            title={<Skeleton className="h-7 w-48" />}
            actions={<Skeleton className="h-8 w-full lg:w-[120px]" />}
            loading
        />
    );
};
