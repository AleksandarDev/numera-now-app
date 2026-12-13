'use client';

import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { useState } from 'react';
import type { DateRange } from 'react-day-picker';
import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import {
    Popover,
    PopoverClose,
    PopoverContent,
    PopoverTrigger,
} from '@/components/ui/popover';
import { usePeriod } from '@/features/period/use-period';
import {
    dayToLocalDate,
    localDateToDay,
    PERIOD_PRESETS,
    shiftPeriod,
} from '@/lib/period';

export const DateFilter = () => {
    const period = usePeriod();
    const [open, setOpen] = useState(false);
    const [draft, setDraft] = useState<DateRange | undefined>();

    const range =
        period.from && period.to ? { from: period.from, to: period.to } : null;

    const onOpenChange = (nextOpen: boolean) => {
        if (nextOpen) {
            setDraft(
                range
                    ? {
                          from: dayToLocalDate(range.from),
                          to: dayToLocalDate(range.to),
                      }
                    : undefined,
            );
        }
        setOpen(nextOpen);
    };

    const onApply = () => {
        if (!draft?.from || !draft.to) return;
        period.setRange(localDateToDay(draft.from), localDateToDay(draft.to));
    };

    const onShift = (direction: -1 | 1) => {
        if (!range) return;
        const next = shiftPeriod(range, direction);
        period.setRange(next.from, next.to);
    };

    return (
        <div className="flex flex-col gap-1">
            <div className="flex items-center">
                <Button
                    title="Previous period"
                    aria-label="Previous period"
                    variant="outline"
                    size="icon"
                    disabled={!range}
                    onClick={() => onShift(-1)}
                    className="size-9 w-6 h-10 px-0 rounded-r-none border-r-0"
                >
                    <ChevronLeft className="size-4" />
                </Button>
                <Popover open={open} onOpenChange={onOpenChange}>
                    <PopoverTrigger
                        render={
                            <Button
                                size="sm"
                                variant="outline"
                                className="h-10 w-full rounded-none px-3 transition lg:w-auto border-x-0"
                            />
                        }
                    >
                        <span className="min-w-[10rem] text-left">
                            {period.label || 'Loading…'}
                        </span>

                        <ChevronDown className="ml-2 size-4 opacity-50" />
                    </PopoverTrigger>

                    <PopoverContent
                        className="w-full p-0 lg:w-auto"
                        align="start"
                    >
                        <div className="grid grid-cols-[auto,1fr]">
                            <div className="flex flex-col gap-2 p-2">
                                {PERIOD_PRESETS.map((preset) => (
                                    <PopoverClose
                                        key={preset.key}
                                        render={
                                            <Button
                                                variant={
                                                    period.presetKey ===
                                                    preset.key
                                                        ? 'default'
                                                        : 'outline'
                                                }
                                                aria-pressed={
                                                    period.presetKey ===
                                                    preset.key
                                                }
                                                onClick={() =>
                                                    period.setPreset(preset.key)
                                                }
                                            />
                                        }
                                    >
                                        {preset.label}
                                    </PopoverClose>
                                ))}
                            </div>
                            <div className="flex flex-col">
                                <Calendar
                                    autoFocus
                                    mode="range"
                                    defaultMonth={draft?.from}
                                    selected={draft}
                                    onSelect={setDraft}
                                    numberOfMonths={2}
                                />

                                <div className="flex w-full items-center gap-x-2 p-4">
                                    <PopoverClose
                                        render={
                                            <Button
                                                onClick={period.reset}
                                                className="w-full"
                                                variant="outline"
                                            />
                                        }
                                    >
                                        {period.allTimeByDefault
                                            ? 'All time'
                                            : 'Reset'}
                                    </PopoverClose>

                                    <PopoverClose
                                        render={
                                            <Button
                                                onClick={onApply}
                                                disabled={
                                                    !draft?.from || !draft?.to
                                                }
                                                className="w-full"
                                                variant="default"
                                            />
                                        }
                                    >
                                        Apply
                                    </PopoverClose>
                                </div>
                            </div>
                        </div>
                    </PopoverContent>
                </Popover>
                <Button
                    title="Next period"
                    aria-label="Next period"
                    variant="outline"
                    size="icon"
                    disabled={!range}
                    onClick={() => onShift(1)}
                    className="size-9 w-6 h-10 px-0 rounded-l-none border-l-0"
                >
                    <ChevronRight className="size-4" />
                </Button>
            </div>
            {period.fallbackNote && (
                <p className="px-2 pb-1.5 text-xs text-muted-foreground">
                    {period.fallbackNote}
                </p>
            )}
        </div>
    );
};
