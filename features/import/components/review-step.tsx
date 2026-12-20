'use client';

import type { ColumnDef } from '@tanstack/react-table';
import { ArrowLeft, CircleAlert, CopyCheck, Upload } from 'lucide-react';
import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { AccountSelect } from '@/components/account-select';
import { Amount } from '@/components/amount';
import { CustomerSelect } from '@/components/customer-select';
import { DataTable } from '@/components/data-table';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { useGetAccounts } from '@/features/accounts/api/use-get-accounts';
import { useGetSettings } from '@/features/settings/api/use-get-settings';
import { useOpenTransaction } from '@/features/transactions/hooks/use-open-transaction';
import type { ImportDecision, ImportRow } from '@/lib/import/types';
import type { ZipInvoiceEntry } from '@/lib/invoice-xml-parser';
import { convertAmountFromMiliunits } from '@/lib/utils';
import {
    type DuplicateCandidate,
    type ImportRowCheck,
    useCheckImport,
} from '../api/use-check-import';
import {
    type CommitItem,
    type CommitResult,
    useCommitImport,
} from '../api/use-commit-import';

const ACCOUNT_STORAGE_KEY = 'numera:import-account';

type ReviewRow = {
    row: ImportRow;
    /** Why the row can't be imported, if it can't. */
    blocked: string | null;
    decision: ImportDecision;
    customerId: string | null;
    /** How the customer was found, while it's still the automatic match. */
    matchedBy: 'iban' | 'name' | null;
    duplicate: DuplicateCandidate | null;
};

type RowFilter = 'all' | 'duplicates' | 'problems';

/** `yyyy-MM-dd` or an ISO timestamp → `dd.MM.yyyy`, as in Transactions. */
export const formatDay = (value: string) => {
    const [year, month, day] = value.slice(0, 10).split('-');
    return `${day}.${month}.${year}`;
};

const STATUS_LABELS: Record<string, string> = {
    draft: 'Draft',
    pending: 'Pending',
    completed: 'Completed',
    reconciled: 'Reconciled',
};

function DecisionSelect({
    value,
    canUpdate,
    onChange,
    label,
    disabled,
}: {
    value: ImportDecision;
    canUpdate: boolean;
    onChange: (decision: ImportDecision) => void;
    label: string;
    disabled?: boolean;
}) {
    return (
        <Select
            value={value}
            onValueChange={(next) => next && onChange(next as ImportDecision)}
            disabled={disabled}
        >
            <SelectTrigger aria-label={label} className="h-8 w-32">
                <SelectValue />
            </SelectTrigger>
            <SelectContent>
                <SelectItem value="create">Create</SelectItem>
                {canUpdate && <SelectItem value="update">Update</SelectItem>}
                <SelectItem value="skip">Skip</SelectItem>
            </SelectContent>
        </Select>
    );
}

function DuplicateNote({ duplicate }: { duplicate: DuplicateCandidate }) {
    const { onOpen } = useOpenTransaction();
    const who =
        duplicate.payeeCustomerName || duplicate.payee || 'a transaction';
    return (
        <p className="text-xs text-muted-foreground">
            Matches {who} on {formatDay(duplicate.date)}
            {duplicate.status &&
                ` (${STATUS_LABELS[duplicate.status] ?? duplicate.status})`}
            .{' '}
            <button
                type="button"
                className="rounded-sm text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => onOpen(duplicate.id)}
            >
                View
            </button>
        </p>
    );
}

function RowState({ item }: { item: ReviewRow }) {
    if (item.blocked) {
        return (
            <div className="space-y-1">
                <Badge variant="destructive">Can’t import</Badge>
                <p className="text-xs text-destructive">{item.blocked}</p>
            </div>
        );
    }
    if (item.duplicate) {
        return (
            <div className="space-y-1">
                <Badge variant="warning">Possible duplicate</Badge>
                <DuplicateNote duplicate={item.duplicate} />
            </div>
        );
    }
    return <Badge variant="neutral">New</Badge>;
}

function PayeeCell({ row }: { row: ImportRow }) {
    return (
        <div className="min-w-0 max-w-72 space-y-0.5">
            <p className="truncate font-medium">
                {row.payee || (
                    <span className="text-muted-foreground">No payee</span>
                )}
            </p>
            {row.notes && (
                <p className="truncate text-xs text-muted-foreground">
                    {row.notes}
                </p>
            )}
            {row.payeeIban && (
                <p className="truncate font-mono text-xs text-muted-foreground">
                    {row.payeeIban}
                </p>
            )}
        </div>
    );
}

function CustomerCell({
    item,
    onChange,
}: {
    item: ReviewRow;
    onChange: (key: string, customerId: string | null) => void;
}) {
    return (
        <div className="w-52 space-y-0.5">
            <CustomerSelect
                value={item.customerId ?? undefined}
                onChange={(value) => onChange(item.row.key, value ?? null)}
                placeholder="No customer"
                suggestionQuery={item.row.payee ?? undefined}
                disabled={!!item.blocked || item.decision === 'skip'}
                className="h-8"
            />
            {item.matchedBy && (
                <p className="text-xs text-muted-foreground">
                    Matched by {item.matchedBy === 'iban' ? 'IBAN' : 'name'}
                </p>
            )}
        </div>
    );
}

export function ReviewStep({
    rows,
    fileName,
    statementIban,
    invoiceEntries,
    onBack,
    onDone,
}: {
    rows: ImportRow[];
    fileName: string;
    statementIban?: string | null;
    invoiceEntries?: ZipInvoiceEntry[];
    onBack: () => void;
    onDone: (results: CommitResult[]) => void;
}) {
    const accountId = useId();
    const counterId = useId();
    const settings = useGetSettings();
    const doubleEntryMode = settings.data?.doubleEntryMode ?? false;

    const [account, setAccount] = useState('');
    const [counterAccount, setCounterAccount] = useState('');
    // The last account used, while it's still open and can take entries.
    const accounts = useGetAccounts();
    useEffect(() => {
        const saved = localStorage.getItem(ACCOUNT_STORAGE_KEY);
        const usable = accounts.data?.some(
            (item) => item.id === saved && item.isOpen && !item.isReadOnly,
        );
        if (saved && usable) {
            setAccount((current) => current || saved);
        }
    }, [accounts.data]);
    const chooseAccount = (value: string) => {
        setAccount(value);
        if (value) localStorage.setItem(ACCOUNT_STORAGE_KEY, value);
    };

    const check = useCheckImport(rows, account || null);
    const [decisions, setDecisions] = useState<Record<string, ImportDecision>>(
        {},
    );
    const [customers, setCustomers] = useState<Record<string, string | null>>(
        {},
    );
    const [filter, setFilter] = useState<RowFilter>('all');
    const [progress, setProgress] = useState<{
        done: number;
        total: number;
    } | null>(null);
    const commit = useCommitImport();

    const reviewRows = useMemo<ReviewRow[]>(
        () =>
            rows.map((row) => {
                const result: ImportRowCheck | undefined = check.data?.get(
                    row.key,
                );
                const blocked =
                    row.errors[0] ??
                    (result?.inClosedPeriod
                        ? 'The date is in a closed accounting period.'
                        : null);
                const duplicate = result?.duplicates[0] ?? null;
                const decision: ImportDecision = blocked
                    ? 'skip'
                    : (decisions[row.key] ?? (duplicate ? 'skip' : 'create'));
                const chosen = customers[row.key];
                return {
                    row,
                    blocked,
                    decision:
                        decision === 'update' && !duplicate
                            ? 'create'
                            : decision,
                    customerId:
                        chosen !== undefined
                            ? chosen
                            : (result?.customer?.id ?? null),
                    matchedBy:
                        chosen === undefined
                            ? (result?.customer?.matchedBy ?? null)
                            : null,
                    duplicate,
                };
            }),
        [rows, check.data, decisions, customers],
    );

    const setDecision = useCallback(
        (keys: string[], decision: ImportDecision) => {
            setDecisions((current) => {
                const next = { ...current };
                for (const key of keys) next[key] = decision;
                return next;
            });
        },
        [],
    );
    const setCustomer = useCallback(
        (key: string, customerId: string | null) => {
            setCustomers((current) => ({ ...current, [key]: customerId }));
        },
        [],
    );

    const counts = useMemo(() => {
        const result = {
            create: 0,
            update: 0,
            skip: 0,
            duplicates: 0,
            problems: 0,
        };
        for (const item of reviewRows) {
            result[item.decision] += 1;
            if (item.duplicate && !item.blocked) result.duplicates += 1;
            if (item.blocked) result.problems += 1;
        }
        return result;
    }, [reviewRows]);

    const visibleRows = useMemo(
        () =>
            reviewRows.filter((item) =>
                filter === 'duplicates'
                    ? item.duplicate && !item.blocked
                    : filter === 'problems'
                      ? item.blocked
                      : true,
            ),
        [reviewRows, filter],
    );

    const busy = commit.isPending;
    const columns = useMemo<ColumnDef<ReviewRow>[]>(
        () => [
            {
                id: 'date',
                header: 'Date',
                cell: ({ row }) => (
                    <span className="whitespace-nowrap tabular-nums">
                        {row.original.row.date ? (
                            formatDay(row.original.row.date)
                        ) : (
                            <span className="text-muted-foreground">—</span>
                        )}
                    </span>
                ),
            },
            {
                id: 'payee',
                header: 'Payee and notes',
                cell: ({ row }) => <PayeeCell row={row.original.row} />,
            },
            {
                id: 'customer',
                header: 'Customer',
                cell: ({ row }) => (
                    <CustomerCell item={row.original} onChange={setCustomer} />
                ),
            },
            {
                id: 'amount',
                header: () => <span className="block text-right">Amount</span>,
                cell: ({ row }) =>
                    row.original.row.amount === null ? (
                        <span className="block text-right text-muted-foreground">
                            —
                        </span>
                    ) : (
                        <Amount
                            className="block text-right"
                            value={convertAmountFromMiliunits(
                                row.original.row.amount,
                            )}
                            showPlus
                        />
                    ),
            },
            {
                id: 'state',
                header: 'Check',
                cell: ({ row }) => (
                    <div className="max-w-60">
                        <RowState item={row.original} />
                    </div>
                ),
            },
            {
                id: 'decision',
                header: 'Action',
                cell: ({ row }) =>
                    row.original.blocked ? (
                        <span className="text-sm text-muted-foreground">
                            Skipped
                        </span>
                    ) : (
                        <DecisionSelect
                            value={row.original.decision}
                            canUpdate={!!row.original.duplicate}
                            onChange={(decision) =>
                                setDecision([row.original.row.key], decision)
                            }
                            label={`Action for the row from ${
                                row.original.row.date
                                    ? formatDay(row.original.row.date)
                                    : 'an unknown date'
                            }`}
                        />
                    ),
            },
        ],
        [setCustomer, setDecision],
    );

    const toImport = counts.create + counts.update;
    const checking = check.isPending && check.fetchStatus !== 'idle';
    const canImport =
        !!account &&
        toImport > 0 &&
        !checking &&
        !check.isError &&
        settings.isSuccess;

    const onImport = () => {
        const items: CommitItem[] = reviewRows
            .filter((item) => !item.blocked && item.decision !== 'skip')
            .map((item) => ({
                row: item.row as CommitItem['row'],
                decision: item.decision as CommitItem['decision'],
                customerId: item.customerId,
                target:
                    item.decision === 'update' && item.duplicate
                        ? item.duplicate
                        : undefined,
            }));
        setProgress({ done: 0, total: items.length });
        commit.mutate(
            {
                items,
                context: {
                    doubleEntryMode,
                    autoDraftToPending:
                        settings.data?.autoDraftToPending ?? false,
                    accountId: account,
                    counterAccountId: counterAccount || null,
                },
                invoiceEntries,
                onProgress: (done, total) => setProgress({ done, total }),
            },
            {
                onSuccess: onDone,
                onError: (error) => {
                    setProgress(null);
                    toast.error(error.message || 'The import failed.');
                },
            },
        );
    };

    const isInvoices = !!invoiceEntries;

    return (
        <div className="space-y-4">
            <Card>
                <CardContent className="grid gap-4 p-4 sm:p-6 md:grid-cols-2">
                    <div className="space-y-1.5">
                        <label
                            htmlFor={accountId}
                            className="text-sm font-medium"
                        >
                            {isInvoices ? 'Account' : 'Bank or cash account'}
                        </label>
                        <AccountSelect
                            id={accountId}
                            value={account}
                            onChange={chooseAccount}
                            placeholder="Choose an account"
                            excludeReadOnly
                            disabled={busy}
                        />
                        <p className="text-xs text-muted-foreground">
                            {isInvoices
                                ? 'Where the invoices are paid from or booked against, e.g. the bank or the suppliers account.'
                                : statementIban
                                  ? `The statement is for ${statementIban}. Choose the account it belongs to.`
                                  : 'The account these payments went through.'}
                        </p>
                    </div>
                    {doubleEntryMode && (
                        <div className="space-y-1.5">
                            <label
                                htmlFor={counterId}
                                className="text-sm font-medium"
                            >
                                Counter account{' '}
                                <span className="font-normal text-muted-foreground">
                                    (optional)
                                </span>
                            </label>
                            <AccountSelect
                                id={counterId}
                                value={counterAccount}
                                onChange={setCounterAccount}
                                placeholder="Set it per transaction later"
                                excludeReadOnly
                                disabled={busy}
                            />
                            <p className="text-xs text-muted-foreground">
                                The other side of every new row. Rows without
                                one are saved as drafts.
                            </p>
                        </div>
                    )}
                </CardContent>
            </Card>

            {check.isError && (
                <Alert variant="destructive" role="alert">
                    <CircleAlert aria-hidden="true" className="size-4" />
                    <AlertTitle>Couldn’t check for duplicates</AlertTitle>
                    <AlertDescription className="flex flex-wrap items-center gap-2">
                        {check.error.message}
                        <Button
                            size="xs"
                            variant="outline"
                            onClick={() => check.refetch()}
                        >
                            Try again
                        </Button>
                    </AlertDescription>
                </Alert>
            )}

            <DataTable
                columns={columns}
                data={visibleRows}
                getRowId={(item) => item.row.key}
                paginationKey="import"
                pageResetKey={filter}
                busy={busy}
                isLoading={checking && !check.data}
                getRowClassName={(item) =>
                    item.decision === 'skip' ? 'opacity-60' : ''
                }
                toolbar={
                    <div className="flex flex-wrap items-center gap-3">
                        <Select
                            value={filter}
                            onValueChange={(value) =>
                                setFilter((value || 'all') as RowFilter)
                            }
                        >
                            <SelectTrigger
                                aria-label="Show rows"
                                className="h-9 w-52"
                            >
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="all">
                                    All rows ({reviewRows.length})
                                </SelectItem>
                                <SelectItem value="duplicates">
                                    Possible duplicates ({counts.duplicates})
                                </SelectItem>
                                <SelectItem value="problems">
                                    Can’t import ({counts.problems})
                                </SelectItem>
                            </SelectContent>
                        </Select>
                        <p
                            className="text-sm text-muted-foreground"
                            aria-live="polite"
                        >
                            {checking
                                ? 'Checking for duplicates…'
                                : `${counts.create} new · ${counts.update} to update · ${counts.skip} skipped`}
                        </p>
                    </div>
                }
                bulkActions={(selected, clearSelection) => (
                    <>
                        <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                                setDecision(
                                    selected
                                        .filter((item) => !item.blocked)
                                        .map((item) => item.row.key),
                                    'create',
                                );
                                clearSelection();
                            }}
                        >
                            Create
                        </Button>
                        <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                                setDecision(
                                    selected.map((item) => item.row.key),
                                    'skip',
                                );
                                clearSelection();
                            }}
                        >
                            Skip
                        </Button>
                    </>
                )}
                renderCard={(row) => {
                    const item = row.original;
                    return (
                        <div className="space-y-2">
                            <div className="flex items-start justify-between gap-3">
                                <PayeeCell row={item.row} />
                                {item.row.amount !== null && (
                                    <Amount
                                        value={convertAmountFromMiliunits(
                                            item.row.amount,
                                        )}
                                        showPlus
                                    />
                                )}
                            </div>
                            <p className="text-sm text-muted-foreground tabular-nums">
                                {item.row.date
                                    ? formatDay(item.row.date)
                                    : 'No date'}
                            </p>
                            <RowState item={item} />
                            {!item.blocked && (
                                <div className="flex flex-wrap items-start gap-2">
                                    <CustomerCell
                                        item={item}
                                        onChange={setCustomer}
                                    />
                                    <DecisionSelect
                                        value={item.decision}
                                        canUpdate={!!item.duplicate}
                                        onChange={(decision) =>
                                            setDecision(
                                                [item.row.key],
                                                decision,
                                            )
                                        }
                                        label="Action for this row"
                                    />
                                </div>
                            )}
                        </div>
                    );
                }}
                emptyState={
                    <p className="py-6 text-center text-sm text-muted-foreground">
                        No rows match this filter.
                    </p>
                }
            />

            <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
                <Button variant="ghost" onClick={onBack} disabled={busy}>
                    <ArrowLeft aria-hidden="true" className="mr-2 size-4" />
                    Back
                </Button>
                <div className="flex flex-col items-stretch gap-1 sm:items-end">
                    <Button
                        onClick={onImport}
                        disabled={!canImport}
                        loading={busy}
                    >
                        {busy ? (
                            progress && progress.total > 0 ? (
                                `Importing ${progress.done} of ${progress.total}…`
                            ) : (
                                'Importing…'
                            )
                        ) : (
                            <>
                                {counts.update > 0 ? (
                                    <CopyCheck
                                        aria-hidden="true"
                                        className="mr-2 size-4"
                                    />
                                ) : (
                                    <Upload
                                        aria-hidden="true"
                                        className="mr-2 size-4"
                                    />
                                )}
                                {toImport === 0
                                    ? 'Nothing to import'
                                    : `Import ${toImport} ${toImport === 1 ? 'row' : 'rows'}`}
                            </>
                        )}
                    </Button>
                    {!account && toImport > 0 && (
                        <p className="text-xs text-muted-foreground">
                            Choose the account first.
                        </p>
                    )}
                    <p className="sr-only">From {fileName}</p>
                </div>
            </div>
        </div>
    );
}
