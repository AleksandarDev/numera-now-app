import {
    Cell,
    Legend,
    Pie,
    PieChart,
    ResponsiveContainer,
    Tooltip,
} from 'recharts';

import { formatPercentage } from '@/lib/utils';

import { TagTooltip, type TagTooltipProps } from './tag-tooltip';

const COLORS = [
    'hsl(var(--chart-1))',
    'hsl(var(--chart-3))',
    'hsl(var(--chart-2))',
    'hsl(var(--chart-4))',
    'hsl(var(--chart-5))',
];

type PieVariantProps = {
    data: {
        name: string;
        value: number;
        percent?: number;
    }[];
};

export const PieVariant = ({ data }: PieVariantProps) => {
    // Recharts 3 no longer passes the computed sector `percent` to the legend
    // payload, so derive each slice's share from the data itself.
    const total = data.reduce((sum, item) => sum + Math.abs(item.value), 0);
    const percentByName = new Map(
        data.map((item) => [
            item.name,
            total > 0 ? (Math.abs(item.value) / total) * 100 : 0,
        ]),
    );

    return (
        <ResponsiveContainer width="100%" height={350}>
            <PieChart>
                <Legend
                    layout="horizontal"
                    verticalAlign="bottom"
                    align="right"
                    iconType="circle"
                    content={({ payload }) => {
                        return (
                            <ul className="flex flex-col space-y-2">
                                {payload?.map((entry) => {
                                    const percent =
                                        percentByName.get(
                                            String(entry.value),
                                        ) ?? 0;
                                    return (
                                        <li
                                            key={`legend-${entry.value}`}
                                            className="flex items-center space-x-2"
                                        >
                                            <span
                                                className="size-2 rounded-full"
                                                style={{
                                                    backgroundColor:
                                                        entry.color,
                                                }}
                                                aria-hidden
                                            />

                                            <div className="space-x-1">
                                                <span className="text-sm text-muted-foreground">
                                                    {entry.value}
                                                </span>

                                                <span className="text-sm">
                                                    {formatPercentage(percent)}
                                                </span>
                                            </div>
                                        </li>
                                    );
                                })}
                            </ul>
                        );
                    }}
                />

                <Tooltip
                    content={({ active, payload }) => (
                        <TagTooltip
                            active={active}
                            payload={payload as TagTooltipProps['payload']}
                        />
                    )}
                />

                <Pie
                    data={data}
                    cx="50%"
                    cy="50%"
                    outerRadius={90}
                    innerRadius={60}
                    paddingAngle={2}
                    fill="hsl(var(--chart-5))"
                    dataKey="value"
                    labelLine={false}
                >
                    {data.map((entry, index) => (
                        <Cell
                            key={`cell-${entry.name}`}
                            fill={COLORS[index % COLORS.length]}
                        />
                    ))}
                </Pie>
            </PieChart>
        </ResponsiveContainer>
    );
};
