import { useQuery } from '@tanstack/react-query';
import type { InferResponseType } from 'hono';

import { client } from '@/lib/hono';

export type Onboarding = InferResponseType<
    typeof client.api.onboarding.$get,
    200
>['data'];

export const ONBOARDING_QUERY_KEY = ['onboarding'] as const;

/**
 * The setup checklist. While it shows, it's read again on every visit, since
 * steps are finished on other pages. Once it's gone it stays gone, so a
 * set-up workspace asks once per session.
 */
export const useGetOnboarding = () =>
    useQuery({
        queryKey: ONBOARDING_QUERY_KEY,
        queryFn: async () => {
            const response = await client.api.onboarding.$get();

            if (!response.ok) {
                throw new Error('Failed to fetch the setup checklist');
            }

            const { data } = await response.json();
            return data;
        },
        staleTime: (query) =>
            query.state.data?.isVisible === false ? Infinity : 0,
    });
