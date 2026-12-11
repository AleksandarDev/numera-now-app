'use client';

import * as TooltipPrimitive from '@ui-sdk/react/tooltip';
import type * as React from 'react';

import { withPopupContainer } from '@/components/ui/popup-container';
import { cn } from '@/lib/utils';

// No provider: UI SDK groups tooltips on its own. Once one is open, or closed
// less than 400ms ago, the next opens at once. Set `delay` per tooltip.
const Tooltip = withPopupContainer(TooltipPrimitive.Tooltip);

const TooltipTrigger = TooltipPrimitive.TooltipTrigger;

function TooltipContent({
    className,
    sideOffset = 4,
    ...props
}: React.ComponentProps<typeof TooltipPrimitive.TooltipContent> & {
    className?: string;
}) {
    return (
        <TooltipPrimitive.TooltipContent
            sideOffset={sideOffset}
            className={cn(
                'origin-[var(--transform-origin)] overflow-hidden rounded-md border bg-popover px-3 py-1.5 text-sm text-popover-foreground shadow-md transition-[opacity,transform] duration-150 data-[ending-style]:scale-95 data-[starting-style]:scale-95 data-[ending-style]:opacity-0 data-[starting-style]:opacity-0 data-[instant]:transition-none motion-reduce:transition-none',
                className,
            )}
            {...props}
        />
    );
}

export { Tooltip, TooltipContent, TooltipTrigger };
