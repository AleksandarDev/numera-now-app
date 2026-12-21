'use client';

import {
    format,
    isSameDay,
    isSameYear,
    startOfDay,
    startOfMonth,
    subDays,
} from 'date-fns';
import { CalendarIcon } from 'lucide-react';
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

/** Local calendar days, both inclusive; `null` is all time. */
export type AuditDateRange = { from: Date; to: Date } | null;

const PRESETS = [
    { key: 'today', label: 'Today', days: 0 },
    { key: '7d', label: 'Last 7 days', days: 6 },
    { key: '30d', label: 'Last 30 days', days: 29 },
] as const;

export const formatAuditDateRange = (range: AuditDateRange) => {
    if (!range) return 'All time';
    const { from, to } = range;
    if (isSameDay(from, to)) return format(from, 'MMM d, yyyy');
    return isSameYear(from, to)
        ? `${format(from, 'MMM d')} – ${format(to, 'MMM d, yyyy')}`
        : `${format(from, 'MMM d, yyyy')} – ${format(to, 'MMM d, yyyy')}`;
};

/** Picks the days the audit log shows, from presets or a calendar. */
export const AuditDateRangeFilter = ({
    id,
    value,
    onChange,
}: {
    id?: string;
    value: AuditDateRange;
    onChange: (value: AuditDateRange) => void;
}) => {
    const [open, setOpen] = useState(false);
    const [draft, setDraft] = useState<DateRange | undefined>();

    const onOpenChange = (nextOpen: boolean) => {
        if (nextOpen) {
            setDraft(value ? { from: value.from, to: value.to } : undefined);
        }
        setOpen(nextOpen);
    };

    const onApply = () => {
        if (!draft?.from) return;
        onChange({ from: draft.from, to: draft.to ?? draft.from });
    };

    const today = startOfDay(new Date());

    return (
        <Popover open={open} onOpenChange={onOpenChange}>
            <PopoverTrigger
                render={
                    <Button
                        id={id}
                        variant="outline"
                        className="w-full justify-start px-3 font-normal"
                    />
                }
            >
                <CalendarIcon
                    aria-hidden="true"
                    className="mr-2 size-4 shrink-0 opacity-60"
                />
                <span className="truncate">{formatAuditDateRange(value)}</span>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-auto p-0">
                <div className="flex flex-wrap gap-2 border-b p-2">
                    {PRESETS.map((preset) => (
                        <PopoverClose
                            key={preset.key}
                            render={
                                <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() =>
                                        onChange({
                                            from: subDays(today, preset.days),
                                            to: today,
                                        })
                                    }
                                />
                            }
                        >
                            {preset.label}
                        </PopoverClose>
                    ))}
                    <PopoverClose
                        render={
                            <Button
                                size="sm"
                                variant="outline"
                                onClick={() =>
                                    onChange({
                                        from: startOfMonth(today),
                                        to: today,
                                    })
                                }
                            />
                        }
                    >
                        This month
                    </PopoverClose>
                </div>
                <Calendar
                    autoFocus
                    mode="range"
                    defaultMonth={draft?.from ?? today}
                    selected={draft}
                    onSelect={setDraft}
                    disabled={{ after: today }}
                />
                <div className="flex gap-2 border-t p-2">
                    <PopoverClose
                        render={
                            <Button
                                variant="outline"
                                className="flex-1"
                                onClick={() => onChange(null)}
                            />
                        }
                    >
                        All time
                    </PopoverClose>
                    <PopoverClose
                        render={
                            <Button
                                className="flex-1"
                                disabled={!draft?.from}
                                onClick={onApply}
                            />
                        }
                    >
                        Apply
                    </PopoverClose>
                </div>
            </PopoverContent>
        </Popover>
    );
};
