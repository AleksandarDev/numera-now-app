'use client';

import { Button } from '@signalco/ui-primitives/Button';
import { AlertTriangle } from 'lucide-react';
import { useOpenAccount } from '@/features/accounts/hooks/use-open-account';

type ExcludedAccount = {
    id: string;
    name: string;
    code: string | null;
    reason: 'no-class' | 'no-group';
    transactionCount: number;
};

const REASON_LABELS: Record<ExcludedAccount['reason'], string> = {
    'no-class': 'No account class',
    'no-group': 'Not under a top-level group account',
};

/**
 * Lists accounts with activity that the report totals leave out, so a
 * missing class or group doesn't silently shrink the numbers.
 */
export function ReportExcludedAccounts({
    accounts,
}: {
    accounts: ExcludedAccount[] | undefined;
}) {
    const { onOpen } = useOpenAccount();

    if (!accounts || accounts.length === 0) return null;

    return (
        <div
            role="status"
            className="rounded-md border border-amber-200 bg-amber-50 p-4 text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-100"
        >
            <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                <div className="min-w-0 flex-1 space-y-2">
                    <p className="text-sm font-medium">
                        {accounts.length === 1
                            ? '1 account with activity is not included in this report'
                            : `${accounts.length} accounts with activity are not included in this report`}
                    </p>
                    <p className="text-xs">
                        Reports only total accounts that have a class and sit
                        under a top-level group account. Edit these accounts to
                        include them.
                    </p>
                    <ul className="divide-y divide-amber-200 dark:divide-amber-900">
                        {accounts.map((account) => (
                            <li
                                key={account.id}
                                className="flex items-center justify-between gap-2 py-1.5"
                            >
                                <div className="min-w-0">
                                    <p className="truncate text-sm">
                                        {account.name}
                                        {account.code && (
                                            <span className="ml-2 font-mono text-xs opacity-70">
                                                {account.code}
                                            </span>
                                        )}
                                    </p>
                                    <p className="text-xs opacity-80">
                                        {REASON_LABELS[account.reason]}
                                        {account.transactionCount > 0 &&
                                            ` · ${account.transactionCount} transaction${account.transactionCount === 1 ? '' : 's'}`}
                                    </p>
                                </div>
                                <Button
                                    size="sm"
                                    variant="outlined"
                                    onClick={() => onOpen(account.id)}
                                >
                                    Edit
                                </Button>
                            </li>
                        ))}
                    </ul>
                </div>
            </div>
        </div>
    );
}
