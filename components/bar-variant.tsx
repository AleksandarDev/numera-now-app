import { format } from 'date-fns';
import {
    Bar,
    BarChart,
    CartesianGrid,
    ResponsiveContainer,
    Tooltip,
    XAxis,
} from 'recharts';

import {
    CustomTooltip,
    type CustomTooltipProps,
} from '@/components/custom-tooltip';

type BarVariantProps = {
    data: {
        date: string;
        income: number;
        expenses: number;
    }[];
};

export const BarVariant = ({ data }: BarVariantProps) => {
    return (
        <ResponsiveContainer width="100%" height={350}>
            <BarChart data={data}>
                <CartesianGrid strokeDasharray="3 3" />

                <XAxis
                    axisLine={false}
                    tickLine={false}
                    dataKey="date"
                    tickFormatter={(value) => format(value, 'dd MMM')}
                    style={{
                        fontSize: '12px',
                    }}
                    tickMargin={16}
                />

                <Tooltip
                    content={({ active, payload }) => (
                        <CustomTooltip
                            active={active}
                            payload={payload as CustomTooltipProps['payload']}
                        />
                    )}
                />

                <Bar
                    dataKey="income"
                    fill="hsl(var(--chart-1))"
                    className="drop-shadow-sm"
                />
                <Bar
                    dataKey="expenses"
                    fill="hsl(var(--chart-2))"
                    className="drop-shadow-sm"
                />
            </BarChart>
        </ResponsiveContainer>
    );
};
