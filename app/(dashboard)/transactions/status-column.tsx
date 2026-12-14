'use client';

import { AlertCircle } from 'lucide-react';
import { useState } from 'react';
import { StatusBadge } from '@/components/status-badge';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
    Tooltip,
    TooltipContent,
    TooltipTrigger,
} from '@/components/ui/tooltip';
import type { AdvanceStatusTransaction } from '@/features/transactions/api/use-advance-status';
import { StatusAdvanceMenuItem } from '@/features/transactions/components/status-advance-menu-item';
import { useStatusTransition } from '@/features/transactions/hooks/use-status-transition';
import { cn } from '@/lib/utils';

type StatusColumnProps = {
    transactionId: string;
    status: string;
    readOnly?: boolean;
    transaction: AdvanceStatusTransaction;
    documentCount?: number;
    requiredDocumentTypes?: number;
    attachedRequiredTypes?: number;
    minRequiredDocuments?: number;
};

export const StatusColumn = ({
    transactionId,
    status,
    readOnly = false,
    transaction,
    documentCount,
    requiredDocumentTypes = 0,
    attachedRequiredTypes = 0,
    minRequiredDocuments = 0,
}: StatusColumnProps) => {
    const [menuOpen, setMenuOpen] = useState(false);
    const transition = useStatusTransition({
        transactionId,
        status,
        transaction,
        documents: {
            requiredTypes: requiredDocumentTypes,
            minRequired: minRequiredDocuments,
            attachedTypes: attachedRequiredTypes,
        },
        documentCount,
        checkServer: menuOpen,
    });
    const { current, next } = transition;

    if (readOnly) {
        return <StatusBadge status={current} />;
    }

    if (!next || transition.automatic) {
        return (
            <Tooltip>
                <TooltipTrigger
                    render={
                        <StatusBadge
                            status={current}
                            data-row-interactive="true"
                        />
                    }
                />
                {transition.automatic && (
                    <TooltipContent className="max-w-xs">
                        <p>
                            Draft moves to Pending by itself once the required
                            fields are filled and saved.
                        </p>
                    </TooltipContent>
                )}
            </Tooltip>
        );
    }

    // Missing documents are known without asking the server, so the badge
    // can warn about them up front.
    const documentBlocker =
        next === 'reconciled'
            ? transition.unmet.find((blocker) => blocker.id === 'documents')
            : undefined;

    return (
        <DropdownMenu onOpenChange={setMenuOpen}>
            <Tooltip>
                <TooltipTrigger
                    render={
                        <DropdownMenuTrigger
                            render={
                                <button
                                    type="button"
                                    data-row-interactive="true"
                                    className="rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                                />
                            }
                        />
                    }
                >
                    <StatusBadge
                        status={current}
                        className={cn(
                            'cursor-pointer transition-opacity hover:opacity-80',
                            documentBlocker && 'border-warning/60',
                        )}
                        leading={
                            documentBlocker && (
                                <>
                                    <AlertCircle
                                        className="mr-1 size-3 text-warning"
                                        aria-hidden="true"
                                    />
                                    <span className="sr-only">
                                        Documents required.{' '}
                                    </span>
                                </>
                            )
                        }
                    />
                </TooltipTrigger>
                {documentBlocker && (
                    <TooltipContent className="max-w-xs">
                        <p>{documentBlocker.action} before reconciling.</p>
                    </TooltipContent>
                )}
            </Tooltip>
            <DropdownMenuContent align="start">
                <StatusAdvanceMenuItem transition={transition} />
            </DropdownMenuContent>
        </DropdownMenu>
    );
};
