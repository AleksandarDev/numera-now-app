'use client';

import { CircleCheck } from 'lucide-react';
import Link from 'next/link';
import { type ReactNode, useState } from 'react';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { AccountTemplateDialog } from '@/features/accounts/components/account-template-dialog';
import { useNewAccount } from '@/features/accounts/hooks/use-new-accounts';
import { useUpdateSettings } from '@/features/settings/api/use-update-settings';
import { settingsHref } from '@/features/settings/settings-sections';
import { countLabel } from '@/hooks/use-undoable-delete';
import type { OnboardingStepId } from '@/lib/onboarding';
import { cn } from '@/lib/utils';
import { useAddUsualDocumentTypes } from '../api/use-add-usual-document-types';
import { useDismissOnboarding } from '../api/use-dismiss-onboarding';
import { type Onboarding, useGetOnboarding } from '../api/use-get-onboarding';

/**
 * The setup checklist above the dashboard's widgets. It isn't a widget, so
 * saved layouts don't know about it. Steps tick themselves from the books.
 */
export function OnboardingCard() {
    const { data } = useGetOnboarding();

    if (!data?.isVisible) return null;
    return <OnboardingChecklist onboarding={data} />;
}

function OnboardingChecklist({ onboarding }: { onboarding: Onboarding }) {
    const [isTemplateOpen, setTemplateOpen] = useState(false);
    const newAccount = useNewAccount();
    const updateSettings = useUpdateSettings();
    const addDocumentTypes = useAddUsualDocumentTypes();
    const dismiss = useDismissOnboarding();

    const { steps, doneCount } = onboarding;
    const nextStepId = steps.find((step) => !step.done)?.id;
    const chosenMode = updateSettings.isPending
        ? updateSettings.variables?.doubleEntryMode
        : undefined;

    // The next step's first action is the one filled button on the card.
    const primary = (id: OnboardingStepId) =>
        id === nextStepId ? 'default' : 'outline';

    const content: Record<
        OnboardingStepId,
        {
            title: string;
            description: string;
            /** What replaces the description and actions once it's done. */
            summary: ReactNode;
            actions: ReactNode;
        }
    > = {
        mode: {
            title: 'Choose how you keep books',
            description:
                'Single entry records money in and out of one account. Double entry gives every transaction a debit and a credit account, which the balance sheet needs.',
            summary: (
                <>
                    {onboarding.doubleEntryMode
                        ? 'Double entry'
                        : 'Single entry'}
                    {'. '}
                    <StepLink href={settingsHref('accounting')}>
                        Change
                    </StepLink>
                </>
            ),
            actions: (
                <>
                    <Button
                        size="sm"
                        variant={primary('mode')}
                        loading={chosenMode === false}
                        disabled={updateSettings.isPending}
                        onClick={() =>
                            updateSettings.mutate({ doubleEntryMode: false })
                        }
                    >
                        Single entry
                    </Button>
                    <Button
                        size="sm"
                        variant={primary('mode')}
                        loading={chosenMode === true}
                        disabled={updateSettings.isPending}
                        onClick={() =>
                            updateSettings.mutate({ doubleEntryMode: true })
                        }
                    >
                        Double entry
                    </Button>
                </>
            ),
        },
        accounts: {
            title: 'Set up your accounts',
            description:
                'Start from a ready-made chart of accounts, or bring your own.',
            summary: (
                <>
                    {countLabel(onboarding.accountCount, 'account')}
                    {'. '}
                    <StepLink href="/accounts">View accounts</StepLink>
                </>
            ),
            actions: (
                <>
                    <Button
                        size="sm"
                        variant={primary('accounts')}
                        onClick={() => setTemplateOpen(true)}
                    >
                        Use a template
                    </Button>
                    <Link
                        href="/accounts"
                        className={buttonVariants({
                            size: 'sm',
                            variant: 'outline',
                        })}
                    >
                        Import a CSV
                    </Link>
                    <Button
                        size="sm"
                        variant="outline"
                        onClick={newAccount.onOpen}
                    >
                        Add by hand
                    </Button>
                </>
            ),
        },
        transactions: {
            title: 'Bring in transactions',
            description:
                'Import a bank statement, or connect the bank and let them come in.',
            summary: (
                <>
                    {countLabel(onboarding.transactionCount, 'transaction')}
                    {'. '}
                    <StepLink href="/transactions">View transactions</StepLink>
                </>
            ),
            actions: (
                <>
                    <Link
                        href="/transactions/import"
                        className={buttonVariants({
                            size: 'sm',
                            variant: primary('transactions'),
                        })}
                    >
                        Import a file
                    </Link>
                    <Link
                        href={`${settingsHref('connections')}?connection=banking`}
                        className={buttonVariants({
                            size: 'sm',
                            variant: 'outline',
                        })}
                    >
                        Connect a bank
                    </Link>
                </>
            ),
        },
        'document-types': {
            title: 'Add document types',
            description:
                'Labels for the files you attach: invoice, receipt, contract and bank statement.',
            summary: (
                <>
                    {countLabel(onboarding.documentTypeCount, 'document type')}
                    {'. '}
                    <StepLink href={settingsHref('documents')}>Manage</StepLink>
                </>
            ),
            actions: (
                <>
                    <Button
                        size="sm"
                        variant={primary('document-types')}
                        loading={addDocumentTypes.isPending}
                        onClick={() => addDocumentTypes.mutate()}
                    >
                        Add the usual ones
                    </Button>
                    <Link
                        href={settingsHref('documents')}
                        className={buttonVariants({
                            size: 'sm',
                            variant: 'outline',
                        })}
                    >
                        Manage
                    </Link>
                </>
            ),
        },
        connection: {
            title: 'Connect a bank or Stripe',
            description:
                'New payments arrive on their own, so you import less by hand.',
            summary: (
                <>
                    {[
                        onboarding.hasBankConnection && 'Bank',
                        onboarding.hasStripeConnection && 'Stripe',
                    ]
                        .filter(Boolean)
                        .join(' and ')}{' '}
                    connected.{' '}
                    <StepLink href={settingsHref('connections')}>
                        Manage
                    </StepLink>
                </>
            ),
            actions: (
                <Link
                    href={settingsHref('connections')}
                    className={buttonVariants({
                        size: 'sm',
                        variant: primary('connection'),
                    })}
                >
                    See connections
                </Link>
            ),
        },
    };

    return (
        <Card className="p-0" role="region" aria-labelledby="onboarding-title">
            <div className="flex items-start justify-between gap-3 px-4 pb-3 pt-4">
                <div className="min-w-0 space-y-0.5">
                    <h2
                        id="onboarding-title"
                        className="text-lg font-semibold tracking-tight"
                    >
                        Set up your workspace
                    </h2>
                    <p
                        aria-live="polite"
                        className="text-sm tabular-nums text-muted-foreground"
                    >
                        {doneCount} of {steps.length} done
                    </p>
                </div>
                <Button
                    size="sm"
                    variant="ghost"
                    className="-mr-1 shrink-0"
                    onClick={() => dismiss.mutate(true)}
                >
                    Dismiss
                </Button>
            </div>
            <ol className="divide-y border-t">
                {steps.map(({ id, done }, index) => {
                    const { title, description, summary, actions } =
                        content[id];
                    return (
                        <li
                            key={id}
                            className={cn(
                                'flex gap-3 px-4',
                                done ? 'py-2.5' : 'py-4',
                            )}
                        >
                            {done ? (
                                <CircleCheck
                                    aria-hidden="true"
                                    className="size-6 shrink-0 text-positive"
                                />
                            ) : (
                                <span
                                    aria-hidden="true"
                                    className="flex size-6 shrink-0 items-center justify-center rounded-full border text-xs font-medium tabular-nums text-muted-foreground"
                                >
                                    {index + 1}
                                </span>
                            )}
                            {done ? (
                                <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2 text-sm leading-6">
                                    <h3 className="font-medium text-muted-foreground">
                                        {title}
                                        <span className="sr-only"> (done)</span>
                                    </h3>
                                    <p className="text-muted-foreground">
                                        {summary}
                                    </p>
                                </div>
                            ) : (
                                <div className="flex min-w-0 flex-1 flex-col gap-3 xl:flex-row xl:items-center xl:justify-between xl:gap-6">
                                    <div className="min-w-0 space-y-0.5 text-sm">
                                        <h3 className="font-medium leading-6">
                                            {title}
                                        </h3>
                                        <p className="max-w-prose text-muted-foreground">
                                            {description}
                                        </p>
                                    </div>
                                    <div className="flex shrink-0 flex-wrap gap-2">
                                        {actions}
                                    </div>
                                </div>
                            )}
                        </li>
                    );
                })}
            </ol>
            <AccountTemplateDialog
                open={isTemplateOpen}
                onOpenChange={setTemplateOpen}
            />
        </Card>
    );
}

function StepLink({ href, children }: { href: string; children: ReactNode }) {
    return (
        <Link
            href={href}
            className="rounded-sm text-foreground underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
            {children}
        </Link>
    );
}
