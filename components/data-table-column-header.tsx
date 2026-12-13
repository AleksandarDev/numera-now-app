'use client';

import type { Column } from '@tanstack/react-table';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

type DataTableColumnHeaderProps<TData, TValue> = {
    column: Column<TData, TValue>;
    title: ReactNode;
    className?: string;
};

/**
 * A column title. Sortable columns get a button that cycles ascending,
 * descending and unsorted, with an icon for the current order. The table
 * sets `aria-sort` on the header cell.
 */
export function DataTableColumnHeader<TData, TValue>({
    column,
    title,
    className,
}: DataTableColumnHeaderProps<TData, TValue>) {
    const alignRight = column.columnDef.meta?.align === 'right';

    if (!column.getCanSort()) {
        return <span className={className}>{title}</span>;
    }

    const sorted = column.getIsSorted();
    const Icon =
        sorted === 'asc'
            ? ArrowUp
            : sorted === 'desc'
              ? ArrowDown
              : ArrowUpDown;

    return (
        <button
            type="button"
            onClick={column.getToggleSortingHandler()}
            className={cn(
                '-mx-2 inline-flex h-8 items-center gap-1 rounded-md px-2 transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                sorted && 'text-foreground',
                alignRight && 'flex-row-reverse',
                className,
            )}
        >
            {title}
            <Icon
                aria-hidden="true"
                className={cn('size-3.5 shrink-0', !sorted && 'opacity-40')}
            />
        </button>
    );
}
