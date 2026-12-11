'use client';

import type { ChangeDetails } from '@ui-sdk/core';
import * as SelectPrimitive from '@ui-sdk/react/select';
import { Check, ChevronDown } from 'lucide-react';
import type * as React from 'react';

import { usePopupContainer } from '@/components/ui/popup-container';
import { cn } from '@/lib/utils';

type SelectProps = SelectPrimitive.SelectSharedOptions<string> & {
    children?: React.ReactNode;
    /** The selected value. An empty string selects nothing, so the placeholder shows. */
    value?: string;
    defaultValue?: string;
    /** Runs with the chosen value, or an empty string when the selection is cleared. */
    onValueChange?(
        value: string,
        details: ChangeDetails<SelectPrimitive.SelectValueChangeReason>,
    ): void;
};

// shadcn (Radix) treats '' as "nothing selected"; UI SDK uses null for that.
const toValue = (value: string | undefined) =>
    value === undefined ? undefined : value || null;

function Select({
    value,
    defaultValue,
    onValueChange,
    container,
    ...props
}: SelectProps) {
    const popupContainer = usePopupContainer();
    return (
        <SelectPrimitive.Select
            {...props}
            container={container === undefined ? popupContainer : container}
            value={toValue(value)}
            defaultValue={toValue(defaultValue)}
            onValueChange={
                onValueChange &&
                ((next, details) => onValueChange(next ?? '', details))
            }
        />
    );
}

const SelectGroup = SelectPrimitive.SelectGroup;

/** Shows the selected item's label, or `placeholder` while nothing is selected. */
const SelectValue = SelectPrimitive.SelectValue;

function SelectTrigger({
    className,
    children = <SelectPrimitive.SelectValue />,
    ...props
}: React.ComponentProps<typeof SelectPrimitive.SelectTrigger> & {
    children?: React.ReactNode;
}) {
    return (
        <SelectPrimitive.SelectTrigger
            className={cn(
                'flex h-10 w-full items-center justify-between rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background data-[placeholder]:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 [&>span]:line-clamp-1',
                className,
            )}
            {...props}
        >
            {children}
            <ChevronDown
                aria-hidden="true"
                className="min-w-4 size-4 opacity-50"
            />
        </SelectPrimitive.SelectTrigger>
    );
}

function SelectContent({
    className,
    ...props
}: React.ComponentProps<typeof SelectPrimitive.SelectContent>) {
    return (
        <SelectPrimitive.SelectContent
            className={cn(
                'max-h-[min(24rem,var(--available-height))] min-w-[max(8rem,var(--anchor-width))] overflow-y-auto overflow-x-hidden rounded-md border bg-popover p-1 text-popover-foreground shadow-md origin-[var(--transform-origin)] transition-[opacity,transform] duration-150 data-[starting-style]:scale-95 data-[starting-style]:opacity-0 data-[ending-style]:scale-95 data-[ending-style]:opacity-0 motion-reduce:transition-none',
                className,
            )}
            {...props}
        />
    );
}

/** A group heading (UI SDK's `SelectGroupLabel`): render it inside `SelectGroup`. */
function SelectLabel({
    className,
    ...props
}: React.ComponentProps<typeof SelectPrimitive.SelectGroupLabel>) {
    return (
        <SelectPrimitive.SelectGroupLabel
            className={cn('py-1.5 pl-8 pr-2 text-sm font-semibold', className)}
            {...props}
        />
    );
}

function SelectItem({
    className,
    children,
    ...props
}: React.ComponentProps<typeof SelectPrimitive.SelectItem<string>> & {
    children?: React.ReactNode;
}) {
    return (
        <SelectPrimitive.SelectItem
            className={cn(
                'relative flex w-full cursor-default select-none items-center rounded-sm py-1.5 pl-8 pr-2 text-sm outline-none data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50',
                className,
            )}
            {...props}
        >
            <SelectPrimitive.SelectItemIndicator className="absolute left-2 flex h-3.5 w-3.5 items-center justify-center">
                <Check aria-hidden="true" className="h-4 w-4" />
            </SelectPrimitive.SelectItemIndicator>
            {children}
        </SelectPrimitive.SelectItem>
    );
}

function SelectSeparator({
    className,
    ...props
}: React.ComponentProps<typeof SelectPrimitive.SelectSeparator>) {
    return (
        <SelectPrimitive.SelectSeparator
            className={cn('-mx-1 my-1 h-px bg-muted', className)}
            {...props}
        />
    );
}

export {
    Select,
    SelectContent,
    SelectGroup,
    SelectItem,
    SelectLabel,
    SelectSeparator,
    SelectTrigger,
    SelectValue,
};
