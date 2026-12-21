import { useQuery } from '@tanstack/react-query';

import { client } from '@/lib/hono';

/** The public page's data for the settings preview, even while it's off. */
export const useGetOpenFinancesPreview = () => {
    const query = useQuery({
        queryKey: ['open-finances-preview'],
        queryFn: async () => {
            const response = await client.api['open-finances'].preview.$get();

            if (!response.ok) {
                throw new Error('Failed to fetch open finances preview');
            }

            const { data } = await response.json();
            return data;
        },
    });

    return query;
};
