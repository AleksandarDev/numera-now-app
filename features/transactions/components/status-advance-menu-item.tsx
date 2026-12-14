'use client';

import { AlertCircle, ArrowRight } from 'lucide-react';
import { useId } from 'react';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import type { StatusTransition } from '@/features/transactions/hooks/use-status-transition';
import { TRANSACTION_STATUS_INFO } from '@/lib/transaction-status';

/**
 * "Advance to {next}" for a menu. While something stands in the way the
 * item is disabled and the reasons show under it, as its description.
 */
export function StatusAdvanceMenuItem({
    transition,
    disabled = false,
}: {
    transition: StatusTransition;
    disabled?: boolean;
}) {
    const reasonsId = useId();
    const { next, canAdvance, unmet, checking, pending, advance } = transition;
    if (!next) return null;

    const showReasons = checking || unmet.length > 0;

    return (
        <>
            <DropdownMenuItem
                disabled={disabled || pending || !canAdvance}
                onClick={() => {
                    void advance();
                }}
                aria-describedby={showReasons ? reasonsId : undefined}
            >
                <ArrowRight className="mr-2 size-4" />
                Advance to {TRANSACTION_STATUS_INFO[next].label}
            </DropdownMenuItem>
            {showReasons && (
                <div
                    id={reasonsId}
                    className="max-w-64 px-2 pb-1.5 text-xs text-muted-foreground"
                >
                    {checking ? (
                        <p className="pl-6">Checking what’s needed…</p>
                    ) : (
                        <ul className="space-y-1">
                            {unmet.map((blocker) => (
                                <li
                                    key={blocker.id}
                                    className="flex items-start gap-2"
                                >
                                    <AlertCircle
                                        className="mt-px size-4 shrink-0 text-warning"
                                        aria-hidden="true"
                                    />
                                    {blocker.action}
                                </li>
                            ))}
                        </ul>
                    )}
                </div>
            )}
        </>
    );
}
