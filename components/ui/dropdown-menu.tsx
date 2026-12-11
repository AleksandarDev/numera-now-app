'use client';

import {
    Menu,
    MenuCheckboxItem,
    MenuContent,
    MenuGroup,
    MenuGroupLabel,
    MenuItem,
    MenuItemIndicator,
    MenuRadioGroup,
    MenuRadioItem,
    MenuSeparator,
    MenuShortcut,
    MenuSub,
    MenuSubContent,
    MenuSubTrigger,
    MenuTrigger,
} from '@ui-sdk/react/menu';
import { Check, ChevronRight, Circle } from 'lucide-react';
import type * as React from 'react';

import { withPopupContainer } from '@/components/ui/popup-container';
import { cn } from '@/lib/utils';

const contentClassName =
    'min-w-[8rem] max-h-[var(--available-height)] overflow-y-auto overflow-x-hidden rounded-md border bg-popover p-1 text-popover-foreground origin-[var(--transform-origin)] transition-[opacity,transform] duration-150 data-[starting-style]:scale-95 data-[starting-style]:opacity-0 data-[ending-style]:scale-95 data-[ending-style]:opacity-0 motion-reduce:transition-none';

const itemClassName =
    'relative flex cursor-default select-none items-center rounded-sm py-1.5 text-sm outline-none transition-colors data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50';

const DropdownMenu = withPopupContainer(Menu);

const DropdownMenuTrigger = MenuTrigger;

const DropdownMenuGroup = MenuGroup;

const DropdownMenuSub = MenuSub;

const DropdownMenuRadioGroup = MenuRadioGroup;

function DropdownMenuContent({
    className,
    ...props
}: React.ComponentProps<typeof MenuContent>) {
    return (
        <MenuContent
            className={cn(contentClassName, 'shadow-md', className)}
            {...props}
        />
    );
}

function DropdownMenuSubTrigger({
    className,
    inset,
    children,
    ...props
}: React.ComponentProps<typeof MenuSubTrigger> & {
    inset?: boolean;
    children?: React.ReactNode;
}) {
    return (
        <MenuSubTrigger
            className={cn(
                itemClassName,
                'px-2 data-[open]:bg-accent',
                inset && 'pl-8',
                className,
            )}
            {...props}
        >
            {children}
            <ChevronRight aria-hidden="true" className="ml-auto h-4 w-4" />
        </MenuSubTrigger>
    );
}

function DropdownMenuSubContent({
    className,
    ...props
}: React.ComponentProps<typeof MenuSubContent>) {
    return (
        <MenuSubContent
            className={cn(contentClassName, 'shadow-lg', className)}
            {...props}
        />
    );
}

function DropdownMenuItem({
    className,
    inset,
    ...props
}: React.ComponentProps<typeof MenuItem> & {
    inset?: boolean;
}) {
    return (
        <MenuItem
            className={cn(
                itemClassName,
                'px-2 data-[destructive]:text-destructive data-[destructive]:data-[highlighted]:bg-destructive/10 data-[destructive]:data-[highlighted]:text-destructive',
                inset && 'pl-8',
                className,
            )}
            {...props}
        />
    );
}

function DropdownMenuCheckboxItem({
    className,
    children,
    ...props
}: React.ComponentProps<typeof MenuCheckboxItem> & {
    children?: React.ReactNode;
}) {
    return (
        <MenuCheckboxItem
            className={cn(itemClassName, 'pl-8 pr-2', className)}
            {...props}
        >
            <MenuItemIndicator className="absolute left-2 flex h-3.5 w-3.5 items-center justify-center">
                <Check aria-hidden="true" className="h-4 w-4" />
            </MenuItemIndicator>
            {children}
        </MenuCheckboxItem>
    );
}

function DropdownMenuRadioItem({
    className,
    children,
    ...props
}: React.ComponentProps<typeof MenuRadioItem> & {
    children?: React.ReactNode;
}) {
    return (
        <MenuRadioItem
            className={cn(itemClassName, 'pl-8 pr-2', className)}
            {...props}
        >
            <MenuItemIndicator className="absolute left-2 flex h-3.5 w-3.5 items-center justify-center">
                <Circle aria-hidden="true" className="h-2 w-2 fill-current" />
            </MenuItemIndicator>
            {children}
        </MenuRadioItem>
    );
}

/** Names a group: render it inside `DropdownMenuGroup` or `DropdownMenuRadioGroup`. */
function DropdownMenuLabel({
    className,
    inset,
    ...props
}: React.ComponentProps<typeof MenuGroupLabel> & {
    inset?: boolean;
}) {
    return (
        <MenuGroupLabel
            className={cn(
                'px-2 py-1.5 text-sm font-semibold',
                inset && 'pl-8',
                className,
            )}
            {...props}
        />
    );
}

function DropdownMenuSeparator({
    className,
    ...props
}: React.ComponentProps<typeof MenuSeparator>) {
    return (
        <MenuSeparator
            className={cn('-mx-1 my-1 h-px bg-muted', className)}
            {...props}
        />
    );
}

function DropdownMenuShortcut({
    className,
    ...props
}: React.ComponentProps<typeof MenuShortcut>) {
    return (
        <MenuShortcut
            className={cn(
                'ml-auto text-xs tracking-widest opacity-60',
                className,
            )}
            {...props}
        />
    );
}

export {
    DropdownMenu,
    DropdownMenuCheckboxItem,
    DropdownMenuContent,
    DropdownMenuGroup,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuRadioGroup,
    DropdownMenuRadioItem,
    DropdownMenuSeparator,
    DropdownMenuShortcut,
    DropdownMenuSub,
    DropdownMenuSubContent,
    DropdownMenuSubTrigger,
    DropdownMenuTrigger,
};
