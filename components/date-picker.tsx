import { format } from 'date-fns';
import { CalendarIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from '@/components/ui/popover';
import { cn } from '@/lib/utils';

type DatePickerProps = {
    value?: Date;
    onChange?: (date: Date | undefined) => void;
    disabled?: boolean;
    placeholder?: string;
    // Passed to the trigger button, so a label and react-hook-form's
    // `FormControl` reach it.
    id?: string;
    'aria-describedby'?: string;
    'aria-invalid'?: boolean | 'true' | 'false';
};

export const DatePicker = ({
    value,
    onChange,
    disabled,
    placeholder,
    ...triggerProps
}: DatePickerProps) => {
    const placeholderText = placeholder ?? 'Pick a date';

    return (
        <Popover>
            <PopoverTrigger
                render={
                    <Button
                        {...triggerProps}
                        disabled={disabled}
                        variant="outline"
                        className={cn(
                            'w-full justify-start text-left font-normal',
                            !value && 'text-muted-foreground',
                        )}
                    />
                }
            >
                <CalendarIcon className="mr-2 size-4" />
                {value ? format(value, 'PPP') : <span>{placeholderText}</span>}
            </PopoverTrigger>

            <PopoverContent>
                <Calendar
                    mode="single"
                    selected={value}
                    onSelect={onChange}
                    disabled={disabled}
                    initialFocus
                />
            </PopoverContent>
        </Popover>
    );
};
