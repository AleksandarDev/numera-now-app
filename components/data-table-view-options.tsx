'use client';

import type { Column, Table } from '@tanstack/react-table';
import { Columns3 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuCheckboxItem,
    DropdownMenuContent,
    DropdownMenuGroup,
    DropdownMenuLabel,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

/** The label for a column in menus: `meta.label`, else a string header. */
export function getColumnLabel<TData>(column: Column<TData, unknown>) {
    const { header, meta } = column.columnDef;
    return meta?.label ?? (typeof header === 'string' ? header : undefined);
}

/** A "Columns" menu to show or hide the table's columns. */
export function DataTableViewOptions<TData>({
    table,
}: {
    table: Table<TData>;
}) {
    const columns = table
        .getAllLeafColumns()
        .filter((column) => column.getCanHide() && getColumnLabel(column));

    if (columns.length < 2) return null;

    return (
        <DropdownMenu>
            <DropdownMenuTrigger
                render={
                    <Button
                        variant="outline"
                        size="sm"
                        aria-label="Show or hide columns"
                    />
                }
            >
                <Columns3 aria-hidden="true" className="size-4" />
                <span className="hidden sm:inline">Columns</span>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-44">
                <DropdownMenuGroup>
                    <DropdownMenuLabel>Show columns</DropdownMenuLabel>
                    {columns.map((column) => (
                        <DropdownMenuCheckboxItem
                            key={column.id}
                            value={column.id}
                            checked={column.getIsVisible()}
                            // Keep at least one column on screen.
                            disabled={
                                column.getIsVisible() &&
                                columns.filter((c) => c.getIsVisible())
                                    .length === 1
                            }
                            onCheckedChange={(checked) =>
                                column.toggleVisibility(Boolean(checked))
                            }
                        >
                            {getColumnLabel(column)}
                        </DropdownMenuCheckboxItem>
                    ))}
                </DropdownMenuGroup>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
