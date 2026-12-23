'use client';

import {
    type ColumnDef,
    type ColumnFiltersState,
    flexRender,
    getCoreRowModel,
    getFilteredRowModel,
    getPaginationRowModel,
    getSortedRowModel,
    type PaginationState,
    type Row,
    type RowData,
    type RowSelectionState,
    type SortingState,
    type Table as TanstackTable,
    type Updater,
    useReactTable,
    type VisibilityState,
} from '@tanstack/react-table';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { parseAsInteger, useQueryState } from 'nuqs';
import * as React from 'react';
import { DataTableBulkBar } from '@/components/data-table-bulk-bar';
import { DataTableColumnHeader } from '@/components/data-table-column-header';
import { DataTableViewOptions } from '@/components/data-table-view-options';
import { EmptyState } from '@/components/empty-state';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from '@/components/ui/table';
import { useMediaQuery } from '@/hooks/use-media-query';
import { PAGE_SIZES, type ServerTableState } from '@/hooks/use-server-table';
import { cn } from '@/lib/utils';

declare module '@tanstack/react-table' {
    interface ColumnMeta<TData extends RowData, TValue> {
        /** The column's name in the columns menu, when `header` isn't a string. */
        label?: string;
        /** Right-align numbers and amounts. */
        align?: 'left' | 'right';
        headerClassName?: string;
        cellClassName?: string;
    }
}

/** Rows per page in the mobile card list when the table sizes pages to the screen. */
const CARD_PAGE_SIZE = 20;
const SKELETON_ROWS = ['a', 'b', 'c', 'd', 'e', 'f'];
const SELECT_COLUMN_ID = 'select';

/** A page of rows from the server, and what it's a page of. */
export type LoadedPage = {
    page: number;
    hasNextPage: boolean;
    /** The request that `data` answers. */
    key: string;
    /** The filters `data` matches, without page and sort order. */
    filterKey: string;
};

interface DataTableProps<TData, TValue> {
    columns: ColumnDef<TData, TValue>[];
    data: TData[];
    /** A stable id per row, so the selection survives sorting and refetches. */
    getRowId?: (row: TData) => string;
    /** Opens the row. Rows are focusable and open on Enter as well. */
    onRowClick?: (row: Row<TData>) => void;
    /** Rows that can't be opened get no pointer and ignore clicks. */
    canClickRow?: (row: TData) => boolean;
    /**
     * Actions for the selected rows. When set, every row gets a checkbox and
     * a bar with these actions floats at the bottom while rows are selected.
     */
    bulkActions?: (
        rows: TData[],
        clearSelection: () => void,
    ) => React.ReactNode;
    /** Content of a row's card in the list shown below the `md` breakpoint. */
    renderCard?: (row: Row<TData>) => React.ReactNode;
    /** Search and filters, shown above the table next to the columns menu. */
    toolbar?: React.ReactNode;
    /** Active filters, shown under the toolbar. */
    chips?: React.ReactNode;
    /** First load: shows placeholder rows. */
    isLoading?: boolean;
    /** Work in progress on the rows, e.g. a bulk delete: dims the table. */
    busy?: boolean;
    getRowClassName?: (row: TData) => string;
    /** Fit as many rows as the screen has room for, instead of a page size picker. */
    autoPageSize?: boolean;
    rowHeight?: number;
    /** Prefix for the page and page size in the URL. */
    paginationKey?: string;
    /** Rows per page until the user picks another size; one of 10, 25, 50, 100. */
    defaultPageSize?: number;
    /** Returns to page 1 whenever this changes, e.g. server-side filters. */
    pageResetKey?: string;
    columnFilters?: ColumnFiltersState;
    onColumnFiltersChange?: (updater: Updater<ColumnFiltersState>) => void;
    /**
     * Pages, sorts and filters on the server: `data` is one page, from
     * `useServerTable`'s state. The selection carries across pages, so it
     * needs `getRowId`, and starts over when the filters change.
     */
    server?: ServerTableState & {
        loaded: LoadedPage | undefined;
        /** Another page is on its way; `data` still shows the last one. */
        isUpdating: boolean;
    };
    /** Columns hidden until the user shows them. */
    initialColumnVisibility?: VisibilityState;
    emptyState?: React.ReactNode;
    /**
     * Groups rows that sit next to each other, e.g. by month. Each group on
     * the page starts with a header: a sticky row in the table, a heading in
     * the card list. Keep the rows in group order for one header per group.
     */
    getGroupKey?: (row: TData) => string;
    /** The group's header; the key itself when not set. */
    renderGroupHeader?: (key: string) => React.ReactNode;
}

type RowGroup<TData> = {
    /** Null when the table isn't grouped. */
    key: string | null;
    rows: Row<TData>[];
};

/** The page's rows, split wherever the group key changes. */
function groupRows<TData>(
    rows: Row<TData>[],
    getGroupKey: ((row: TData) => string) | undefined,
): RowGroup<TData>[] {
    if (!getGroupKey) return [{ key: null, rows }];

    const groups: RowGroup<TData>[] = [];
    for (const row of rows) {
        const key = getGroupKey(row.original);
        const last = groups.at(-1);
        if (last && last.key === key) {
            last.rows.push(row);
        } else {
            groups.push({ key, rows: [row] });
        }
    }
    return groups;
}

/** The "select all" checkbox: checked, unchecked or partly checked. */
function getPageSelectionState<TData>(table: TanstackTable<TData>) {
    if (table.getIsAllPageRowsSelected()) return true;
    return table.getIsSomePageRowsSelected() ? 'indeterminate' : false;
}

function getSelectColumn<TData, TValue>(): ColumnDef<TData, TValue> {
    return {
        id: SELECT_COLUMN_ID,
        header: ({ table }) => (
            <Checkbox
                checked={getPageSelectionState(table)}
                onCheckedChange={(value) =>
                    table.toggleAllPageRowsSelected(Boolean(value))
                }
                aria-label="Select all rows on this page"
            />
        ),
        cell: ({ row }) => (
            <Checkbox
                checked={row.getIsSelected()}
                onCheckedChange={(value) => row.toggleSelected(Boolean(value))}
                aria-label="Select row"
            />
        ),
        enableSorting: false,
        enableHiding: false,
        meta: { headerClassName: 'w-10', cellClassName: 'w-10' },
    };
}

/** Column visibility, remembered per table on this device. */
function useColumnVisibility(
    tableKey: string | undefined,
    initial: VisibilityState | undefined,
) {
    const storageKey = tableKey ? `numera.table.${tableKey}.columns` : null;
    const initialRef = React.useRef(initial ?? {});
    const [visibility, setVisibility] = React.useState<VisibilityState>(
        initialRef.current,
    );

    React.useEffect(() => {
        if (!storageKey) return;
        try {
            const saved = window.localStorage.getItem(storageKey);
            if (saved) {
                setVisibility({ ...initialRef.current, ...JSON.parse(saved) });
            }
        } catch {
            // Unreadable storage: keep the defaults.
        }
    }, [storageKey]);

    const update = React.useCallback(
        (updater: Updater<VisibilityState>) => {
            setVisibility((prev) => {
                const next =
                    typeof updater === 'function' ? updater(prev) : updater;
                if (storageKey) {
                    try {
                        window.localStorage.setItem(
                            storageKey,
                            JSON.stringify(next),
                        );
                    } catch {
                        // Storage full or blocked: the choice lasts this visit.
                    }
                }
                return next;
            });
        },
        [storageKey],
    );

    return [visibility, update] as const;
}

type SeenRow<TData> = { row: TData; page: number; index: number };

/**
 * The rows seen on the pages of a server-paged list, so the selected ones
 * stay at hand after leaving their page. Stays empty when paging is done in
 * the browser, where every row is loaded.
 */
function useSeenRows<TData>(
    data: TData[],
    loaded: LoadedPage | undefined,
    getRowId: ((row: TData) => string) | undefined,
    setRowSelection: React.Dispatch<React.SetStateAction<RowSelectionState>>,
) {
    const [seen, setSeen] = React.useState<ReadonlyMap<string, SeenRow<TData>>>(
        new Map(),
    );
    const last = React.useRef<{ loaded: LoadedPage; ids: string[] }>(null);
    const getId = React.useRef(getRowId);
    getId.current = getRowId;

    React.useEffect(() => {
        if (!loaded) return;
        const rows = new Map(
            data.map((row, index) => [
                getId.current?.(row) ?? String(index),
                { row, page: loaded.page, index },
            ]),
        );
        const previous = last.current;
        last.current = { loaded, ids: [...rows.keys()] };

        // Other filters are another list: don't act on rows it doesn't show.
        if (previous && previous.loaded.filterKey !== loaded.filterKey) {
            setRowSelection({});
            setSeen(rows);
            return;
        }

        // The same page without a row it had: deleted, or no longer a match.
        const gone =
            previous?.loaded.key === loaded.key
                ? previous.ids.filter((id) => !rows.has(id))
                : [];
        if (gone.length > 0) {
            setRowSelection((selection) => {
                const kept = { ...selection };
                for (const id of gone) delete kept[id];
                return kept;
            });
        }
        setSeen((before) => {
            const next = new Map([...before, ...rows]);
            for (const id of gone) next.delete(id);
            return next;
        });
    }, [data, loaded, setRowSelection]);

    return seen;
}

const shouldIgnoreRowClick = (target: HTMLElement | null) =>
    Boolean(
        target?.closest(
            'button, a, input, select, textarea, label, [role="button"], [role="menuitem"], [role="checkbox"], [data-row-interactive]',
        ),
    );

function getAriaSort<TData>(table: TanstackTable<TData>, columnId: string) {
    const column = table.getColumn(columnId);
    if (!column?.getCanSort()) return undefined;
    const sorted = column.getIsSorted();
    return sorted === 'asc'
        ? 'ascending'
        : sorted === 'desc'
          ? 'descending'
          : 'none';
}

export function DataTable<TData, TValue>({
    columns,
    data,
    getRowId,
    onRowClick,
    canClickRow,
    bulkActions,
    renderCard,
    toolbar,
    chips,
    isLoading = false,
    busy = false,
    getRowClassName,
    autoPageSize = false,
    rowHeight = 48,
    paginationKey,
    defaultPageSize = PAGE_SIZES[0],
    pageResetKey,
    columnFilters: columnFiltersProp,
    onColumnFiltersChange,
    server,
    initialColumnVisibility,
    emptyState,
    getGroupKey,
    renderGroupHeader,
}: DataTableProps<TData, TValue>) {
    const isDesktop = useMediaQuery('(min-width: 768px)', true);
    const cardMode = Boolean(renderCard) && !isDesktop;
    const selectable = Boolean(bulkActions);

    const wrapperRef = React.useRef<HTMLDivElement>(null);
    const footerRef = React.useRef<HTMLDivElement>(null);

    const [internalSorting, setInternalSorting] = React.useState<SortingState>(
        [],
    );
    const sorting = server?.sorting ?? internalSorting;
    const [internalColumnFilters, setInternalColumnFilters] =
        React.useState<ColumnFiltersState>([]);
    const [rowSelection, setRowSelection] = React.useState<RowSelectionState>(
        {},
    );
    const [columnVisibility, setColumnVisibility] = useColumnVisibility(
        paginationKey,
        initialColumnVisibility,
    );
    const columnFilters = columnFiltersProp ?? internalColumnFilters;
    const handleColumnFiltersChange =
        onColumnFiltersChange ?? setInternalColumnFilters;

    const [page, setPage] = useQueryState(
        paginationKey ? `${paginationKey}Page` : 'page',
        parseAsInteger.withDefault(1),
    );
    const [pageSizeParam, setPageSizeParam] = useQueryState(
        paginationKey ? `${paginationKey}PageSize` : 'pageSize',
        parseAsInteger.withDefault(defaultPageSize),
    );
    // Null until the table has been measured.
    const [fittedPageSize, setFittedPageSize] = React.useState<number | null>(
        null,
    );

    const pageSize = autoPageSize
        ? cardMode
            ? CARD_PAGE_SIZE
            : (fittedPageSize ?? PAGE_SIZES[0])
        : (server?.pageSize ?? Math.max(1, pageSizeParam));
    const pageIndex = Math.max(0, (server?.page ?? page) - 1);
    const pagination = React.useMemo<PaginationState>(
        () => ({ pageIndex, pageSize }),
        [pageIndex, pageSize],
    );

    // The server needs to know how many rows to send.
    const reportPageSize = server?.setFittedPageSize;
    const isMeasured = cardMode || fittedPageSize !== null;
    React.useEffect(() => {
        if (autoPageSize && isMeasured) reportPageSize?.(pageSize);
    }, [autoPageSize, isMeasured, pageSize, reportPageSize]);

    const handlePaginationChange = React.useCallback(
        (updater: Updater<PaginationState>) => {
            const next =
                typeof updater === 'function' ? updater(pagination) : updater;
            void setPage(next.pageIndex > 0 ? next.pageIndex + 1 : null);
            if (!autoPageSize && next.pageSize !== pagination.pageSize) {
                void setPageSizeParam(
                    next.pageSize === defaultPageSize ? null : next.pageSize,
                );
            }
        },
        [autoPageSize, defaultPageSize, pagination, setPage, setPageSizeParam],
    );

    const tableColumns = React.useMemo(
        () =>
            selectable
                ? [getSelectColumn<TData, TValue>(), ...columns]
                : columns,
        [columns, selectable],
    );

    const table = useReactTable({
        data,
        columns: tableColumns,
        getRowId: getRowId ? (row) => getRowId(row) : undefined,
        getCoreRowModel: getCoreRowModel(),
        ...(server
            ? {
                  manualPagination: true,
                  manualSorting: true,
                  manualFiltering: true,
                  enableMultiSort: false,
                  // Unknown: the server only says whether there's a next page.
                  pageCount: -1,
              }
            : {
                  getPaginationRowModel: getPaginationRowModel(),
                  getSortedRowModel: getSortedRowModel(),
                  getFilteredRowModel: getFilteredRowModel(),
              }),
        // Page resets are handled below, so a background refetch keeps the page.
        autoResetPageIndex: false,
        enableRowSelection: selectable,
        onSortingChange: server?.setSorting ?? setInternalSorting,
        onColumnFiltersChange: handleColumnFiltersChange,
        onRowSelectionChange: setRowSelection,
        onColumnVisibilityChange: setColumnVisibility,
        onPaginationChange: handlePaginationChange,
        state: {
            sorting,
            columnFilters,
            rowSelection,
            columnVisibility,
            pagination,
        },
    });

    const isServerPaged = Boolean(server);
    const seenRows = useSeenRows(
        data,
        server?.loaded,
        getRowId,
        setRowSelection,
    );

    // A new search, filter or sort order starts again from page 1. On the
    // server, `useServerTable` sees to it.
    const resetSignature = JSON.stringify([
        columnFilters,
        sorting,
        pageResetKey ?? null,
    ]);
    const lastResetSignature = React.useRef(resetSignature);
    React.useEffect(() => {
        if (lastResetSignature.current === resetSignature) return;
        lastResetSignature.current = resetSignature;
        if (!isServerPaged) void setPage(null);
    }, [isServerPaged, resetSignature, setPage]);

    // Stay within the pages there are, e.g. after deleting the last rows.
    const pageCount = table.getPageCount();
    React.useEffect(() => {
        if (isServerPaged || isLoading || pageCount === 0) return;
        if (pagination.pageIndex >= pageCount) {
            void setPage(pageCount > 1 ? pageCount : null);
        }
    }, [isServerPaged, isLoading, pageCount, pagination.pageIndex, setPage]);

    // The bulk bar can make the page scroll and the toolbar wrap. Rows
    // shouldn't change pages because of it while some are being selected.
    const hasSelection = Object.values(rowSelection).some(Boolean);
    const fitPageSize = React.useCallback(() => {
        if (!autoPageSize || cardMode || hasSelection) return;
        const wrapper = wrapperRef.current;
        if (!wrapper) return;

        const rect = wrapper.getBoundingClientRect();
        const headerHeight =
            wrapper.querySelector('thead')?.getBoundingClientRect().height ?? 0;
        // Everything under the rows: the pager, then the padding of each
        // surrounding box up to <main>, whose padding leaves room for the
        // mobile tab bar. The bulk bar doesn't count; it only shows while
        // rows are selected.
        const root = wrapper.parentElement;
        const footer = footerRef.current;
        let below = footer
            ? footer.getBoundingClientRect().bottom - rect.bottom
            : 0;
        let node: HTMLElement | null = root;
        while (node?.parentElement && node.tagName !== 'MAIN') {
            const parent: HTMLElement = node.parentElement;
            if (parent.tagName === 'MAIN') {
                below += Number.parseFloat(
                    getComputedStyle(parent).paddingBottom,
                );
            } else {
                below +=
                    parent.getBoundingClientRect().bottom -
                    node.getBoundingClientRect().bottom;
            }
            node = parent;
        }
        const available =
            window.innerHeight -
            (rect.top + window.scrollY) -
            headerHeight -
            below -
            // Table borders, plus a little room for rounding.
            6;
        setFittedPageSize(Math.max(5, Math.floor(available / rowHeight)));
    }, [autoPageSize, cardMode, hasSelection, rowHeight]);

    React.useEffect(() => {
        if (!autoPageSize || cardMode) return;
        fitPageSize();
        window.addEventListener('resize', fitPageSize);
        const observer = new ResizeObserver(fitPageSize);
        if (footerRef.current) observer.observe(footerRef.current);
        return () => {
            window.removeEventListener('resize', fitPageSize);
            observer.disconnect();
        };
    }, [autoPageSize, cardMode, fitPageSize]);

    const rows = table.getRowModel().rows;
    const rowGroups = groupRows(rows, getGroupKey);
    const visibleColumns = table.getVisibleLeafColumns();
    const selectedOnPage = table
        .getFilteredSelectedRowModel()
        .rows.map((row) => row.original);
    // In list order, with the newest copy of the rows on this page.
    const selectedRows = isServerPaged
        ? Object.keys(rowSelection)
              .flatMap((id) => (rowSelection[id] && seenRows.get(id)) || [])
              .sort((a, b) => a.page - b.page || a.index - b.index)
              .map(({ row }) => row)
        : selectedOnPage;
    const clearSelection = () => table.resetRowSelection();
    const isClickable = (row: Row<TData>) =>
        Boolean(onRowClick) && (canClickRow?.(row.original) ?? true);

    const rowInteraction = (row: Row<TData>) =>
        isClickable(row)
            ? {
                  tabIndex: 0,
                  onClick: (event: React.MouseEvent<HTMLElement>) => {
                      if (shouldIgnoreRowClick(event.target as HTMLElement)) {
                          return;
                      }
                      onRowClick?.(row);
                  },
                  onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => {
                      if (event.target !== event.currentTarget) return;
                      if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault();
                          onRowClick?.(row);
                      }
                  },
              }
            : {};

    // Clicking around a row's checkbox selects it too: a bigger target.
    const toggleFromCell =
        (row: Row<TData>) => (event: React.MouseEvent<HTMLElement>) => {
            if ((event.target as HTMLElement).closest('button')) return;
            row.toggleSelected();
        };

    const empty = emptyState ?? (
        <EmptyState
            title={columnFilters.length > 0 ? 'No matches' : 'Nothing here yet'}
            description={
                columnFilters.length > 0 ? 'Try a different search.' : undefined
            }
        />
    );

    const isUpdating = server?.isUpdating ?? false;
    const hasNextPage = server
        ? (server.loaded?.hasNextPage ?? false)
        : table.getCanNextPage();
    const showPager =
        !isLoading &&
        (server ? hasNextPage || pagination.pageIndex > 0 : pageCount > 1);
    const showPageSize =
        !autoPageSize &&
        !isLoading &&
        (data.length > PAGE_SIZES[0] || (isServerPaged && showPager));

    return (
        <div className="flex flex-col gap-3">
            {(toolbar || !cardMode) && (
                <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">{toolbar}</div>
                    {!cardMode && <DataTableViewOptions table={table} />}
                </div>
            )}
            {chips}

            <div
                ref={wrapperRef}
                aria-busy={isLoading || busy || isUpdating}
                className={cn(
                    'transition-opacity',
                    busy && 'pointer-events-none opacity-60',
                    // Only once it takes a moment, so quick pages don't blink.
                    isUpdating && 'opacity-60 delay-200',
                )}
            >
                {cardMode && renderCard ? (
                    <ul className="divide-y rounded-md border">
                        {selectable && rows.length > 0 && (
                            <li className="flex items-center gap-3 px-3 py-2 text-sm text-muted-foreground">
                                <Checkbox
                                    checked={getPageSelectionState(table)}
                                    onCheckedChange={(value) =>
                                        table.toggleAllPageRowsSelected(
                                            Boolean(value),
                                        )
                                    }
                                    aria-label="Select all rows on this page"
                                />
                                Select all
                            </li>
                        )}
                        {isLoading ? (
                            SKELETON_ROWS.map((key) => (
                                <li key={key} className="space-y-2 p-3">
                                    <Skeleton className="h-4 w-2/3" />
                                    <Skeleton className="h-3 w-1/3" />
                                </li>
                            ))
                        ) : rows.length ? (
                            rowGroups.map((group, groupIndex) => (
                                <React.Fragment
                                    key={
                                        group.key === null
                                            ? 'rows'
                                            : `${groupIndex}-${group.key}`
                                    }
                                >
                                    {group.key !== null && (
                                        <li className="sticky top-0 z-[1] bg-muted px-3 py-2 text-sm first:rounded-t-md">
                                            {renderGroupHeader?.(group.key) ??
                                                group.key}
                                        </li>
                                    )}
                                    {group.rows.map((row) => (
                                        <li
                                            key={row.id}
                                            data-state={
                                                row.getIsSelected()
                                                    ? 'selected'
                                                    : undefined
                                            }
                                            className={cn(
                                                'flex items-start gap-3 p-3 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring data-[state=selected]:bg-muted',
                                                isClickable(row) &&
                                                    'cursor-pointer active:bg-muted/50',
                                                getRowClassName?.(row.original),
                                            )}
                                            {...rowInteraction(row)}
                                        >
                                            {selectable && (
                                                // biome-ignore lint/a11y/noLabelWithoutControl: the checkbox inside is the control; the label widens its touch target
                                                <label className="-m-3 mr-0 flex self-stretch p-3 pr-0">
                                                    <Checkbox
                                                        className="mt-0.5"
                                                        checked={row.getIsSelected()}
                                                        onCheckedChange={(
                                                            value,
                                                        ) =>
                                                            row.toggleSelected(
                                                                Boolean(value),
                                                            )
                                                        }
                                                        aria-label="Select row"
                                                    />
                                                </label>
                                            )}
                                            <div className="min-w-0 flex-1">
                                                {renderCard(row)}
                                            </div>
                                        </li>
                                    ))}
                                </React.Fragment>
                            ))
                        ) : (
                            <li>{empty}</li>
                        )}
                    </ul>
                ) : (
                    <div className="rounded-md border">
                        <Table
                            containerClassName={cn(
                                'rounded-md',
                                // Long pages scroll inside the table, so the
                                // header stays in view.
                                !autoPageSize &&
                                    'md:max-h-[calc(100dvh-12rem)]',
                            )}
                        >
                            <TableHeader className="[&_tr]:border-0">
                                {table.getHeaderGroups().map((headerGroup) => (
                                    <TableRow
                                        key={headerGroup.id}
                                        className="hover:bg-transparent"
                                    >
                                        {headerGroup.headers.map((header) => {
                                            const { columnDef } = header.column;
                                            return (
                                                <TableHead
                                                    key={header.id}
                                                    aria-sort={getAriaSort(
                                                        table,
                                                        header.column.id,
                                                    )}
                                                    className={cn(
                                                        'sticky top-0 z-10 h-10 bg-card text-sm shadow-[inset_0_-1px_0_hsl(var(--border))]',
                                                        columnDef.meta
                                                            ?.align ===
                                                            'right' &&
                                                            'text-right',
                                                        columnDef.meta
                                                            ?.headerClassName,
                                                    )}
                                                >
                                                    {header.isPlaceholder ? null : typeof columnDef.header ===
                                                      'string' ? (
                                                        <DataTableColumnHeader
                                                            column={
                                                                header.column
                                                            }
                                                            title={
                                                                columnDef.header
                                                            }
                                                        />
                                                    ) : (
                                                        flexRender(
                                                            columnDef.header,
                                                            header.getContext(),
                                                        )
                                                    )}
                                                </TableHead>
                                            );
                                        })}
                                    </TableRow>
                                ))}
                            </TableHeader>
                            {!isLoading && rows.length > 0 ? (
                                rowGroups.map((group, groupIndex) => (
                                    // Each group is its own row group, headed by a sticky row.
                                    <TableBody
                                        key={
                                            group.key === null
                                                ? 'rows'
                                                : `${groupIndex}-${group.key}`
                                        }
                                    >
                                        {group.key !== null && (
                                            <TableRow className="hover:bg-transparent">
                                                <TableHead
                                                    scope="rowgroup"
                                                    colSpan={
                                                        visibleColumns.length
                                                    }
                                                    className="sticky top-10 z-[5] h-auto bg-muted px-4 py-2 text-sm font-normal"
                                                >
                                                    {/* Stays in view when the table scrolls sideways. */}
                                                    <div className="sticky left-4 w-fit">
                                                        {renderGroupHeader?.(
                                                            group.key,
                                                        ) ?? group.key}
                                                    </div>
                                                </TableHead>
                                            </TableRow>
                                        )}
                                        {group.rows.map((row) => (
                                            <TableRow
                                                key={row.id}
                                                data-state={
                                                    row.getIsSelected()
                                                        ? 'selected'
                                                        : undefined
                                                }
                                                className={cn(
                                                    'focus-visible:bg-muted/50 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring',
                                                    isClickable(row) &&
                                                        'cursor-pointer',
                                                    getRowClassName?.(
                                                        row.original,
                                                    ),
                                                )}
                                                {...rowInteraction(row)}
                                            >
                                                {row
                                                    .getVisibleCells()
                                                    .map((cell) => {
                                                        const meta =
                                                            cell.column
                                                                .columnDef.meta;
                                                        const isSelect =
                                                            cell.column.id ===
                                                            SELECT_COLUMN_ID;
                                                        return (
                                                            <TableCell
                                                                key={cell.id}
                                                                data-row-interactive={
                                                                    isSelect ||
                                                                    undefined
                                                                }
                                                                onClick={
                                                                    isSelect
                                                                        ? toggleFromCell(
                                                                              row,
                                                                          )
                                                                        : undefined
                                                                }
                                                                className={cn(
                                                                    'px-4 py-2',
                                                                    isSelect &&
                                                                        'cursor-default',
                                                                    meta?.align ===
                                                                        'right' &&
                                                                        'text-right',
                                                                    meta?.cellClassName,
                                                                )}
                                                            >
                                                                {flexRender(
                                                                    cell.column
                                                                        .columnDef
                                                                        .cell,
                                                                    cell.getContext(),
                                                                )}
                                                            </TableCell>
                                                        );
                                                    })}
                                            </TableRow>
                                        ))}
                                    </TableBody>
                                ))
                            ) : (
                                <TableBody>
                                    {isLoading ? (
                                        SKELETON_ROWS.map((key) => (
                                            <TableRow
                                                key={key}
                                                className="hover:bg-transparent"
                                            >
                                                {visibleColumns.map(
                                                    (column) => (
                                                        <TableCell
                                                            key={column.id}
                                                            className="px-4 py-3"
                                                        >
                                                            {column.id ===
                                                                SELECT_COLUMN_ID ||
                                                            column.id ===
                                                                'actions' ? null : (
                                                                <Skeleton className="h-4 w-full max-w-32" />
                                                            )}
                                                        </TableCell>
                                                    ),
                                                )}
                                            </TableRow>
                                        ))
                                    ) : (
                                        <TableRow className="hover:bg-transparent">
                                            <TableCell
                                                colSpan={visibleColumns.length}
                                            >
                                                {empty}
                                            </TableCell>
                                        </TableRow>
                                    )}
                                </TableBody>
                            )}
                        </Table>
                    </div>
                )}
            </div>

            <div
                ref={footerRef}
                className={cn(
                    'flex flex-wrap items-center justify-between gap-3',
                    // A steady height, so fitting rows to the screen doesn't jump.
                    autoPageSize && 'min-h-9',
                    !showPageSize && !showPager && !autoPageSize && 'hidden',
                )}
            >
                {showPageSize ? (
                    <div className="flex items-center gap-2 text-sm text-muted-foreground">
                        <span id={`${paginationKey ?? 'table'}-page-size`}>
                            Rows per page
                        </span>
                        <Select
                            value={String(pageSize)}
                            onValueChange={(value) => {
                                if (value) table.setPageSize(Number(value));
                            }}
                        >
                            <SelectTrigger
                                aria-labelledby={`${paginationKey ?? 'table'}-page-size`}
                                className="h-8 w-[4.5rem]"
                            >
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                {PAGE_SIZES.map((size) => (
                                    <SelectItem key={size} value={String(size)}>
                                        {size}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </div>
                ) : (
                    <span />
                )}
                {showPager && (
                    <div className="flex items-center gap-2">
                        <span className="text-sm tabular-nums text-muted-foreground">
                            Page {pagination.pageIndex + 1}
                        </span>
                        <Button
                            variant="outline"
                            size="sm"
                            className="px-2"
                            aria-label="Previous page"
                            onClick={() => table.previousPage()}
                            disabled={!table.getCanPreviousPage()}
                        >
                            <ChevronLeft className="size-4" />
                        </Button>
                        <Button
                            variant="outline"
                            size="sm"
                            className="px-2"
                            aria-label="Next page"
                            onClick={() => {
                                // The last page isn't known until it's here.
                                if (!isUpdating) table.nextPage();
                            }}
                            disabled={!hasNextPage}
                        >
                            <ChevronRight className="size-4" />
                        </Button>
                    </div>
                )}
            </div>

            {selectable && selectedRows.length > 0 && (
                <DataTableBulkBar
                    count={selectedRows.length}
                    elsewhere={selectedRows.length - selectedOnPage.length}
                    onClear={clearSelection}
                >
                    {bulkActions?.(selectedRows, clearSelection)}
                </DataTableBulkBar>
            )}
        </div>
    );
}
