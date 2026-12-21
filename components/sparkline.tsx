import { cn } from '@/lib/utils';

type SparklinePoint = {
    /** What the point is, for its tooltip and the accessible name: "Mar 2026". */
    label: string;
    value: number;
};

type SparklineProps = {
    points: SparklinePoint[];
    /** Formats a value for tooltips and the accessible name. */
    formatValue: (value: number) => string;
    /** What the line shows, for the accessible name: "Income by month". */
    title: string;
    className?: string;
};

const WIDTH = 240;
const HEIGHT = 36;
const PAD = 5;

/**
 * A small trend line under a figure: the line in a quiet tone, the latest
 * point in the accent. Each point names itself on hover, and the whole line
 * reads out as a list of values. Needs two points to draw.
 */
export function Sparkline({
    points,
    formatValue,
    title,
    className,
}: SparklineProps) {
    if (points.length < 2) return null;

    const values = points.map((point) => point.value);
    const min = Math.min(...values);
    const max = Math.max(...values);
    const range = max - min || 1;
    const step = (WIDTH - PAD * 2) / (points.length - 1);
    const xOf = (index: number) => PAD + index * step;
    const yOf = (value: number) =>
        max === min
            ? HEIGHT / 2
            : PAD + (1 - (value - min) / range) * (HEIGHT - PAD * 2);

    const path = points
        .map(
            (point, index) =>
                `${index === 0 ? 'M' : 'L'}${xOf(index).toFixed(1)},${yOf(point.value).toFixed(1)}`,
        )
        .join(' ');
    const last = points[points.length - 1];
    const description = `${title}: ${points
        .map((point) => `${point.label} ${formatValue(point.value)}`)
        .join(', ')}`;

    return (
        <div className={cn('relative h-9 w-full', className)}>
            <svg
                viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
                preserveAspectRatio="none"
                role="img"
                aria-label={description}
                className="h-full w-full overflow-visible"
            >
                <path
                    d={path}
                    fill="none"
                    className="stroke-muted-foreground/60"
                    strokeWidth={2}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    vectorEffect="non-scaling-stroke"
                />
                {/* Hover targets, a column per point. */}
                {points.map((point, index) => (
                    <rect
                        key={point.label}
                        x={xOf(index) - step / 2}
                        y={0}
                        width={step}
                        height={HEIGHT}
                        fill="transparent"
                    >
                        <title>{`${point.label}: ${formatValue(point.value)}`}</title>
                    </rect>
                ))}
            </svg>
            {/* The latest point: drawn outside the stretched SVG so it stays round. */}
            <span
                aria-hidden="true"
                className="pointer-events-none absolute size-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-chart-1 ring-2 ring-card"
                style={{
                    left: `${(xOf(points.length - 1) / WIDTH) * 100}%`,
                    top: `${(yOf(last.value) / HEIGHT) * 100}%`,
                }}
            />
        </div>
    );
}
