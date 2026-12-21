/**
 * Small sketches of each widget for "Add widget": what it looks like, not
 * live data, so they read the same in an empty workspace. Decorative; the
 * widget's name and description carry the meaning.
 */

const frame =
    'flex h-24 w-full items-center justify-center overflow-hidden rounded-md border bg-card p-3';

const Line = ({ className = 'w-full' }: { className?: string }) => (
    <span className={`block h-1.5 rounded-full bg-muted ${className}`} />
);

export function SummaryPreview() {
    return (
        <div aria-hidden="true" className={frame}>
            <div className="flex w-full flex-col gap-2">
                <Line className="w-12" />
                <span className="block h-3 w-20 rounded-sm bg-foreground/70" />
                <svg
                    viewBox="0 0 100 20"
                    className="h-5 w-full"
                    role="presentation"
                >
                    <path
                        d="M2,15 L20,12 L38,14 L56,8 L74,10 L96,4"
                        fill="none"
                        strokeWidth={2}
                        className="stroke-muted-foreground/60"
                        vectorEffect="non-scaling-stroke"
                    />
                    <circle cx={96} cy={4} r={2.5} className="fill-chart-1" />
                </svg>
            </div>
        </div>
    );
}

export function TrendPreview() {
    return (
        <div aria-hidden="true" className={frame}>
            <svg
                viewBox="0 0 100 40"
                className="h-full w-full"
                role="presentation"
            >
                <path
                    d="M0,30 L15,22 L30,26 L45,14 L60,18 L75,8 L100,12 L100,40 L0,40 Z"
                    className="fill-chart-1/10"
                />
                <path
                    d="M0,30 L15,22 L30,26 L45,14 L60,18 L75,8 L100,12"
                    fill="none"
                    strokeWidth={2}
                    className="stroke-chart-1"
                    vectorEffect="non-scaling-stroke"
                />
                <path
                    d="M0,34 L15,30 L30,33 L45,28 L60,31 L75,26 L100,29"
                    fill="none"
                    strokeWidth={2}
                    className="stroke-chart-2"
                    vectorEffect="non-scaling-stroke"
                />
            </svg>
        </div>
    );
}

export function BreakdownPreview() {
    // A donut: four tag slices.
    const slices = [
        { share: 0.42, className: 'stroke-chart-1' },
        { share: 0.26, className: 'stroke-chart-2' },
        { share: 0.18, className: 'stroke-chart-3' },
        { share: 0.14, className: 'stroke-chart-4' },
    ];
    const circumference = 2 * Math.PI * 14;
    let offset = 0;
    return (
        <div aria-hidden="true" className={frame}>
            <svg viewBox="0 0 40 40" className="h-full" role="presentation">
                {slices.map((slice) => {
                    const length = slice.share * circumference - 1.5;
                    const dash = `${length} ${circumference - length}`;
                    const circle = (
                        <circle
                            key={slice.className}
                            cx={20}
                            cy={20}
                            r={14}
                            fill="none"
                            strokeWidth={7}
                            strokeDasharray={dash}
                            strokeDashoffset={-offset}
                            transform="rotate(-90 20 20)"
                            className={slice.className}
                        />
                    );
                    offset += slice.share * circumference;
                    return circle;
                })}
            </svg>
        </div>
    );
}

export function CashflowPreview() {
    const months = [
        [24, 14],
        [18, 20],
        [28, 12],
        [22, 16],
        [30, 18],
        [26, 10],
    ];
    return (
        <div aria-hidden="true" className={frame}>
            <svg
                viewBox="0 0 100 40"
                className="h-full w-full"
                role="presentation"
            >
                {months.map(([income, expenses], index) => {
                    const x = 6 + index * 16;
                    return (
                        // biome-ignore lint/suspicious/noArrayIndexKey: a fixed sketch
                        <g key={index}>
                            <rect
                                x={x}
                                y={38 - income}
                                width={5}
                                height={income}
                                rx={1}
                                className="fill-chart-1"
                            />
                            <rect
                                x={x + 6}
                                y={38 - expenses}
                                width={5}
                                height={expenses}
                                rx={1}
                                className="fill-chart-2"
                            />
                        </g>
                    );
                })}
                <path
                    d={months
                        .map(
                            ([income, expenses], index) =>
                                `${index === 0 ? 'M' : 'L'}${11.5 + index * 16},${30 - (income - expenses)}`,
                        )
                        .join(' ')}
                    fill="none"
                    strokeWidth={2}
                    className="stroke-foreground"
                    vectorEffect="non-scaling-stroke"
                />
            </svg>
        </div>
    );
}

export function AttentionPreview() {
    return (
        <div aria-hidden="true" className={frame}>
            <div className="flex w-full flex-col gap-2.5">
                {['w-24', 'w-20', 'w-12'].map((width, index) => (
                    <div key={width} className="flex items-center gap-2">
                        <span className="size-2 rounded-full bg-warning" />
                        <Line className={width} />
                        <span className="ml-auto text-xs font-semibold tabular-nums text-foreground">
                            {[12, 3, 2][index]}
                        </span>
                    </div>
                ))}
            </div>
        </div>
    );
}

export function ActivityPreview() {
    return (
        <div aria-hidden="true" className={frame}>
            <div className="flex w-full flex-col gap-2.5">
                {['w-32', 'w-24', 'w-28'].map((width) => (
                    <div key={width} className="flex items-center gap-2">
                        <span className="size-3 rounded-full bg-muted" />
                        <Line className={width} />
                    </div>
                ))}
            </div>
        </div>
    );
}
