'use client';

import * as DialogPrimitive from '@ui-sdk/react/dialog';
import { X } from 'lucide-react';
import type * as React from 'react';

import { withPopupContainer } from '@/components/ui/popup-container';
import { cn } from '@/lib/utils';

const Dialog = withPopupContainer(DialogPrimitive.Dialog);

const DialogTrigger = DialogPrimitive.DialogTrigger;

const DialogClose = DialogPrimitive.DialogClose;

/**
 * The dialog panel, with the dimmed backdrop behind it and an X close button.
 * Renders in the browser's top layer, so it needs no portal or z-index.
 * Never taller than 85% of the viewport: longer content scrolls inside it.
 */
function DialogContent({
    className,
    children,
    ...props
}: React.ComponentProps<typeof DialogPrimitive.DialogContent> & {
    className?: string;
    children?: React.ReactNode;
}) {
    return (
        <>
            <DialogPrimitive.DialogBackdrop className="fixed inset-0 bg-black/80 transition-opacity duration-200 data-[ending-style]:opacity-0 data-[starting-style]:opacity-0 motion-reduce:transition-none" />
            <DialogPrimitive.DialogContent
                className={cn(
                    'fixed left-[50%] top-[50%] grid max-h-[85dvh] w-full max-w-lg translate-x-[-50%] translate-y-[-50%] gap-4 overflow-y-auto border bg-background p-6 shadow-lg outline-none transition-[opacity,transform] duration-200 data-[ending-style]:scale-95 data-[starting-style]:scale-95 data-[ending-style]:opacity-0 data-[starting-style]:opacity-0 motion-reduce:transition-none sm:rounded-lg',
                    className,
                )}
                {...props}
            >
                {children}
                <DialogPrimitive.DialogClose className="absolute right-4 top-4 rounded-sm opacity-70 ring-offset-background transition-opacity hover:opacity-100 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:pointer-events-none">
                    <X className="h-4 w-4" aria-hidden />
                    <span className="sr-only">Close</span>
                </DialogPrimitive.DialogClose>
            </DialogPrimitive.DialogContent>
        </>
    );
}

function DialogHeader({ className, ...props }: React.ComponentProps<'div'>) {
    return (
        <div
            data-slot="dialog-header"
            className={cn(
                'flex flex-col gap-1.5 text-center sm:text-left',
                className,
            )}
            {...props}
        />
    );
}

function DialogFooter({ className, ...props }: React.ComponentProps<'div'>) {
    return (
        <div
            data-slot="dialog-footer"
            className={cn(
                'flex flex-col-reverse sm:flex-row sm:justify-end sm:gap-2',
                className,
            )}
            {...props}
        />
    );
}

function DialogTitle({
    className,
    ...props
}: React.ComponentProps<typeof DialogPrimitive.DialogTitle> & {
    className?: string;
}) {
    return (
        <DialogPrimitive.DialogTitle
            className={cn(
                'text-lg font-semibold leading-none tracking-tight',
                className,
            )}
            {...props}
        />
    );
}

function DialogDescription({
    className,
    ...props
}: React.ComponentProps<typeof DialogPrimitive.DialogDescription> & {
    className?: string;
}) {
    return (
        <DialogPrimitive.DialogDescription
            className={cn('text-sm text-muted-foreground', className)}
            {...props}
        />
    );
}

export {
    Dialog,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
};
