'use client';

import { UserPlus } from 'lucide-react';
import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import {
    useCreateCustomersFromPayees,
    useGetPayeeCandidates,
} from '@/features/customers/api/use-payee-candidates';
import { countLabel } from '@/hooks/use-undoable-delete';

const createLabel = (count: number) =>
    `Create ${countLabel(count, 'customer')} from imported payees`;

/** Opens the list of payees. Nothing when every payee is a customer. */
export function CreateFromPayeesButton() {
    const [open, setOpen] = useState(false);
    const { data } = useGetPayeeCandidates();

    if (!data?.length) return null;
    return (
        <>
            <Button onClick={() => setOpen(true)}>
                <UserPlus aria-hidden="true" className="mr-1 size-4" />
                {createLabel(data.length)}
            </Button>
            <PayeesDialog open={open} onOpenChange={setOpen} />
        </>
    );
}

/** How many payees were on offer when the banner was last hidden. */
const HIDDEN_COUNT_KEY = 'numera:payees-banner-hidden-count';

const readHiddenCount = () => {
    try {
        return Number(localStorage.getItem(HIDDEN_COUNT_KEY)) || 0;
    } catch {
        return 0;
    }
};

/**
 * The same offer above a list that already has customers. Hiding it lasts
 * until there are more payees than now, since plenty of them (shops, cafés)
 * never need a customer.
 */
export function PayeesBanner() {
    const [open, setOpen] = useState(false);
    const [hiddenCount, setHiddenCount] = useState(readHiddenCount);
    const { data } = useGetPayeeCandidates();
    const count = data?.length ?? 0;

    const hide = () => {
        setHiddenCount(count);
        try {
            localStorage.setItem(HIDDEN_COUNT_KEY, String(count));
        } catch {
            // Private browsing: it stays hidden until the page is left.
        }
    };

    if (count <= hiddenCount) return null;
    return (
        <section
            aria-label="Payees without a customer"
            className="flex flex-col gap-3 rounded-lg border bg-card px-4 py-3 shadow-sm sm:flex-row sm:items-center sm:justify-between"
        >
            <p className="min-w-0 text-sm">
                <span className="font-medium">
                    {countLabel(count, 'payee')} {count === 1 ? 'has' : 'have'}{' '}
                    no customer yet.
                </span>{' '}
                <span className="text-muted-foreground">
                    Create them here and their transactions get linked.
                </span>
            </p>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
                <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => setOpen(true)}
                >
                    {createLabel(count)}
                </Button>
                <Button size="sm" variant="ghost" onClick={hide}>
                    Hide
                </Button>
            </div>
            <PayeesDialog open={open} onOpenChange={setOpen} />
        </section>
    );
}

function PayeesDialog({
    open,
    onOpenChange,
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
}) {
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="flex max-w-2xl flex-col overflow-hidden">
                {open && <PayeesForm onDone={() => onOpenChange(false)} />}
            </DialogContent>
        </Dialog>
    );
}

function PayeesForm({ onDone }: { onDone: () => void }) {
    const id = useId();
    const { data = [] } = useGetPayeeCandidates();
    const createCustomers = useCreateCustomersFromPayees();
    // The ones left out, so payees that arrive while this is open are in.
    const [excluded, setExcluded] = useState<ReadonlySet<string>>(new Set());

    const chosen = data.filter(({ key }) => !excluded.has(key));
    const hasLocked = data.some(({ lockedCount }) => lockedCount > 0);

    const toggle = (key: string, isChosen: boolean) =>
        setExcluded((previous) => {
            const next = new Set(previous);
            if (isChosen) next.delete(key);
            else next.add(key);
            return next;
        });

    return (
        <>
            <DialogHeader className="pr-6">
                <DialogTitle>Create customers from payees</DialogTitle>
                <DialogDescription>
                    Each payee becomes a customer, and its transactions are
                    linked to it.
                    {hasLocked &&
                        ' Completed and reconciled transactions, and those in a closed period, stay as they are.'}
                </DialogDescription>
            </DialogHeader>

            <div className="flex min-h-0 flex-1 flex-col rounded-md border">
                <div className="flex items-center gap-3 border-b bg-muted/50 px-3 py-2">
                    <Checkbox
                        id={`${id}-all`}
                        checked={
                            chosen.length > 0 && chosen.length < data.length
                                ? 'indeterminate'
                                : chosen.length > 0
                        }
                        onCheckedChange={(checked) =>
                            setExcluded(
                                checked === true
                                    ? new Set()
                                    : new Set(data.map(({ key }) => key)),
                            )
                        }
                    />
                    <label
                        htmlFor={`${id}-all`}
                        className="flex-1 text-sm font-medium"
                    >
                        All payees
                    </label>
                    <span className="text-sm tabular-nums text-muted-foreground">
                        {chosen.length} of {data.length}
                    </span>
                </div>
                <ul className="min-h-0 flex-1 divide-y overflow-y-auto">
                    {data.map((payee, index) => (
                        <li
                            key={payee.key}
                            className="flex items-start gap-3 px-3 py-2.5"
                        >
                            <Checkbox
                                id={`${id}-${index}`}
                                className="mt-0.5"
                                checked={!excluded.has(payee.key)}
                                onCheckedChange={(checked) =>
                                    toggle(payee.key, checked === true)
                                }
                            />
                            <label
                                htmlFor={`${id}-${index}`}
                                className="min-w-0 flex-1 space-y-0.5 text-sm"
                            >
                                <span className="block break-words font-medium">
                                    {payee.name}
                                </span>
                                {payee.otherNames.length > 0 && (
                                    <span className="block break-words text-muted-foreground">
                                        Also as {payee.otherNames.join(', ')}
                                    </span>
                                )}
                                {payee.ibans.map((iban) => (
                                    <span
                                        key={iban}
                                        className="block break-all font-mono text-xs text-muted-foreground"
                                    >
                                        {iban}
                                    </span>
                                ))}
                            </label>
                            <span className="shrink-0 text-right text-sm tabular-nums text-muted-foreground">
                                {countLabel(
                                    payee.transactionCount,
                                    'transaction',
                                )}
                                {payee.lockedCount > 0 && (
                                    <span className="block text-xs">
                                        {payee.lockedCount} locked
                                    </span>
                                )}
                            </span>
                        </li>
                    ))}
                </ul>
            </div>

            <DialogFooter className="gap-2">
                <DialogClose render={<Button variant="outline" />}>
                    Cancel
                </DialogClose>
                <Button
                    loading={createCustomers.isPending}
                    disabled={chosen.length === 0}
                    onClick={() =>
                        createCustomers.mutate(
                            chosen.map(({ key }) => key),
                            { onSuccess: onDone },
                        )
                    }
                >
                    {chosen.length === 0
                        ? 'Create customers'
                        : `Create ${countLabel(chosen.length, 'customer')}`}
                </Button>
            </DialogFooter>
        </>
    );
}
