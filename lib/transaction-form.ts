/**
 * Pure helpers behind the transaction form and sheet: turning form values into
 * API payloads, split arithmetic, the draft→pending rule and the values a
 * duplicate starts from. No React and no `@/` imports, so `node --test` can
 * load it.
 *
 * The form holds amounts as the decimal strings the amount input produces
 * ("12.50"); the API takes integer miliunits (12500).
 */

import { fromPickedDate, isSameTransactionDay } from './transaction-date.ts';
import type { TransactionStatus } from './transaction-status.ts';
import {
    convertAmountFromMiliunits,
    convertAmountToMiliunits,
} from './utils.ts';

/** The single-entry fields the form submits, as the form holds them. */
export type TransactionFormEntry = {
    /** The picked day, in the browser's time zone. */
    date: Date;
    payeeCustomerId?: string | null;
    creditAccountId?: string | null;
    debitAccountId?: string | null;
    amount: string;
    tagIds?: string[];
    notes?: string | null;
};

/** One part in the split editor. */
export type SplitEntryValues = {
    creditAccountId: string;
    debitAccountId: string;
    amount: string;
    notes: string;
};

/** What the split endpoint takes: amounts in miliunits. */
export type SplitTransactionData = {
    splits: Array<{
        amount: number;
        creditAccountId?: string;
        debitAccountId?: string;
        notes?: string;
    }>;
};

type LedgerEntry = {
    accountId: string;
    amount: string;
    notes: string;
};

/**
 * The values the new-transaction sheet opens with (see `useNewTransaction`).
 * Entries keep the unified create input's shape; the form reads the first of
 * each.
 */
export type NewTransactionDefaults = {
    date?: Date;
    payeeCustomerId?: string;
    notes?: string;
    tagIds?: string[];
    creditEntries?: LedgerEntry[];
    debitEntries?: LedgerEntry[];
};

/** Reads the amount input's string; empty or unparsable counts as 0. */
export function parseFormAmount(value: string | null | undefined): number {
    const parsed = Number.parseFloat(value ?? '');
    return Number.isFinite(parsed) ? parsed : 0;
}

/** The amount input's string in miliunits. */
export function formAmountToMiliunits(value: string | null | undefined) {
    return convertAmountToMiliunits(parseFormAmount(value));
}

/** True when the amount rounds to something other than zero miliunits. */
export function isNonZeroFormAmount(value: string | null | undefined) {
    return formAmountToMiliunits(value) !== 0;
}

/** Form values → the unified create input (`useCreateUnifiedTransaction`). */
export function toCreateTransactionInput(values: TransactionFormEntry) {
    return {
        date: fromPickedDate(values.date),
        payeeCustomerId: values.payeeCustomerId || undefined,
        notes: values.notes || undefined,
        tagIds: values.tagIds?.length ? values.tagIds : undefined,
        creditEntries: [
            {
                accountId: values.creditAccountId || '',
                amount: values.amount,
                notes: '',
            },
        ],
        debitEntries: [
            {
                accountId: values.debitAccountId || '',
                amount: values.amount,
                notes: '',
            },
        ],
    };
}

type AutoPromoteInput = {
    /** The user's "move drafts to pending automatically" setting. */
    autoDraftToPending: boolean;
    /** With double-entry mode on, both accounts are needed too. */
    doubleEntryMode?: boolean;
    status: TransactionStatus;
    payee?: string | null;
    payeeCustomerId?: string | null;
    creditAccountId?: string | null;
    debitAccountId?: string | null;
};

/**
 * Whether saving a draft should move it to pending: the setting is on, it has
 * a payee or customer, and in double-entry mode both accounts.
 */
export function shouldAutoPromoteDraftToPending({
    autoDraftToPending,
    doubleEntryMode = false,
    status,
    payee,
    payeeCustomerId,
    creditAccountId,
    debitAccountId,
}: AutoPromoteInput): boolean {
    return (
        autoDraftToPending &&
        status === 'draft' &&
        !!(payee || payeeCustomerId) &&
        (!doubleEntryMode || (!!creditAccountId && !!debitAccountId))
    );
}

type EditContext = {
    currentStatus: TransactionStatus;
    /** The date as saved, to tell whether another day was picked. */
    storedDate?: Date | string | null;
    /** The imported payee text; dropped once a customer is picked. */
    existingPayee?: string | null;
    autoDraftToPending: boolean;
    doubleEntryMode: boolean;
};

/** Form values → the transaction PATCH body. */
export function toEditTransactionInput(
    values: TransactionFormEntry,
    {
        currentStatus,
        storedDate,
        existingPayee,
        autoDraftToPending,
        doubleEntryMode,
    }: EditContext,
) {
    const payeeCustomerId = values.payeeCustomerId || null;
    const payee = payeeCustomerId ? null : (existingPayee ?? null);
    const promote = shouldAutoPromoteDraftToPending({
        autoDraftToPending,
        doubleEntryMode,
        status: currentStatus,
        payee,
        payeeCustomerId,
        creditAccountId: values.creditAccountId,
        debitAccountId: values.debitAccountId,
    });

    return {
        // Left out when the day is unchanged, so saving something else keeps
        // a payment's time of day, and locked ones don't count it as an edit.
        date:
            storedDate && isSameTransactionDay(values.date, storedDate)
                ? undefined
                : fromPickedDate(values.date),
        // Left out (not cleared) when empty, as before.
        creditAccountId: values.creditAccountId || undefined,
        debitAccountId: values.debitAccountId || undefined,
        payeeCustomerId,
        payee,
        amount: formAmountToMiliunits(values.amount),
        notes: values.notes || null,
        status: promote ? ('pending' as const) : currentStatus,
        // An empty list clears the tags.
        tagIds: values.tagIds ?? [],
    };
}

/** The two parts the split editor opens with: the whole, and an empty one. */
export function initialSplitEntries(
    values: Pick<
        TransactionFormEntry,
        'creditAccountId' | 'debitAccountId' | 'amount'
    >,
): SplitEntryValues[] {
    return [
        {
            creditAccountId: values.creditAccountId || '',
            debitAccountId: values.debitAccountId || '',
            amount: values.amount || '0',
            notes: '',
        },
        emptySplitEntry(),
    ];
}

/** A new part, on the parent's credit account when there is one. */
export function emptySplitEntry(creditAccountId = ''): SplitEntryValues {
    return { creditAccountId, debitAccountId: '', amount: '0', notes: '' };
}

/**
 * The split parts against the amount being split. Compared in miliunits, as
 * the split endpoint does, so float sums can't call a split balanced or not.
 */
export function getSplitTotals(
    amount: string | null | undefined,
    splits: ReadonlyArray<Pick<SplitEntryValues, 'amount'>>,
) {
    const originalMiliunits = formAmountToMiliunits(amount);
    const totalMiliunits = splits.reduce(
        (sum, split) => sum + formAmountToMiliunits(split.amount),
        0,
    );

    return {
        original: convertAmountFromMiliunits(originalMiliunits),
        total: convertAmountFromMiliunits(totalMiliunits),
        difference: convertAmountFromMiliunits(
            Math.abs(totalMiliunits - originalMiliunits),
        ),
        isBalanced: totalMiliunits === originalMiliunits,
    };
}

/** Split editor parts → the split endpoint's body. */
export function toSplitTransactionData(
    splits: ReadonlyArray<SplitEntryValues>,
): SplitTransactionData {
    return {
        splits: splits.map((split) => ({
            amount: formAmountToMiliunits(split.amount),
            creditAccountId: split.creditAccountId,
            debitAccountId: split.debitAccountId,
            notes: split.notes || undefined,
        })),
    };
}

/** The fields a duplicate copies; `amount` is already in currency units. */
export type DuplicateSource = {
    amount?: number | null;
    payeeCustomerId?: string | null;
    notes?: string | null;
    creditAccountId?: string | null;
    debitAccountId?: string | null;
    tags?: ReadonlyArray<{ id: string }> | null;
};

/**
 * What "Duplicate" opens the new-transaction sheet with: the same customer,
 * accounts, amount (unsigned), tags and notes, dated today.
 */
export function toDuplicateDefaults(
    source: DuplicateSource,
    today: Date = new Date(),
): NewTransactionDefaults {
    const amount = source.amount ? Math.abs(source.amount).toString() : '0';

    return {
        date: today,
        payeeCustomerId: source.payeeCustomerId ?? '',
        notes: source.notes ?? '',
        tagIds: source.tags?.map((tag) => tag.id) ?? [],
        creditEntries: [
            { accountId: source.creditAccountId ?? '', amount, notes: '' },
        ],
        debitEntries: [
            { accountId: source.debitAccountId ?? '', amount, notes: '' },
        ],
    };
}

/** New-transaction defaults → the form's single-entry fields. */
export function fromNewTransactionDefaults(
    defaults: NewTransactionDefaults | undefined,
) {
    const credit = defaults?.creditEntries?.[0];
    const debit = defaults?.debitEntries?.[0];

    return {
        date: defaults?.date,
        payeeCustomerId: defaults?.payeeCustomerId,
        notes: defaults?.notes,
        tagIds: defaults?.tagIds,
        creditAccountId: credit?.accountId || '',
        debitAccountId: debit?.accountId || '',
        amount: credit?.amount || debit?.amount || '0',
    };
}
