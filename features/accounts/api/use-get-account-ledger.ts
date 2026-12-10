import { keepPreviousData, useQuery } from '@tanstack/react-query';

import { client } from '@/lib/hono';
import { convertAmountFromMiliunits } from '@/lib/utils';

/** The account's full ledger, all-time: the page has no period picker. */
export const useGetAccountLedger = (id?: string) => {
    const query = useQuery({
        enabled: !!id,
        queryKey: ['account-ledger', { id }],
        placeholderData: keepPreviousData,
        queryFn: async () => {
            if (!id) throw new Error('Account ID is required');

            const response = await client.api.accounts[':id'].ledger.$get({
                param: { id },
                query: {},
            });

            if (!response.ok) {
                throw new Error('Failed to fetch account ledger.');
            }

            const { data } = await response.json();

            // Convert amounts from miliunits
            const convertedEntries = data.entries.map((entry) => ({
                ...entry,
                amount: convertAmountFromMiliunits(entry.amount),
            }));

            return {
                ...data,
                account: {
                    ...data.account,
                    openingBalance: convertAmountFromMiliunits(
                        data.account.openingBalance,
                    ),
                },
                entries: convertedEntries,
            };
        },
    });

    return query;
};
