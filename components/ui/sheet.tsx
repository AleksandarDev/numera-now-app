'use client';

import * as SheetPrimitive from '@ui-sdk/react/dialog';
import { cva, type VariantProps } from 'class-variance-authority';
import { X } from 'lucide-react';
import type * as React from 'react';

import { withPopupContainer } from '@/components/ui/popup-container';
import { cn } from '@/lib/utils';

// A sheet is a modal dialog pinned to an edge of the screen, as in shadcn.
// UI SDK's Drawer would add drag-to-dismiss and spring physics, but it takes
// `side` on its root and claims mouse drags on the panel, which a desktop form
// with nested selects and popovers does not want.

const Sheet = withPopupContainer(SheetPrimitive.Dialog);

const SheetTrigger = SheetPrimitive.DialogTrigger;

const SheetClose = SheetPrimitive.DialogClose;

const sheetVariants = cva(
    'fixed flex flex-col gap-4 bg-background p-0 shadow-lg outline-none transition-transform duration-500 ease-in-out data-[ending-style]:duration-300 motion-reduce:transition-none',
    {
        variants: {
            side: {
                top: 'inset-x-0 top-0 border-b data-[ending-style]:-translate-y-full data-[starting-style]:-translate-y-full',
                bottom: 'inset-x-0 bottom-0 border-t data-[ending-style]:translate-y-full data-[starting-style]:translate-y-full',
                left: 'inset-y-0 left-0 h-full w-3/4 border-r data-[ending-style]:-translate-x-full data-[starting-style]:-translate-x-full sm:max-w-sm',
                right: 'inset-y-0 right-0 h-full w-full border-l data-[ending-style]:translate-x-full data-[starting-style]:translate-x-full lg:max-w-md',
            },
        },
        defaultVariants: {
            side: 'right',
        },
    },
);

/**
 * The sliding panel, with the dimmed backdrop behind it and an X close button.
 * Renders in the browser's top layer, so popups opened inside it (selects,
 * comboboxes, popovers) stack above it without a portal or z-index.
 *
 * A column with no padding of its own: put a `SheetHeader` on top and the rest
 * in a `SheetBody`, which scrolls. A `SheetFooter` at the end of the body (or
 * of a form inside it) sticks to the bottom while the body scrolls.
 */
function SheetContent({
    side = 'right',
    className,
    children,
    ...props
}: React.ComponentProps<typeof SheetPrimitive.DialogContent> &
    VariantProps<typeof sheetVariants> & {
        className?: string;
        children?: React.ReactNode;
    }) {
    return (
        <>
            <SheetPrimitive.DialogBackdrop className="fixed inset-0 bg-black/80 transition-opacity duration-200 data-[ending-style]:opacity-0 data-[starting-style]:opacity-0 motion-reduce:transition-none" />
            <SheetPrimitive.DialogContent
                className={cn(sheetVariants({ side }), className)}
                {...props}
            >
                {children}
                <SheetPrimitive.DialogClose className="absolute right-4 top-4 rounded-sm opacity-70 ring-offset-background transition-opacity hover:opacity-100 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:pointer-events-none">
                    <X className="size-4" aria-hidden />
                    <span className="sr-only">Close</span>
                </SheetPrimitive.DialogClose>
            </SheetPrimitive.DialogContent>
        </>
    );
}

function SheetHeader({ className, ...props }: React.ComponentProps<'div'>) {
    return (
        <div
            data-slot="sheet-header"
            className={cn(
                'flex flex-col px-6 pt-6 text-center sm:text-left',
                className,
            )}
            {...props}
        />
    );
}

/** The scrolling part of the sheet, below the header. */
function SheetBody({ className, ...props }: React.ComponentProps<'div'>) {
    return (
        <div
            data-slot="sheet-body"
            className={cn('flex-1 overflow-y-auto px-6', className)}
            {...props}
        />
    );
}

function SheetFooter({ className, ...props }: React.ComponentProps<'div'>) {
    return (
        <div
            data-slot="sheet-footer"
            className={cn(
                'sticky bottom-0 left-0 right-0 z-50 flex flex-col-reverse gap-2 border-t bg-background py-4 sm:flex-row sm:justify-end before:pointer-events-none before:absolute before:left-0 before:right-0 before:top-0 before:h-8 before:-translate-y-full before:bg-gradient-to-b before:from-background/0 before:to-background',
                className,
            )}
            {...props}
        />
    );
}

function SheetTitle({
    className,
    ...props
}: React.ComponentProps<typeof SheetPrimitive.DialogTitle> & {
    className?: string;
}) {
    return (
        <SheetPrimitive.DialogTitle
            className={cn('text-lg font-semibold text-foreground', className)}
            {...props}
        />
    );
}

function SheetDescription({
    className,
    ...props
}: React.ComponentProps<typeof SheetPrimitive.DialogDescription> & {
    className?: string;
}) {
    return (
        <SheetPrimitive.DialogDescription
            className={cn('text-sm text-muted-foreground', className)}
            {...props}
        />
    );
}

export {
    Sheet,
    SheetBody,
    SheetClose,
    SheetContent,
    SheetDescription,
    SheetFooter,
    SheetHeader,
    SheetTitle,
    SheetTrigger,
};
