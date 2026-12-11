'use client';

import {
    Tabs,
    TabsList as TabsListPrimitive,
    TabsPanel,
    TabsTab,
} from '@ui-sdk/react/tabs';
import type * as React from 'react';

import { cn } from '@/lib/utils';

type WithClassName<P> = Omit<P, 'className'> & { className?: string };

function TabsList({
    className,
    ...props
}: WithClassName<React.ComponentProps<typeof TabsListPrimitive>>) {
    return (
        <TabsListPrimitive
            className={cn(
                'inline-flex h-10 items-center justify-center rounded-md bg-muted p-1 text-muted-foreground',
                className,
            )}
            {...props}
        />
    );
}

function TabsTrigger({
    className,
    ...props
}: WithClassName<React.ComponentProps<typeof TabsTab>>) {
    return (
        <TabsTab
            className={cn(
                'inline-flex items-center justify-center whitespace-nowrap rounded-sm px-3 py-1.5 text-sm font-medium ring-offset-background transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 data-[disabled]:pointer-events-none data-[disabled]:opacity-50 data-[selected]:bg-background data-[selected]:text-foreground data-[selected]:shadow-sm',
                className,
            )}
            {...props}
        />
    );
}

function TabsContent({
    className,
    ...props
}: WithClassName<React.ComponentProps<typeof TabsPanel>>) {
    return (
        <TabsPanel
            className={cn(
                'mt-2 ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
                className,
            )}
            {...props}
        />
    );
}

export { Tabs, TabsContent, TabsList, TabsTrigger };
