'use client';

import { Button } from '@signalco/ui-primitives/Button';
import { IconButton } from '@signalco/ui-primitives/IconButton';
import { Row } from '@signalco/ui-primitives/Row';
import { Stack } from '@signalco/ui-primitives/Stack';
import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { useState } from 'react';
import type { DateRange } from 'react-day-picker';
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
        <Stack spacing={0.5}>
            <Row>
                <IconButton
                    title="Previous period"
                    variant="outlined"
                    disabled={!range}
                    onClick={() => onShift(-1)}
                    className="w-6 h-10 px-0 rounded-r-none border-r-0"
                >
                    <ChevronLeft className="size-4" />
                </IconButton>
                <Popover open={open} onOpenChange={onOpenChange}>
                    <PopoverTrigger
                        render={
                            <Button
                                size="sm"
                                variant="outlined"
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
                            <Stack spacing={1} className="p-2">
                                {PERIOD_PRESETS.map((preset) => (
                                    <PopoverClose
                                        key={preset.key}
                                        render={
                                            <Button
                                                variant={
                                                    period.presetKey ===
                                                    preset.key
                                                        ? 'solid'
                                                        : 'outlined'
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
                            </Stack>
                            <Stack>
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
                                                variant="outlined"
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
                                                variant="solid"
                                            />
                                        }
                                    >
                                        Apply
                                    </PopoverClose>
                                </div>
                            </Stack>
                        </div>
                    </PopoverContent>
                </Popover>
                <IconButton
                    title="Next period"
                    variant="outlined"
                    disabled={!range}
                    onClick={() => onShift(1)}
                    className="w-6 h-10 px-0 rounded-l-none border-l-0"
                >
                    <ChevronRight className="size-4" />
                </IconButton>
            </Row>
            {period.fallbackNote && (
                <p className="px-2 pb-1.5 text-xs text-muted-foreground">
                    {period.fallbackNote}
                </p>
            )}
        </Stack>
    );
};
