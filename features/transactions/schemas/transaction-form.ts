import { z } from 'zod';

import { insertTransactionSchema } from '@/db/schema';
import { getSplitTotals, isNonZeroFormAmount } from '@/lib/transaction-form';

const splitEntrySchema = z.object({
    creditAccountId: z.string(),
    debitAccountId: z.string(),
    amount: z.string(),
    notes: z.string(),
});

/**
 * The transaction sheet's form: one entry (credit account → amount → debit
 * account), or, while `isSplitting`, the parts it is being split into.
 *
 * Fields come from the transaction insert schema; the form keeps `''` for an
 * empty select and holds the amount as the amount input's decimal string. The
 * API payloads are built from it in `lib/transaction-form.ts`.
 *
 * `status` is the transaction's saved status, which the form doesn't edit:
 * a draft may be saved without accounts, anything else needs both.
 */
export const transactionFormSchema = insertTransactionSchema
    .pick({
        payeeCustomerId: true,
        creditAccountId: true,
        debitAccountId: true,
        notes: true,
        status: true,
    })
    .extend({
        // The insert schema coerces anything to a date; the date picker
        // always gives a Date.
        date: z.date({ error: 'Pick a date' }),
        amount: z.string(),
        tagIds: z.array(z.string()),
        isSplitting: z.boolean(),
        splits: z.array(splitEntrySchema),
    })
    .superRefine((values, ctx) => {
        if (!isNonZeroFormAmount(values.amount)) {
            ctx.addIssue({
                code: 'custom',
                path: ['amount'],
                message: 'Enter an amount',
            });
        }

        if (values.isSplitting) {
            values.splits.forEach((split, index) => {
                if (!split.creditAccountId) {
                    ctx.addIssue({
                        code: 'custom',
                        path: ['splits', index, 'creditAccountId'],
                        message: 'Select a credit account',
                    });
                }
                if (!split.debitAccountId) {
                    ctx.addIssue({
                        code: 'custom',
                        path: ['splits', index, 'debitAccountId'],
                        message: 'Select a debit account',
                    });
                }
                if (!isNonZeroFormAmount(split.amount)) {
                    ctx.addIssue({
                        code: 'custom',
                        path: ['splits', index, 'amount'],
                        message: 'Enter an amount',
                    });
                }
            });

            const totals = getSplitTotals(values.amount, values.splits);
            if (!totals.isBalanced) {
                ctx.addIssue({
                    code: 'custom',
                    path: ['splits'],
                    message: `The parts add up to ${totals.total.toFixed(2)}, not ${totals.original.toFixed(2)}`,
                });
            }
            return;
        }

        if ((values.status ?? 'draft') !== 'draft') {
            if (!values.creditAccountId) {
                ctx.addIssue({
                    code: 'custom',
                    path: ['creditAccountId'],
                    message: 'Select a credit account',
                });
            }
            if (!values.debitAccountId) {
                ctx.addIssue({
                    code: 'custom',
                    path: ['debitAccountId'],
                    message: 'Select a debit account',
                });
            }
        }
    });

/** The form's fields, as the inputs hold them. */
export type TransactionFormInput = z.input<typeof transactionFormSchema>;

/** What the form submits once the schema has passed it. */
export type TransactionFormValues = z.output<typeof transactionFormSchema>;
