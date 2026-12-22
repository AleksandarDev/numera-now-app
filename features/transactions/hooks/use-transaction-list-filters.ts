'use client';

import { parseAsStringLiteral, useQueryStates } from 'nuqs';
import { useCallback } from 'react';
import {
    ATTENTION_FILTER_LABELS,
    ATTENTION_FILTERS,
    type AttentionRow,
    getAttentionByRow,
    getDisplayStatuses,
    matchesAttentionFilter,
} from '@/lib/transaction-attention';
import {
    TRANSACTION_STATUS_INFO,
    TRANSACTION_STATUSES,
} from '@/lib/transaction-status';

/**
 * The Transactions list's in-browser filters, kept in the URL so the
 * dashboard can link to them:
 * - `?status=draft|pending|completed|reconciled`: the status a row shows
 *   (a split parent shows its lowest child status);
 * - `?attention=1|customer|documents|other`: rows that need attention,
 *   by the same rules the dashboard counts with.
 *
 * The rows are already loaded, so these filter them in place.
 */
export const useTransactionListFilters = () => {
    const [{ status, attention }, setFilters] = useQueryStates({
        status: parseAsStringLiteral(TRANSACTION_STATUSES),
        attention: parseAsStringLiteral(ATTENTION_FILTERS),
    });

    const filterRows = useCallback(
        <T extends AttentionRow>(rows: T[]): T[] => {
            if (!status && !attention) return rows;
            const statuses = getDisplayStatuses(rows);
            const reasons = attention ? getAttentionByRow(rows) : null;
            return rows.filter(
                (row) =>
                    (!status || statuses.get(row.id) === status) &&
                    (!attention ||
                        matchesAttentionFilter(
                            reasons?.get(row.id) ?? [],
                            attention,
                        )),
            );
        },
        [status, attention],
    );

    return {
        status,
        attention,
        statusLabel: status ? TRANSACTION_STATUS_INFO[status].label : null,
        attentionLabel: attention ? ATTENTION_FILTER_LABELS[attention] : null,
        setStatus: (next: (typeof TRANSACTION_STATUSES)[number] | null) =>
            setFilters({ status: next }),
        setAttention: (next: (typeof ATTENTION_FILTERS)[number] | null) =>
            setFilters({ attention: next }),
        filterRows,
    };
};
