'use client';

import * as PopoverPrimitive from '@ui-sdk/react/popover';
import type * as React from 'react';

import { withPopupContainer } from '@/components/ui/popup-container';
import { cn } from '@/lib/utils';

const Popover = withPopupContainer(PopoverPrimitive.Popover);

const PopoverTrigger = PopoverPrimitive.PopoverTrigger;

const PopoverClose = PopoverPrimitive.PopoverClose;

/**
 * The floating panel. Renders in the browser's top layer, so it needs no
 * portal or z-index. To position it against something other than the
 * trigger, pass `anchor` (an element, a selector or a point).
 */
function PopoverContent({
    className,
    align = 'center',
    sideOffset = 4,
    ...props
}: React.ComponentProps<typeof PopoverPrimitive.PopoverContent> & {
    className?: string;
}) {
    return (
        <PopoverPrimitive.PopoverContent
            align={align}
            sideOffset={sideOffset}
            className={cn(
                'w-72 origin-[var(--transform-origin)] rounded-md border bg-popover p-4 text-popover-foreground shadow-md outline-none transition-[opacity,transform] duration-150 data-[ending-style]:scale-95 data-[starting-style]:scale-95 data-[ending-style]:opacity-0 data-[starting-style]:opacity-0 motion-reduce:transition-none',
                className,
            )}
            {...props}
        />
    );
}

export { Popover, PopoverClose, PopoverContent, PopoverTrigger };
