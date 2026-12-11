'use client';

import * as CommandPrimitive from '@ui-sdk/react/command';
import { SearchIcon } from 'lucide-react';
import type * as React from 'react';

import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

/**
 * A search field over an always-open list of commands. Run commands with the
 * root's `onAction(value)` or each item's `onSelect`. The default filter is
 * fuzzy; pass `filter={false}` for results a server already filtered.
 */
function Command({
    className,
    ...props
}: React.ComponentProps<typeof CommandPrimitive.Command> & {
    className?: string;
}) {
    return (
        <CommandPrimitive.Command
            className={cn(
                'flex h-full w-full flex-col overflow-hidden rounded-md bg-popover text-popover-foreground',
                className,
            )}
            {...props}
        />
    );
}

/**
 * A command palette in a modal dialog, for a ⌘K menu. Put the command's parts
 * inside; the title and description are read by screen readers only.
 */
function CommandDialog({
    title = 'Command Palette',
    description = 'Search for a command to run...',
    children,
    className,
    ...props
}: React.ComponentProps<typeof Dialog> & {
    title?: string;
    description?: string;
    className?: string;
    children?: React.ReactNode;
}) {
    return (
        <Dialog {...props}>
            <DialogContent className={cn('overflow-hidden p-0', className)}>
                <DialogHeader className="sr-only">
                    <DialogTitle>{title}</DialogTitle>
                    <DialogDescription>{description}</DialogDescription>
                </DialogHeader>
                <Command className="[&_[data-slot=command-group-label]]:px-2 [&_[data-slot=command-group-label]]:font-medium [&_[data-slot=command-group-label]]:text-muted-foreground [&_[data-slot=command-group]]:px-2 [&_[data-slot=command-input-wrapper]_svg]:size-5 [&_[data-slot=command-input]]:h-12 [&_[data-slot=command-item]]:px-2 [&_[data-slot=command-item]]:py-3 [&_[data-slot=command-item]_svg]:size-5">
                    {children}
                </Command>
            </DialogContent>
        </Dialog>
    );
}

/** The search field, with a search icon. Named by `aria-label`, or by its placeholder. */
function CommandInput({
    className,
    placeholder,
    'aria-label': ariaLabel,
    ...props
}: React.ComponentProps<typeof CommandPrimitive.CommandInput> & {
    className?: string;
}) {
    return (
        <div
            data-slot="command-input-wrapper"
            className="flex h-10 items-center gap-2 border-b px-3"
        >
            <SearchIcon aria-hidden className="size-4 shrink-0 opacity-50" />
            <CommandPrimitive.CommandInput
                placeholder={placeholder}
                aria-label={ariaLabel ?? placeholder}
                className={cn(
                    'flex h-10 w-full rounded-md bg-transparent py-3 text-sm outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50',
                    className,
                )}
                {...props}
            />
        </div>
    );
}

function CommandList({
    className,
    ...props
}: React.ComponentProps<typeof CommandPrimitive.CommandList> & {
    className?: string;
}) {
    return (
        <CommandPrimitive.CommandList
            className={cn(
                'max-h-[300px] scroll-py-1 overflow-y-auto overflow-x-hidden',
                className,
            )}
            {...props}
        />
    );
}

/**
 * Shown while no command matches, and announced when it appears. Place it
 * outside `CommandList` (unlike cmdk), usually right before it.
 */
function CommandEmpty({
    className,
    ...props
}: React.ComponentProps<typeof CommandPrimitive.CommandEmpty> & {
    className?: string;
}) {
    return (
        <CommandPrimitive.CommandEmpty
            className={cn('py-6 text-center text-sm empty:p-0', className)}
            {...props}
        />
    );
}

/** A polite live region for loading and result counts. */
function CommandStatus({
    className,
    ...props
}: React.ComponentProps<typeof CommandPrimitive.CommandStatus> & {
    className?: string;
}) {
    return (
        <CommandPrimitive.CommandStatus
            className={cn('text-sm text-muted-foreground', className)}
            {...props}
        />
    );
}

/** A group of commands, hidden while none matches. `heading` renders a `CommandGroupLabel`. */
function CommandGroup({
    className,
    heading,
    children,
    ...props
}: React.ComponentProps<typeof CommandPrimitive.CommandGroup> & {
    className?: string;
    heading?: React.ReactNode;
    children?: React.ReactNode;
}) {
    return (
        <CommandPrimitive.CommandGroup
            className={cn('overflow-hidden p-1 text-foreground', className)}
            {...props}
        >
            {heading != null && (
                <CommandGroupLabel>{heading}</CommandGroupLabel>
            )}
            {children}
        </CommandPrimitive.CommandGroup>
    );
}

function CommandGroupLabel({
    className,
    ...props
}: React.ComponentProps<typeof CommandPrimitive.CommandGroupLabel> & {
    className?: string;
}) {
    return (
        <CommandPrimitive.CommandGroupLabel
            className={cn(
                'px-2 py-1.5 text-xs font-medium text-muted-foreground',
                className,
            )}
            {...props}
        />
    );
}

function CommandSeparator({
    className,
    ...props
}: React.ComponentProps<typeof CommandPrimitive.CommandSeparator> & {
    className?: string;
}) {
    return (
        <CommandPrimitive.CommandSeparator
            className={cn('-mx-1 h-px bg-border', className)}
            {...props}
        />
    );
}

/**
 * A command. Enter or a click runs it: its `onSelect(event, details)` first,
 * then the root's `onAction(value)`. `shortcut` (like `"mod+p"`) runs it from
 * the keyboard and shows in a `CommandShortcut` inside.
 */
function CommandItem({
    className,
    ...props
}: React.ComponentProps<typeof CommandPrimitive.CommandItem> & {
    className?: string;
}) {
    return (
        <CommandPrimitive.CommandItem
            className={cn(
                "relative flex cursor-default select-none items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-none data-[disabled]:pointer-events-none data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground data-[disabled]:opacity-50 data-[pending]:opacity-70 [&_svg:not([class*='size-'])]:size-4 [&_svg:not([class*='text-'])]:text-muted-foreground [&_svg]:pointer-events-none [&_svg]:shrink-0",
                className,
            )}
            {...props}
        />
    );
}

/** An icon inside a command, skipped by screen readers and the search. */
const CommandItemIcon = CommandPrimitive.CommandItemIcon;

/** The command's text, with the part the search matched in `<mark>`. */
const CommandItemText = CommandPrimitive.CommandItemText;

/** Commands shown while this page is on top. Renders no element. */
const CommandPage = CommandPrimitive.CommandPage;

/**
 * The keys of the surrounding command's `shortcut`, formatted for the
 * platform, or your own text as children.
 */
function CommandShortcut({
    className,
    ...props
}: React.ComponentProps<typeof CommandPrimitive.CommandShortcut> & {
    className?: string;
}) {
    return (
        <CommandPrimitive.CommandShortcut
            className={cn(
                'ml-auto text-xs tracking-widest text-muted-foreground',
                className,
            )}
            {...props}
        />
    );
}

export { createCommandController } from '@ui-sdk/react/command';
export {
    Command,
    CommandDialog,
    CommandEmpty,
    CommandGroup,
    CommandGroupLabel,
    CommandInput,
    CommandItem,
    CommandItemIcon,
    CommandItemText,
    CommandList,
    CommandPage,
    CommandSeparator,
    CommandShortcut,
    CommandStatus,
};
