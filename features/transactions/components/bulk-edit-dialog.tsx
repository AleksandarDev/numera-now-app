'use client';

import { useMemo, useState } from 'react';
import { AccountSelect } from '@/components/account-select';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { useGetTags } from '@/features/tags/api/use-get-tags';
import { TagMultiSelect } from '@/features/tags/components/tag-multi-select';
import {
    useBulkUpdatePreview,
    useBulkUpdateTransactions,
} from '@/features/transactions/api/use-bulk-update-transactions';
import { countLabel } from '@/hooks/use-undoable-delete';
import {
    BULK_EDIT_LIMIT,
    BULK_STATUS_TARGETS,
    type BulkStatusTarget,
    type BulkTransactionChange,
    describeBulkSkip,
    suggestBulkStatus,
} from '@/lib/bulk-transaction-edit';
import { TRANSACTION_STATUS_INFO } from '@/lib/transaction-status';

export type BulkEditKind = BulkTransactionChange['type'];

type RowTag = { id: string; name: string; color?: string | null };

/** What the dialog reads from a selected row of the list. */
export type BulkEditTransaction = {
    id: string;
    status?: string | null;
    splitType?: string | null;
    tags?: RowTag[] | null;
    /** On a split: what its parts add up to. */
    splitSummary?: { status: string; tags: RowTag[] } | null;
};

export type BulkEdit = {
    kind: BulkEditKind;
    transactions: BulkEditTransaction[];
};

const TITLES: Record<BulkEditKind, string> = {
    status: 'Change status',
    tags: 'Change tags',
    accounts: 'Change accounts',
};

type BulkEditDialogProps = {
    /** The change being made; the dialog is open while it's set. */
    edit: BulkEdit | null;
    onClose: () => void;
    /** Runs once the change is saved. */
    onDone: () => void;
};

/**
 * Changes the status, tags or accounts of the selected transactions. Shows
 * how many will change, and why the others won't, before saving anything.
 */
export function BulkEditDialog({ edit, onClose, onDone }: BulkEditDialogProps) {
    return (
        <Dialog
            open={edit !== null}
            onOpenChange={(open) => !open && onClose()}
        >
            <DialogContent>
                {edit && (
                    <BulkEditForm
                        edit={edit}
                        onClose={onClose}
                        onDone={onDone}
                    />
                )}
            </DialogContent>
        </Dialog>
    );
}

function BulkEditForm({
    edit,
    onClose,
    onDone,
}: BulkEditDialogProps & {
    edit: BulkEdit;
}) {
    const { kind, transactions } = edit;
    const [status, setStatus] = useState<BulkStatusTarget>(() =>
        suggestBulkStatus(
            transactions.map((row) => row.splitSummary?.status ?? row.status),
        ),
    );
    const [addTagIds, setAddTagIds] = useState<string[]>([]);
    const [removeTagIds, setRemoveTagIds] = useState<string[]>([]);
    const [creditAccountId, setCreditAccountId] = useState('');
    const [debitAccountId, setDebitAccountId] = useState('');

    const ids = useMemo(() => transactions.map(({ id }) => id), [transactions]);
    const isOverLimit = ids.length > BULK_EDIT_LIMIT;
    const hasSplit = transactions.some(
        ({ splitType }) => splitType === 'parent',
    );
    const isSameAccount =
        creditAccountId !== '' && creditAccountId === debitAccountId;

    const change = useMemo((): BulkTransactionChange | null => {
        if (kind === 'status') return { type: 'status', status };
        if (kind === 'tags') {
            return addTagIds.length + removeTagIds.length > 0
                ? { type: 'tags', add: addTagIds, remove: removeTagIds }
                : null;
        }
        return (creditAccountId || debitAccountId) && !isSameAccount
            ? {
                  type: 'accounts',
                  creditAccountId: creditAccountId || undefined,
                  debitAccountId: debitAccountId || undefined,
              }
            : null;
    }, [
        kind,
        status,
        addTagIds,
        removeTagIds,
        creditAccountId,
        debitAccountId,
        isSameAccount,
    ]);

    const preview = useBulkUpdatePreview(ids, isOverLimit ? null : change);
    const mutation = useBulkUpdateTransactions();
    const count = preview.data?.updated ?? 0;
    const isReady = change !== null && !preview.isFetching && count > 0;

    return (
        <>
            <DialogHeader className="pr-6">
                <DialogTitle>{TITLES[kind]}</DialogTitle>
                <DialogDescription>
                    {countLabel(transactions.length, 'transaction')} selected.
                    {hasSplit &&
                        kind !== 'accounts' &&
                        ' For a split, all of its parts change.'}
                </DialogDescription>
            </DialogHeader>

            {isOverLimit ? (
                <p role="alert" className="text-sm text-destructive">
                    Up to {BULK_EDIT_LIMIT} transactions can change at once.
                    Select fewer and try again.
                </p>
            ) : (
                <div className="space-y-4">
                    {kind === 'status' && (
                        <div className="space-y-2">
                            <Label htmlFor="bulk-status">New status</Label>
                            <Select
                                value={status}
                                onValueChange={(value) => {
                                    const target = BULK_STATUS_TARGETS.find(
                                        (option) => option === value,
                                    );
                                    if (target) setStatus(target);
                                }}
                                disabled={mutation.isPending}
                            >
                                <SelectTrigger id="bulk-status">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    {BULK_STATUS_TARGETS.map((value) => (
                                        <SelectItem key={value} value={value}>
                                            {
                                                TRANSACTION_STATUS_INFO[value]
                                                    .label
                                            }
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>
                    )}
                    {kind === 'tags' && (
                        <BulkTagFields
                            transactions={transactions}
                            add={addTagIds}
                            remove={removeTagIds}
                            onAddChange={setAddTagIds}
                            onRemoveChange={setRemoveTagIds}
                            disabled={mutation.isPending}
                        />
                    )}
                    {kind === 'accounts' && (
                        <>
                            <div className="space-y-2">
                                <Label htmlFor="bulk-credit">
                                    Credit account
                                </Label>
                                <AccountSelect
                                    id="bulk-credit"
                                    value={creditAccountId}
                                    onChange={setCreditAccountId}
                                    placeholder="Keep as is"
                                    excludeReadOnly
                                    allowedTypes={['credit', 'neutral']}
                                    disabled={mutation.isPending}
                                />
                            </div>
                            <div className="space-y-2">
                                <Label htmlFor="bulk-debit">
                                    Debit account
                                </Label>
                                <AccountSelect
                                    id="bulk-debit"
                                    value={debitAccountId}
                                    onChange={setDebitAccountId}
                                    placeholder="Keep as is"
                                    excludeReadOnly
                                    allowedTypes={['debit', 'neutral']}
                                    disabled={mutation.isPending}
                                />
                            </div>
                            {isSameAccount && (
                                <p
                                    role="alert"
                                    className="text-sm text-destructive"
                                >
                                    Choose two different accounts.
                                </p>
                            )}
                        </>
                    )}

                    <BulkEditPreview change={change} preview={preview} />
                </div>
            )}

            <DialogFooter className="gap-2">
                <DialogClose
                    render={<Button variant="outline" />}
                    disabled={mutation.isPending}
                >
                    Cancel
                </DialogClose>
                <Button
                    loading={mutation.isPending}
                    disabled={!isReady}
                    onClick={() => {
                        if (!change) return;
                        mutation.mutate(
                            { ids, change },
                            {
                                onSuccess: () => {
                                    onDone();
                                    onClose();
                                },
                            },
                        );
                    }}
                >
                    {isReady
                        ? `Change ${countLabel(count, 'transaction')}`
                        : 'Change transactions'}
                </Button>
            </DialogFooter>
        </>
    );
}

function BulkTagFields({
    transactions,
    add,
    remove,
    onAddChange,
    onRemoveChange,
    disabled,
}: {
    transactions: BulkEditTransaction[];
    add: string[];
    remove: string[];
    onAddChange: (tagIds: string[]) => void;
    onRemoveChange: (tagIds: string[]) => void;
    disabled: boolean;
}) {
    const tagsQuery = useGetTags();
    const allTags = (tagsQuery.data ?? []).map(({ id, name, color }) => ({
        value: id,
        label: name,
        color,
    }));
    const usedTags = useMemo(() => {
        const tags = new Map<string, RowTag>();
        for (const row of transactions) {
            for (const tag of row.splitSummary?.tags ?? row.tags ?? []) {
                tags.set(tag.id, tag);
            }
        }
        return [...tags.values()]
            .sort((a, b) => a.name.localeCompare(b.name))
            .map(({ id, name, color }) => ({ value: id, label: name, color }));
    }, [transactions]);

    // A tag picked on one side leaves the other.
    const without = (tagIds: string[], taken: string[]) =>
        tagIds.filter((id) => !taken.includes(id));

    return (
        <>
            <div className="space-y-2">
                <Label htmlFor="bulk-tags-add">Add tags</Label>
                <TagMultiSelect
                    id="bulk-tags-add"
                    placeholder={
                        tagsQuery.isLoading ? 'Loading tags…' : 'Select tags…'
                    }
                    options={allTags}
                    value={add}
                    onChange={(tagIds) => {
                        onAddChange(tagIds);
                        onRemoveChange(without(remove, tagIds));
                    }}
                    disabled={disabled || tagsQuery.isLoading}
                />
            </div>
            <div className="space-y-2">
                <Label htmlFor="bulk-tags-remove">Remove tags</Label>
                <TagMultiSelect
                    id="bulk-tags-remove"
                    placeholder={
                        usedTags.length > 0
                            ? 'Select tags…'
                            : 'These transactions have no tags'
                    }
                    options={usedTags}
                    value={remove}
                    onChange={(tagIds) => {
                        onRemoveChange(tagIds);
                        onAddChange(without(add, tagIds));
                    }}
                    disabled={disabled || usedTags.length === 0}
                />
            </div>
        </>
    );
}

/** How many will change, and why the others won't. */
function BulkEditPreview({
    change,
    preview,
}: {
    change: BulkTransactionChange | null;
    preview: ReturnType<typeof useBulkUpdatePreview>;
}) {
    const { data, error, isFetching } = preview;

    return (
        <div
            aria-live="polite"
            aria-busy={isFetching}
            // A steady height, so the buttons don't move as the counts load.
            className="min-h-24 rounded-md border bg-muted/40 p-3 text-sm"
        >
            {!change ? (
                <p className="text-muted-foreground">
                    Choose a change to see what it does.
                </p>
            ) : isFetching ? (
                <div className="space-y-2">
                    <span className="sr-only">Checking the transactions</span>
                    <Skeleton className="h-4 w-1/2" />
                    <Skeleton className="h-4 w-3/4" />
                </div>
            ) : error || !data ? (
                <p className="text-destructive">
                    {error?.message ?? 'Couldn’t check these transactions.'}
                </p>
            ) : (
                <div className="space-y-2">
                    <p className="font-medium">
                        {data.updated > 0
                            ? `${countLabel(data.updated, 'transaction')} will change`
                            : 'Nothing will change'}
                    </p>
                    {data.promoted > 0 && (
                        <p className="text-muted-foreground">
                            {countLabel(data.promoted, 'draft')} will also move
                            to Pending, as set in Settings.
                        </p>
                    )}
                    {data.skipped.length > 0 && (
                        <div className="text-muted-foreground">
                            <p>Skipped:</p>
                            <ul className="mt-1 space-y-1">
                                {data.skipped.map(({ reason, count }) => (
                                    <li key={reason} className="flex gap-2">
                                        <span className="min-w-6 text-right tabular-nums text-foreground">
                                            {count}
                                        </span>
                                        <span>
                                            {describeBulkSkip(reason, change)}
                                        </span>
                                    </li>
                                ))}
                            </ul>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
