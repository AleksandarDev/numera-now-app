import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { InferResponseType } from 'hono';
import { useMemo } from 'react';

import { client } from '@/lib/hono';
import { type ImportRow, isImportableRow } from '@/lib/import/types';

type CheckResponse = InferResponseType<
    typeof client.api.import.check.$post,
    200
>;
export type ImportRowCheck = CheckResponse['data'][number];
export type DuplicateCandidate = ImportRowCheck['duplicates'][number];

/**
 * Looks up, for every readable row, the transactions it may duplicate and the
 * customer its payee is. Reruns when the account changes, since that decides
 * which existing transactions count as the same payment.
 */
export const useCheckImport = (rows: ImportRow[], accountId: string | null) => {
    const checkRows = useMemo(
        () =>
            rows.filter(isImportableRow).map((row) => ({
                key: row.key,
                date: row.date as string,
                amount: row.amount as number,
                payee: row.payee,
                payeeIban: row.payeeIban,
            })),
        [rows],
    );

    return useQuery({
        queryKey: ['import-check', accountId, checkRows],
        enabled: checkRows.length > 0,
        placeholderData: keepPreviousData,
        refetchOnWindowFocus: false,
        gcTime: 0,
        queryFn: async () => {
            const response = await client.api.import.check.$post({
                json: { accountId: accountId ?? undefined, rows: checkRows },
            });
            if (!response.ok) {
                throw new Error(
                    'Couldn’t check the rows against your transactions.',
                );
            }
            const { data } = await response.json();
            return new Map(data.map((check) => [check.key, check]));
        },
    });
};
