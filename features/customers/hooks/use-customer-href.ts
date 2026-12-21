'use client';

import { useSearchParams } from 'next/navigation';
import { useCallback } from 'react';
import { preservedQuery } from '@/components/shell/nav-routing';

/** Links to a customer's page, keeping the period like the nav does. */
export const useCustomerHref = () => {
    const searchParams = useSearchParams();

    return useCallback(
        (id: string) => {
            const query = new URLSearchParams(
                preservedQuery(searchParams),
            ).toString();
            return `/customers/${encodeURIComponent(id)}${query ? `?${query}` : ''}`;
        },
        [searchParams],
    );
};
