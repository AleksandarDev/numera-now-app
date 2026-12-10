'use client';

import { usePathname } from 'next/navigation';
import { parseAsString, useQueryStates } from 'nuqs';
import { useCallback, useMemo } from 'react';

import { useGetTransactionDateRange } from '@/features/transactions/api/use-get-transaction-date-range';
import {
    type DefaultPeriod,
    describeFallback,
    findMatchingPreset,
    formatPeriodLabel,
    isSameRange,
    normalizeRange,
    type PeriodPresetKey,
    type PeriodRange,
    resolveDefaultPeriod,
    resolvePreset,
    todayFrom,
} from '@/lib/period';

import { usePeriodStore, usePeriodStoreHydrated } from './period-store';

/**
 * Pages whose list is all-time until a period is picked in the URL. They
 * ignore the saved choice and the smart default.
 */
const ALL_TIME_BY_DEFAULT_ROUTES = ['/documents'];

const isAllTimeByDefault = (pathname: string | null) =>
    !!pathname &&
    ALL_TIME_BY_DEFAULT_ROUTES.some(
        (route) => pathname === route || pathname.startsWith(`${route}/`),
    );

export type PeriodSource = 'url' | 'stored' | 'default' | 'all-time';

export type Period = {
    /** `yyyy-MM-dd`; null while resolving and for "All time". */
    from: string | null;
    to: string | null;
    /** Text for the picker and cards: a date range, "All time", or empty while resolving. */
    label: string;
    source: PeriodSource | null;
    /** False until the period is known; data hooks wait for it. */
    isReady: boolean;
    isAllTime: boolean;
    /** This page shows all time until a period is in the URL; reset returns to it. */
    allTimeByDefault: boolean;
    /** The smart default fell back to the latest year with transactions. */
    isFallback: boolean;
    /** One-line explanation when `isFallback`. */
    fallbackNote: string | null;
    /** Latest transaction day, once loaded. */
    latest: string | null;
    /** The preset the current range matches today, if any. */
    presetKey: PeriodPresetKey | null;
    setRange: (from: string, to: string) => void;
    setPreset: (key: PeriodPresetKey) => void;
    reset: () => void;
};

type Resolved = {
    range: PeriodRange | null;
    source: PeriodSource | null;
    defaultPeriod: DefaultPeriod | null;
};

/**
 * The app-wide date period. In order: the URL's `from`/`to`, the user's last
 * choice (saved in localStorage), then the smart default from
 * `resolveDefaultPeriod`. Setting writes both the URL and the saved choice;
 * reset clears both.
 */
export const usePeriod = (): Period => {
    const pathname = usePathname();
    const allTimeByDefault = isAllTimeByDefault(pathname);

    const [query, setQuery] = useQueryStates({
        from: parseAsString,
        to: parseAsString,
    });
    const hydrated = usePeriodStoreHydrated();
    const selection = usePeriodStore((state) => state.selection);
    const setSelection = usePeriodStore((state) => state.setSelection);
    const dateRange = useGetTransactionDateRange();

    const latest = dateRange.data?.latest ?? null;
    const dateRangeSettled = !dateRange.isPending;
    // The calendar day is read only on the client, after hydration, so the
    // server's clock and time zone never decide the period.
    const today = hydrated ? todayFrom(new Date()) : null;

    const urlRange = useMemo(
        () => normalizeRange(query.from, query.to),
        [query.from, query.to],
    );

    const resolved = useMemo<Resolved>(() => {
        if (urlRange) {
            return { range: urlRange, source: 'url', defaultPeriod: null };
        }

        if (allTimeByDefault) {
            return { range: null, source: 'all-time', defaultPeriod: null };
        }

        if (!today) {
            return { range: null, source: null, defaultPeriod: null };
        }

        if (selection?.kind === 'preset') {
            return {
                range: resolvePreset(selection.key, today),
                source: 'stored',
                defaultPeriod: null,
            };
        }

        if (selection?.kind === 'range') {
            return {
                range: { from: selection.from, to: selection.to },
                source: 'stored',
                defaultPeriod: null,
            };
        }

        if (!dateRangeSettled) {
            return { range: null, source: null, defaultPeriod: null };
        }

        const defaultPeriod = resolveDefaultPeriod(new Date(), latest);
        return {
            range: { from: defaultPeriod.from, to: defaultPeriod.to },
            source: 'default',
            defaultPeriod,
        };
    }, [
        urlRange,
        allTimeByDefault,
        today,
        selection,
        dateRangeSettled,
        latest,
    ]);

    const presetKey = useMemo(() => {
        if (!resolved.range || !today) return null;

        if (
            selection?.kind === 'preset' &&
            isSameRange(resolvePreset(selection.key, today), resolved.range)
        ) {
            return selection.key;
        }

        return findMatchingPreset(resolved.range, today);
    }, [resolved.range, selection, today]);

    const setRange = useCallback(
        (from: string, to: string) => {
            const range = normalizeRange(from, to);
            if (!range) return;

            void setQuery(range);
            setSelection({ kind: 'range', ...range });
        },
        [setQuery, setSelection],
    );

    const setPreset = useCallback(
        (key: PeriodPresetKey) => {
            void setQuery(resolvePreset(key, todayFrom(new Date())));
            setSelection({ kind: 'preset', key });
        },
        [setQuery, setSelection],
    );

    const reset = useCallback(() => {
        void setQuery({ from: null, to: null });
        setSelection(null);
    }, [setQuery, setSelection]);

    const isAllTime = resolved.source === 'all-time';
    const fallbackNote = resolved.defaultPeriod
        ? describeFallback(resolved.defaultPeriod)
        : null;

    return {
        from: resolved.range?.from ?? null,
        to: resolved.range?.to ?? null,
        label: resolved.range
            ? formatPeriodLabel(resolved.range)
            : isAllTime
              ? 'All time'
              : '',
        source: resolved.source,
        isReady: resolved.source !== null,
        isAllTime,
        allTimeByDefault,
        isFallback: resolved.defaultPeriod?.reason === 'fallback',
        fallbackNote,
        latest,
        presetKey,
        setRange,
        setPreset,
        reset,
    };
};

/**
 * A query result that reports loading while the period is still resolving.
 * Queries wait for the period (`enabled: isReady`), and a disabled query
 * would otherwise look idle rather than loading.
 */
export const withPeriodLoading = <T extends { isLoading: boolean }>(
    query: T,
    isReady: boolean,
): T => (isReady ? query : { ...query, isLoading: true });
