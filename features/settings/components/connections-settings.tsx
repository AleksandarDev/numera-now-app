'use client';

import { formatDistanceToNowStrict } from 'date-fns';
import {
    ChevronRight,
    CreditCard,
    Landmark,
    type LucideIcon,
} from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { parseAsStringLiteral, useQueryState } from 'nuqs';
import { type ReactNode, useState } from 'react';
import { BankIntegrationCard } from '@/components/bank-integration-card';
import { StripeIntegrationCard } from '@/components/stripe-integration-card';
import {
    Sheet,
    SheetBody,
    SheetContent,
    SheetDescription,
    SheetHeader,
    SheetTitle,
} from '@/components/ui/sheet';
import {
    useGetBankConnections,
    useGetBankingSettings,
    useGetStripeSettings,
} from '@/features/settings/api';
import { bankingProviderConfig } from '@/lib/banking/provider-config';
import { cn } from '@/lib/utils';
import {
    type ConnectionStatus,
    getBankingStatus,
    getStripeStatus,
} from '../connection-status';
import { hasBankCallback } from '../settings-sections';
import { SettingsSection } from './settings-section';

const CONNECTIONS = ['banking', 'stripe'] as const;
type ConnectionId = (typeof CONNECTIONS)[number];

type TileStatus = ConnectionStatus | { kind: 'loading' } | { kind: 'error' };

const describeStatus = (
    status: TileStatus,
): { label: string; detail?: string; dot: string } => {
    switch (status.kind) {
        case 'loading':
            return { label: 'Checking…', dot: 'bg-muted-foreground/30' };
        case 'error':
            return {
                label: 'Status unavailable',
                detail: 'Open to check',
                dot: 'bg-muted-foreground/30',
            };
        case 'not-set-up':
            return {
                label: 'Not set up',
                dot: 'border border-muted-foreground/60',
            };
        case 'incomplete':
            return {
                label: 'Not connected',
                detail: status.detail,
                dot: 'border border-muted-foreground/60',
            };
        case 'off':
            return {
                label: 'Off',
                detail: 'Syncing is turned off',
                dot: 'bg-muted-foreground/60',
            };
        case 'attention':
            return {
                label: 'Needs attention',
                detail: status.detail,
                dot: 'bg-warning',
            };
        case 'connected':
            return {
                label: 'Connected',
                detail: status.lastSyncAt
                    ? `last sync ${formatDistanceToNowStrict(status.lastSyncAt, { addSuffix: true })}`
                    : 'not synced yet',
                dot: 'bg-positive',
            };
    }
};

type ConnectionTileProps = {
    title: string;
    description: string;
    icon: LucideIcon;
    status: TileStatus;
    onOpen: () => void;
};

function ConnectionTile({
    title,
    description,
    icon: Icon,
    status,
    onOpen,
}: ConnectionTileProps) {
    const { label, detail, dot } = describeStatus(status);

    return (
        <button
            type="button"
            onClick={onOpen}
            aria-haspopup="dialog"
            className="group flex w-full flex-col gap-4 rounded-lg border bg-card p-4 text-left text-card-foreground shadow-sm transition-colors hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
            <span className="flex w-full items-start gap-3">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-md border bg-background">
                    <Icon className="size-5" aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                    <span className="block font-semibold">{title}</span>
                    <span className="block text-sm text-muted-foreground">
                        {description}
                    </span>
                </span>
                <ChevronRight
                    className="mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
                    aria-hidden="true"
                />
            </span>
            <span className="flex flex-wrap items-center gap-x-1.5 text-sm">
                <span
                    className={cn('size-2 shrink-0 rounded-full', dot)}
                    aria-hidden="true"
                />
                <span className="ml-0.5 font-medium">{label}</span>
                {detail && (
                    <span className="text-muted-foreground">· {detail}</span>
                )}
            </span>
        </button>
    );
}

/** One integration's existing settings card, in a sheet of its own. */
function ConnectionSheet({
    open,
    onClose,
    title,
    description,
    children,
}: {
    open: boolean;
    onClose: () => void;
    title: string;
    description: string;
    children: ReactNode;
}) {
    return (
        <Sheet
            open={open}
            onOpenChange={(next) => {
                if (!next) onClose();
            }}
        >
            <SheetContent className="sm:max-w-2xl lg:max-w-2xl">
                {/* The card inside has its own visible title. */}
                <SheetHeader className="sr-only">
                    <SheetTitle>{title}</SheetTitle>
                    <SheetDescription>{description}</SheetDescription>
                </SheetHeader>
                <SheetBody className="pb-6 pt-5 [&>[data-slot=card]]:border-0 [&>[data-slot=card]]:bg-transparent [&>[data-slot=card]]:p-0 [&>[data-slot=card]]:shadow-none">
                    {children}
                </SheetBody>
            </SheetContent>
        </Sheet>
    );
}

const bankingDescription = `Import transactions from your bank accounts through ${bankingProviderConfig.name}.`;
const stripeDescription = 'Turn Stripe payments into transactions.';

export function ConnectionsSettings() {
    const [connection, setConnection] = useQueryState(
        'connection',
        parseAsStringLiteral(CONNECTIONS),
    );
    // Back from the bank's sign-in, the bank card reads the callback params
    // and then clears the whole query, `connection` included. Keep its sheet
    // open until the user closes it.
    const searchParams = useSearchParams();
    const [returnedFromBank, setReturnedFromBank] = useState(() =>
        hasBankCallback(searchParams),
    );
    const openConnection: ConnectionId | null =
        connection ?? (returnedFromBank ? 'banking' : null);
    const close = () => {
        setReturnedFromBank(false);
        void setConnection(null);
    };

    const bankingSettings = useGetBankingSettings();
    const bankConnections = useGetBankConnections();
    const stripeSettings = useGetStripeSettings();

    const bankingStatus: TileStatus =
        bankingSettings.isLoading || bankConnections.isLoading
            ? { kind: 'loading' }
            : bankingSettings.isError || bankConnections.isError
              ? { kind: 'error' }
              : getBankingStatus(
                    bankingSettings.data,
                    bankConnections.data ?? [],
                );
    const stripeStatus: TileStatus = stripeSettings.isLoading
        ? { kind: 'loading' }
        : stripeSettings.isError
          ? { kind: 'error' }
          : getStripeStatus(stripeSettings.data);

    return (
        <SettingsSection slug="connections">
            <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,20rem),1fr))] gap-4">
                <ConnectionTile
                    title="Banking"
                    description={bankingDescription}
                    icon={Landmark}
                    status={bankingStatus}
                    onOpen={() => void setConnection('banking')}
                />
                <ConnectionTile
                    title="Stripe"
                    description={stripeDescription}
                    icon={CreditCard}
                    status={stripeStatus}
                    onOpen={() => void setConnection('stripe')}
                />
            </div>

            <ConnectionSheet
                open={openConnection === 'banking'}
                onClose={close}
                title="Banking"
                description={bankingDescription}
            >
                <BankIntegrationCard />
            </ConnectionSheet>
            <ConnectionSheet
                open={openConnection === 'stripe'}
                onClose={close}
                title="Stripe"
                description={stripeDescription}
            >
                <StripeIntegrationCard />
            </ConnectionSheet>
        </SettingsSection>
    );
}
