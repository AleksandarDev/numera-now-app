'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import { isDay, isPeriodPresetKey, type PeriodPresetKey } from '@/lib/period';

/**
 * The user's last period choice. A preset is kept by key so it stays relative
 * ("This month" is always the current month); a custom range keeps its days.
 */
export type StoredPeriod =
    | { kind: 'preset'; key: PeriodPresetKey }
    | { kind: 'range'; from: string; to: string };

type PeriodStore = {
    selection: StoredPeriod | null;
    setSelection: (selection: StoredPeriod | null) => void;
};

const toStoredPeriod = (value: unknown): StoredPeriod | null => {
    if (!value || typeof value !== 'object') return null;
    const candidate = value as Record<string, unknown>;

    if (candidate.kind === 'preset' && isPeriodPresetKey(candidate.key)) {
        return { kind: 'preset', key: candidate.key };
    }

    if (
        candidate.kind === 'range' &&
        isDay(candidate.from) &&
        isDay(candidate.to)
    ) {
        return { kind: 'range', from: candidate.from, to: candidate.to };
    }

    return null;
};

export const usePeriodStore = create<PeriodStore>()(
    persist(
        (set) => ({
            selection: null,
            setSelection: (selection) => set({ selection }),
        }),
        {
            name: 'numera.period',
            version: 1,
            storage: createJSONStorage(() => localStorage),
            partialize: (state) => ({ selection: state.selection }),
            // Ignore anything in storage that is not a valid choice.
            merge: (persisted, current) => ({
                ...current,
                selection: toStoredPeriod(
                    (persisted as Partial<PeriodStore> | undefined)?.selection,
                ),
            }),
            // Hydrate after mount so the server render and the first client
            // render agree; see usePeriodStoreHydrated.
            skipHydration: true,
        },
    ),
);

const subscribeToHydration = (onChange: () => void) =>
    usePeriodStore.persist.onFinishHydration(onChange);
const getHydrated = () => usePeriodStore.persist.hasHydrated();
const getServerHydrated = () => false;

/**
 * True once the saved choice has been read from localStorage. Always false
 * while React hydrates server HTML, so both renders agree.
 */
export const usePeriodStoreHydrated = () => {
    const hydrated = useSyncExternalStore(
        subscribeToHydration,
        getHydrated,
        getServerHydrated,
    );

    useEffect(() => {
        if (!usePeriodStore.persist.hasHydrated()) {
            void usePeriodStore.persist.rehydrate();
        }
    }, []);

    return hydrated;
};
