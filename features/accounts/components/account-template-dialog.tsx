'use client';

import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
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
import { Skeleton } from '@/components/ui/skeleton';
import { useCreateTemplateAccounts } from '@/features/accounts/api/use-create-template-accounts';
import { useGetAccounts } from '@/features/accounts/api/use-get-accounts';
import { useGetSettings } from '@/features/settings/api/use-get-settings';
import { countLabel } from '@/hooks/use-undoable-delete';
import {
    ACCOUNT_TEMPLATES,
    type AccountTemplate,
    pickAccountTemplate,
    planAccountTemplate,
} from '@/lib/account-templates';
import { ACCOUNT_CLASS_LABELS } from '@/lib/accounting';
import { cn } from '@/lib/utils';

type AccountTemplateDialogProps = {
    open: boolean;
    onOpenChange: (open: boolean) => void;
};

/** Shows a ready-made chart of accounts, and creates it. */
export function AccountTemplateDialog({
    open,
    onOpenChange,
}: AccountTemplateDialogProps) {
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="flex max-w-2xl flex-col overflow-hidden">
                {open && (
                    <AccountTemplateForm onDone={() => onOpenChange(false)} />
                )}
            </DialogContent>
        </Dialog>
    );
}

function AccountTemplateForm({ onDone }: { onDone: () => void }) {
    const [chosenId, setChosenId] = useState<AccountTemplate['id'] | null>(
        null,
    );
    const settingsQuery = useGetSettings();
    // Closed accounts too: their codes are taken as well.
    const accountsQuery = useGetAccounts({
        accountId: null,
        pageSize: 9999,
        showClosed: true,
    });
    const createAccounts = useCreateTemplateAccounts();

    const template =
        ACCOUNT_TEMPLATES.find(({ id }) => id === chosenId) ??
        pickAccountTemplate(settingsQuery.data?.defaultCustomerCountry);
    const other = ACCOUNT_TEMPLATES.find(({ id }) => id !== template.id);
    const isLoading = accountsQuery.isLoading || settingsQuery.isLoading;
    const { toCreate, taken } = planAccountTemplate(
        template,
        accountsQuery.data ?? [],
    );
    const existingNames = new Map(
        taken.map(({ account, existingName }) => [account.code, existingName]),
    );

    return (
        <>
            <DialogHeader className="pr-6">
                <DialogTitle>Use an accounts template</DialogTitle>
                <DialogDescription>
                    You can rename, close or add accounts afterwards.
                </DialogDescription>
            </DialogHeader>

            {accountsQuery.isError ? (
                <p role="alert" className="text-sm text-destructive">
                    Your accounts didn’t load, so there’s no telling which codes
                    are taken. Close this and try again.
                </p>
            ) : isLoading ? (
                <div className="space-y-2" aria-hidden="true">
                    <Skeleton className="h-16 w-full" />
                    <Skeleton className="h-64 w-full" />
                </div>
            ) : (
                <>
                    <div className="flex flex-col items-start gap-x-4 gap-y-2 sm:flex-row sm:justify-between">
                        <div className="min-w-0 space-y-0.5">
                            <h3 className="text-sm font-medium">
                                {template.name}
                            </h3>
                            <p className="text-sm text-muted-foreground">
                                {template.description}
                            </p>
                        </div>
                        {other && (
                            <Button
                                variant="outline"
                                size="sm"
                                className="shrink-0"
                                onClick={() => setChosenId(other.id)}
                                disabled={createAccounts.isPending}
                            >
                                {other.id === 'hr-rrif'
                                    ? 'Use the Croatian plan'
                                    : 'Use the general plan'}
                            </Button>
                        )}
                    </div>

                    <TemplatePreview
                        key={template.id}
                        template={template}
                        existingNames={existingNames}
                    />

                    {taken.length > 0 && (
                        <p className="text-sm text-muted-foreground">
                            {toCreate.length > 0
                                ? `You already have ${countLabel(taken.length, 'code')} from this template. ${taken.length === 1 ? 'That account stays' : 'Those accounts stay'} as they are.`
                                : 'You already have every code in this template.'}
                        </p>
                    )}
                </>
            )}

            <DialogFooter className="gap-2">
                <DialogClose render={<Button variant="outline" />}>
                    Cancel
                </DialogClose>
                <Button
                    loading={createAccounts.isPending}
                    disabled={
                        isLoading ||
                        accountsQuery.isError ||
                        toCreate.length === 0
                    }
                    onClick={() =>
                        createAccounts.mutate(toCreate, { onSuccess: onDone })
                    }
                >
                    {isLoading || toCreate.length === 0
                        ? 'Create accounts'
                        : `Create ${countLabel(toCreate.length, 'account')}`}
                </Button>
            </DialogFooter>
        </>
    );
}

function TemplatePreview({
    template,
    existingNames,
}: {
    template: AccountTemplate;
    existingNames: ReadonlyMap<string, string>;
}) {
    return (
        <section
            aria-label={`Accounts in ${template.name}`}
            // The list scrolls, so it has to be reachable by keyboard.
            // biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable region
            tabIndex={0}
            className="min-h-32 flex-1 overflow-y-auto rounded-md border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
            <ul className="divide-y text-sm">
                {template.accounts.map((account) => {
                    const existingName = existingNames.get(account.code);
                    const isTaken = existingName !== undefined;
                    const isTopLevel = account.code.length === 1;
                    return (
                        <li
                            key={account.code}
                            className={cn(
                                'flex items-center gap-3 py-1.5 pr-3',
                                isTopLevel && 'bg-muted/50',
                            )}
                            style={{
                                paddingLeft: `${0.75 + (account.code.length - 1) * 0.75}rem`,
                            }}
                        >
                            <span className="w-8 shrink-0 font-mono text-xs text-muted-foreground">
                                {account.code}
                            </span>
                            <span
                                className={cn(
                                    'min-w-0 flex-1 break-words',
                                    account.isReadOnly && 'font-medium',
                                    isTaken && 'text-muted-foreground',
                                )}
                            >
                                {account.name}
                            </span>
                            {isTaken ? (
                                <span className="max-w-[45%] shrink-0 truncate text-xs text-muted-foreground">
                                    You have {existingName}
                                </span>
                            ) : (
                                isTopLevel && (
                                    <Badge variant="info">
                                        {
                                            ACCOUNT_CLASS_LABELS[
                                                account.accountClass
                                            ]
                                        }
                                    </Badge>
                                )
                            )}
                        </li>
                    );
                })}
            </ul>
        </section>
    );
}
