'use client';

import { useQuery } from '@tanstack/react-query';
import { addDays, format, subDays } from 'date-fns';
import { Link2, Loader2 } from 'lucide-react';
import { useState } from 'react';
import { Amount } from '@/components/amount';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Combobox, type ComboboxOption } from '@/components/ui/combobox';
import {
    type DocumentSuggestion,
    useGetDocumentSuggestions,
} from '@/features/documents/api/use-get-document-suggestions';
import { useLinkDocumentToTransaction } from '@/features/documents/api/use-link-document-to-transaction';
import { client } from '@/lib/hono';
import { toDisplayDate } from '@/lib/transaction-date';
import { convertAmountFromMiliunits } from '@/lib/utils';

/** The days around the document the transaction search covers. */
const FIND_WINDOW_DAYS = 180;

const transactionLabel = (transaction: {
    payee: string | null;
    payeeCustomerName: string | null;
}) => transaction.payeeCustomerName || transaction.payee || 'No payee';

const STRONG_REASONS = new Set(['amount', 'iban', 'name']);

function SuggestionRow({
    suggestion,
    onAttach,
    attaching,
    disabled,
}: {
    suggestion: DocumentSuggestion;
    onAttach: () => void;
    attaching: boolean;
    disabled: boolean;
}) {
    const { transaction } = suggestion;
    return (
        <li className="space-y-1.5 rounded-md border px-3 py-2">
            <div className="flex items-start gap-3">
                <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">
                        {transactionLabel(transaction)}
                    </p>
                    <p className="truncate text-sm text-muted-foreground">
                        {format(toDisplayDate(transaction.date), 'MMM d, yyyy')}
                        {transaction.account ? ` · ${transaction.account}` : ''}
                    </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                    <Amount
                        value={convertAmountFromMiliunits(transaction.amount)}
                    />
                    <Button
                        size="sm"
                        variant="outline"
                        onClick={onAttach}
                        disabled={disabled}
                        aria-label={`Attach to ${transactionLabel(transaction)} on ${format(toDisplayDate(transaction.date), 'MMM d, yyyy')}`}
                    >
                        {attaching ? (
                            <Loader2
                                className="size-4 animate-spin sm:mr-1.5"
                                aria-hidden
                            />
                        ) : (
                            <Link2 className="size-4 sm:mr-1.5" aria-hidden />
                        )}
                        <span className="sr-only sm:not-sr-only">Attach</span>
                    </Button>
                </div>
            </div>
            <ul className="flex flex-wrap gap-1" aria-label="Why it matches">
                {suggestion.reasons.map((reason) => (
                    <li key={reason.kind}>
                        <Badge
                            variant={
                                STRONG_REASONS.has(reason.kind)
                                    ? 'positive'
                                    : 'neutral'
                            }
                            className="font-normal"
                        >
                            {reason.label}
                        </Badge>
                    </li>
                ))}
                {transaction.documentCount > 0 && (
                    <li>
                        <Badge variant="outline" className="font-normal">
                            {transaction.documentCount === 1
                                ? 'Has a document'
                                : `Has ${transaction.documentCount} documents`}
                        </Badge>
                    </li>
                )}
            </ul>
        </li>
    );
}

type TransactionOption = ComboboxOption & {
    date: string;
    amount: number;
    account: string | null;
};

/** Searches the transactions around the document's date to attach it to. */
function FindTransaction({
    anchor,
    disabled,
    onPick,
}: {
    anchor: Date;
    disabled: boolean;
    onPick: (transactionId: string) => void;
}) {
    const [open, setOpen] = useState(false);
    const from = format(subDays(anchor, FIND_WINDOW_DAYS), 'yyyy-MM-dd');
    const to = format(addDays(anchor, FIND_WINDOW_DAYS), 'yyyy-MM-dd');
    const { data: options = [], isLoading } = useQuery({
        queryKey: ['transactions', 'document-find', from, to],
        enabled: open,
        queryFn: async () => {
            const response = await client.api.transactions.$get({
                query: { from, to },
            });
            if (!response.ok) throw new Error('Failed to load transactions.');
            const { data } = await response.json();
            return data
                .filter((transaction) => transaction.splitType !== 'parent')
                .map(
                    (transaction): TransactionOption => ({
                        value: transaction.id,
                        label: transactionLabel(transaction),
                        keywords: [
                            transaction.notes,
                            transaction.payee,
                            transaction.account,
                            (Math.abs(transaction.amount) / 1000).toFixed(2),
                        ],
                        date: String(transaction.date),
                        amount: transaction.amount,
                        account: transaction.account,
                    }),
                );
        },
    });

    return (
        <Combobox<TransactionOption>
            aria-label="Find a transaction to attach to"
            value={null}
            onChange={onPick}
            onOpenChange={setOpen}
            options={options}
            loading={isLoading}
            disabled={disabled}
            placeholder="Find transaction…"
            searchPlaceholder="Search payee, notes or amount…"
            emptyText={`No transactions within ${FIND_WINDOW_DAYS} days of the document.`}
            className="w-full sm:w-64"
            contentClassName="sm:min-w-96"
            virtualized
            estimateOptionSize={52}
            renderOption={(option) => (
                <div className="flex w-full min-w-0 items-center gap-3">
                    <div className="min-w-0 flex-1">
                        <p className="truncate">{option.label}</p>
                        <p className="truncate text-xs text-muted-foreground">
                            {format(toDisplayDate(option.date), 'MMM d, yyyy')}
                            {option.account ? ` · ${option.account}` : ''}
                        </p>
                    </div>
                    <Amount value={convertAmountFromMiliunits(option.amount)} />
                </div>
            )}
        />
    );
}

/**
 * The transactions a document most likely belongs to, each with Attach and
 * the reasons it matched, and a search for any other transaction.
 */
export function DocumentSuggestions({
    documentId,
    anchor,
    hasFields,
}: {
    documentId: string;
    /** The document date, or its upload date. */
    anchor: Date;
    /** Whether the document has a total, issuer or IBAN to match on. */
    hasFields: boolean;
}) {
    const { data: suggestions = [], isLoading } =
        useGetDocumentSuggestions(documentId);
    const link = useLinkDocumentToTransaction();
    const attachingId = link.isPending ? link.variables?.transactionId : null;

    const attach = (transactionId: string) =>
        link.mutate({ documentId, transactionId });

    return (
        <section className="space-y-2" aria-label="Suggested transactions">
            <h4 className="text-sm font-medium">Suggested transactions</h4>
            {isLoading ? (
                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Loader2 className="size-4 animate-spin" aria-hidden />
                    Looking for matches…
                </p>
            ) : suggestions.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                    {hasFields
                        ? 'No transaction matches yet.'
                        : 'Add the total, issuer or IBAN to get suggestions.'}
                </p>
            ) : (
                <ul className="space-y-2">
                    {suggestions.map((suggestion) => (
                        <SuggestionRow
                            key={suggestion.transaction.id}
                            suggestion={suggestion}
                            attaching={
                                attachingId === suggestion.transaction.id
                            }
                            disabled={link.isPending}
                            onAttach={() => attach(suggestion.transaction.id)}
                        />
                    ))}
                </ul>
            )}
            <FindTransaction
                anchor={anchor}
                disabled={link.isPending}
                onPick={attach}
            />
        </section>
    );
}
