'use client';

import type { SortingState } from '@tanstack/react-table';
import { parseAsInteger, useQueryState } from 'nuqs';
import {
    type Dispatch,
    type SetStateAction,
    useCallback,
    useEffect,
    useRef,
    useState,
} from 'react';

/** Rows per page a table offers; the first is the default. */
export const PAGE_SIZES = [10, 25, 50, 100];

/** How long a table waits for its height to settle before asking again. */
const FIT_DELAY_MS = 200;

/** Where a table that pages on the server is: what to ask the server for. */
export type ServerTableState = {
    page: number;
    /** Null until the table has measured how many rows fit. */
    pageSize: number | null;
    sorting: SortingState;
    setPage: (page: number) => void;
    setSorting: Dispatch<SetStateAction<SortingState>>;
    /** For the table: how many rows fit on the screen. */
    setFittedPageSize: (pageSize: number) => void;
};

/**
 * The page, page size and sort order of a `DataTable` whose rows come from
 * the server one page at a time. Pass it to the table's `server` prop with
 * the page that was loaded.
 */
export function useServerTable({
    paginationKey,
    filterKey,
    isReady = true,
    autoPageSize = false,
}: {
    /** The table's `paginationKey`: the prefix of the page in the URL. */
    paginationKey: string;
    /** Changes with the filters. A new filter or sort order starts at page 1. */
    filterKey: string;
    /** False while the filters are still being worked out. */
    isReady?: boolean;
    /** The table's `autoPageSize`. */
    autoPageSize?: boolean;
}): ServerTableState {
    const [pageParam, setPageParam] = useQueryState(
        `${paginationKey}Page`,
        parseAsInteger.withDefault(1),
    );
    const [pageSizeParam] = useQueryState(
        `${paginationKey}PageSize`,
        parseAsInteger.withDefault(PAGE_SIZES[0]),
    );
    const [sorting, setSorting] = useState<SortingState>([]);
    const [fittedPageSize, setFitted] = useState<number | null>(null);

    // What the page number in the URL belongs to. While it belongs to other
    // filters it counts as page 1, so no request goes out for the old page.
    const listKey = JSON.stringify([filterKey, sorting]);
    const [pageListKey, setPageListKey] = useState<string | null>(null);
    const isNewList =
        isReady && pageListKey !== null && pageListKey !== listKey;

    useEffect(() => {
        if (!isReady || pageListKey === listKey) return;
        setPageListKey(listKey);
        // The first list keeps the page it was opened with.
        if (pageListKey !== null) void setPageParam(null);
    }, [isReady, listKey, pageListKey, setPageParam]);

    const setPage = useCallback(
        (page: number) => void setPageParam(page > 1 ? page : null),
        [setPageParam],
    );

    const fitTimer = useRef<number>(undefined);
    const hasFit = useRef(false);
    useEffect(() => () => window.clearTimeout(fitTimer.current), []);
    const setFittedPageSize = useCallback((pageSize: number) => {
        window.clearTimeout(fitTimer.current);
        // Resizing a window passes through many sizes; ask for the last one.
        fitTimer.current = window.setTimeout(
            () => setFitted(pageSize),
            hasFit.current ? FIT_DELAY_MS : 0,
        );
        hasFit.current = true;
    }, []);

    return {
        page: isNewList ? 1 : Math.max(1, pageParam),
        pageSize: autoPageSize
            ? fittedPageSize
            : Math.min(Math.max(1, pageSizeParam), PAGE_SIZES.at(-1) ?? 100),
        sorting,
        setPage,
        setSorting,
        setFittedPageSize,
    };
}
