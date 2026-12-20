/**
 * Turning reviewed import rows into API payloads: new rows for
 * `POST /transactions/bulk-create`, and the merge written onto an existing
 * transaction when the user chose "Update" for a duplicate.
 */

import { shouldAutoPromoteDraftToPending } from '../transaction-form.ts';
import type { ExistingTransaction } from './match.ts';
import type { ImportRow } from './types.ts';

export type CommitContext = {
    doubleEntryMode: boolean;
    autoDraftToPending: boolean;
    /** The bank, cash or payable account the rows go through. */
    accountId: string;
    /** In double-entry mode, the other side; rows without it stay drafts. */
    counterAccountId?: string | null;
};

export type ImportTransactionPayload = {
    date: string;
    amount: number;
    payee: string | null;
    payeeCustomerId: string | null;
    notes: string | null;
    accountId: string | null;
    creditAccountId: string | null;
    debitAccountId: string | null;
    status: 'draft' | 'pending';
};

/** A reviewed, importable row → one bulk-create item. */
export function toCreatePayload(
    row: ImportRow & { date: string; amount: number },
    customerId: string | null,
    context: CommitContext,
): ImportTransactionPayload {
    const inflow = row.amount > 0;
    const counter = context.counterAccountId || null;

    // Double-entry: the amount is positive and the accounts give direction.
    // Money in is debited to the account (and credited to the counter
    // account); money out is credited to it. Single-entry keeps the sign.
    const accounts = context.doubleEntryMode
        ? {
              accountId: null,
              debitAccountId: inflow ? context.accountId : counter,
              creditAccountId: inflow ? counter : context.accountId,
          }
        : {
              accountId: context.accountId,
              debitAccountId: null,
              creditAccountId: null,
          };

    const payee = customerId ? null : row.payee;
    const promote = shouldAutoPromoteDraftToPending({
        autoDraftToPending: context.autoDraftToPending,
        doubleEntryMode: context.doubleEntryMode,
        status: 'draft',
        payee,
        payeeCustomerId: customerId,
        creditAccountId: accounts.creditAccountId,
        debitAccountId: accounts.debitAccountId,
    });

    return {
        date: row.date,
        amount: context.doubleEntryMode ? Math.abs(row.amount) : row.amount,
        payee,
        payeeCustomerId: customerId,
        notes: row.notes,
        ...accounts,
        status: promote ? 'pending' : 'draft',
    };
}

const mergeNotes = (existing: string | null, imported: string | null) => {
    if (!imported) return existing;
    if (!existing) return imported;
    return existing.includes(imported) ? existing : `${existing} · ${imported}`;
};

export type UpdateTransactionPayload = {
    payee?: string | null;
    payeeCustomerId?: string | null;
    notes?: string | null;
    accountId?: string | null;
    creditAccountId?: string | null;
    debitAccountId?: string | null;
};

/**
 * "Update" on a duplicate: a PATCH that keeps everything the existing
 * transaction has and only fills its gaps from the import, adding the
 * imported notes. Completed and reconciled transactions only get notes,
 * since the server locks their customer and accounts. Returns `null` when
 * there is nothing to change. The server promotes a draft that ends up
 * complete, as it does for any edit.
 */
export function toUpdatePayload(
    existing: ExistingTransaction,
    row: ImportRow,
    customerId: string | null,
    context: CommitContext,
): UpdateTransactionPayload | null {
    const patch: UpdateTransactionPayload = {};

    const notes = mergeNotes(existing.notes, row.notes);
    if (notes !== existing.notes) patch.notes = notes;

    const open =
        !existing.status ||
        existing.status === 'draft' ||
        existing.status === 'pending';
    if (open) {
        if (!existing.payeeCustomerId && customerId) {
            patch.payeeCustomerId = customerId;
        } else if (!existing.payeeCustomerId && !existing.payee && row.payee) {
            patch.payee = row.payee;
        }

        const hasAccounts = !!(
            existing.accountId ||
            existing.creditAccountId ||
            existing.debitAccountId
        );
        if (context.doubleEntryMode && row.amount && !existing.accountId) {
            const inflow = row.amount > 0;
            const counter = context.counterAccountId || null;
            const debit = inflow ? context.accountId : counter;
            const credit = inflow ? counter : context.accountId;
            if (
                !existing.debitAccountId &&
                debit &&
                debit !== existing.creditAccountId
            ) {
                patch.debitAccountId = debit;
            }
            if (
                !existing.creditAccountId &&
                credit &&
                credit !== existing.debitAccountId
            ) {
                patch.creditAccountId = credit;
            }
        } else if (!context.doubleEntryMode && !hasAccounts) {
            patch.accountId = context.accountId;
        }
    }

    return Object.keys(patch).length > 0 ? patch : null;
}
