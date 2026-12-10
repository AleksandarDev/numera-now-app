import { format } from 'date-fns';
import {
    CartesianGrid,
    Line,
    LineChart,
    ResponsiveContainer,
    Tooltip,
    XAxis,
} from 'recharts';

import {
    CustomTooltip,
    type CustomTooltipProps,
} from '@/components/custom-tooltip';

type LineVariantProps = {
    data: {
        date: string;
        income: number;
        expenses: number;
    }[];
};

export const LineVariant = ({ data }: LineVariantProps) => {
    return (
        <ResponsiveContainer width="100%" height={350}>
            <LineChart data={data}>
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

                <Line
                    dot={false}
                    dataKey="income"
                    stroke="hsl(var(--chart-1))"
                    strokeWidth={2}
                    className="drop-shadow-sm"
                />
                <Line
                    dot={false}
                    dataKey="expenses"
                    stroke="hsl(var(--chart-2))"
                    strokeWidth={2}
                    className="drop-shadow-sm"
                />
            </LineChart>
        </ResponsiveContainer>
    );
};
