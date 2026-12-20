import { Check } from 'lucide-react';
import { cn } from '@/lib/utils';

export type ImportStep = 'upload' | 'map' | 'review' | 'results';

const STEPS: { id: ImportStep; label: string }[] = [
    { id: 'upload', label: 'Upload' },
    { id: 'map', label: 'Map columns' },
    { id: 'review', label: 'Review' },
    { id: 'results', label: 'Results' },
];

/** Where the user is in the import. Map is only needed for CSV files. */
export function ImportSteps({
    step,
    skipsMap,
}: {
    step: ImportStep;
    skipsMap: boolean;
}) {
    const current = STEPS.findIndex((item) => item.id === step);

    return (
        <ol
            aria-label="Import steps"
            className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm"
        >
            {STEPS.map((item, index) => {
                const skipped =
                    item.id === 'map' && skipsMap && index !== current;
                const done = index < current && !skipped;
                const active = index === current;
                return (
                    <li key={item.id} className="flex items-center gap-2">
                        {index > 0 && (
                            <span
                                aria-hidden="true"
                                className="h-px w-4 bg-border sm:w-8"
                            />
                        )}
                        <span
                            aria-current={active ? 'step' : undefined}
                            className={cn(
                                'flex items-center gap-2',
                                active
                                    ? 'font-medium text-foreground'
                                    : 'text-muted-foreground',
                                skipped && 'opacity-60',
                            )}
                        >
                            <span
                                aria-hidden="true"
                                className={cn(
                                    'flex size-6 items-center justify-center rounded-full border text-xs tabular-nums',
                                    active &&
                                        'border-primary bg-primary text-primary-foreground',
                                    done && 'border-primary text-primary',
                                )}
                            >
                                {done ? (
                                    <Check className="size-3.5" />
                                ) : (
                                    index + 1
                                )}
                            </span>
                            {item.label}
                            {skipped && (
                                <span className="text-xs">(not needed)</span>
                            )}
                            {done && <span className="sr-only">(done)</span>}
                        </span>
                    </li>
                );
            })}
        </ol>
    );
}
