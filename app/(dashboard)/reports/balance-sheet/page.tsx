'use client';

import { UTCDate } from '@date-fns/utc';
import { format, isValid, parse } from 'date-fns';
import { AlertTriangle } from 'lucide-react';
import { parseAsString, useQueryState } from 'nuqs';
import { Amount } from '@/components/amount';
import { CardSkeleton } from '@/components/card-skeleton';
import { DatePicker } from '@/components/date-picker';
import { ReportExcludedAccounts } from '@/components/report-excluded-accounts';
import { PageHeader, PageShell } from '@/components/shell/page-shell';
import { Card, CardContent } from '@/components/ui/card';
import { useGetBalanceSheet } from '@/features/reports/api/use-get-balance-sheet';

type Account = {
    id: string;
    name: string;
    code: string | null;
    balance: number;
    isReadOnly?: boolean;
};

type AccountNode = Account & {
    level: number;
    children: AccountNode[];
};

function buildAccountHierarchy(accounts: Account[]): AccountNode[] {
    const accountMap = new Map<string, AccountNode>();
    const rootNodes: AccountNode[] = [];

    // Create nodes for all accounts
    accounts.forEach((account) => {
        if (account.code) {
            accountMap.set(account.code, {
                ...account,
                level: account.code.length - 1,
                children: [],
            });
        }
    });

    // Build parent-child relationships
    accounts.forEach((account) => {
        if (!account.code) return;

        const node = accountMap.get(account.code);
        if (!node) return;

        if (account.code.length === 1) {
            // Top-level account
            rootNodes.push(node);
        } else {
            // Find parent (code with one less digit)
            const parentCode = account.code.slice(0, -1);
            const parent = accountMap.get(parentCode);
            if (parent) {
                parent.children.push(node);
            } else {
                // If parent not found, treat as root
                rootNodes.push(node);
            }
        }
    });

    return rootNodes;
}

function renderAccountNode(node: AccountNode): React.ReactElement {
    const indent = node.level * 16; // 16px per level

    return (
        <div key={node.id}>
            <div
                className="flex justify-between items-center py-1"
                style={{ paddingLeft: `${indent + 16}px` }}
            >
                <div className="flex items-center gap-2">
                    <p className="text-base font-medium text-primary">
                        {node.name}
                    </p>
                    {node.code && (
                        <p className="font-mono text-sm text-muted-foreground">
                            {node.code}
                        </p>
                    )}
                </div>
                <p className="text-base font-medium text-primary">
                    <Amount value={node.balance} tone="negative" />
                </p>
            </div>
            {node.children.map((child) => renderAccountNode(child))}
        </div>
    );
}

// The balance sheet is a point-in-time report, so it takes a single
// "as of" date (?asOf=yyyy-MM-dd) rather than a from/to range.
function AsOfDatePicker() {
    const [asOf, setAsOf] = useQueryState('asOf', parseAsString);
    const parsed = asOf ? parse(asOf, 'yyyy-MM-dd', new Date()) : undefined;
    const value = parsed && isValid(parsed) ? parsed : new Date();

    return (
        <div className="w-full sm:w-64">
            <DatePicker
                value={value}
                onChange={(date) =>
                    setAsOf(date ? format(date, 'yyyy-MM-dd') : null)
                }
            />
        </div>
    );
}

export default function BalanceSheetPage() {
    const balanceSheet = useGetBalanceSheet();

    if (balanceSheet.isLoading) {
        return (
            <PageShell>
                <PageHeader
                    back={{ href: '/reports', label: 'Reports' }}
                    title="Balance sheet"
                />
                <CardSkeleton rows={8} />
            </PageShell>
        );
    }

    if (balanceSheet.isError) {
        return (
            <PageShell>
                <PageHeader
                    back={{ href: '/reports', label: 'Reports' }}
                    title="Balance sheet"
                />
                <Card>
                    <CardContent className="flex items-center justify-center py-12">
                        <p className="text-destructive">
                            Failed to load balance sheet
                        </p>
                    </CardContent>
                </Card>
            </PageShell>
        );
    }

    const data = balanceSheet.data;

    return (
        <PageShell>
            <PageHeader
                back={{ href: '/reports', label: 'Reports' }}
                title="Balance sheet"
                description={
                    data &&
                    `As of ${format(new UTCDate(data.asOfDate), 'MMM dd, yyyy')}`
                }
                period={<AsOfDatePicker />}
            />
            <Card>
                <CardContent className="space-y-4 pt-2">
                    <ReportExcludedAccounts accounts={data?.excludedAccounts} />
                    {data && (
                        <div className="flex flex-col gap-8">
                            {/* Warning if unbalanced */}
                            {!data.isBalanced && (
                                <div className="flex items-start gap-2 rounded-md border border-warning/30 bg-warning-soft p-4">
                                    <AlertTriangle className="mt-0.5 size-5 shrink-0 text-warning" />
                                    <div>
                                        <p className="text-base font-semibold text-foreground">
                                            Balance Sheet is Unbalanced
                                        </p>
                                        <p className="text-sm text-foreground/80">
                                            Assets do not equal Liabilities +
                                            Equity. Difference:{' '}
                                            <Amount
                                                value={data.difference}
                                                tone="none"
                                            />
                                        </p>
                                    </div>
                                </div>
                            )}

                            {/* Assets Section */}
                            <div>
                                <h4 className="mb-3 text-2xl font-semibold text-balance">
                                    Assets
                                </h4>
                                <div className="space-y-2">
                                    {data.assetAccounts.length === 0 ? (
                                        <p className="text-sm text-muted-foreground pl-4">
                                            No asset accounts
                                        </p>
                                    ) : (
                                        buildAccountHierarchy(
                                            data.assetAccounts,
                                        ).map((node) => renderAccountNode(node))
                                    )}
                                    <div className="flex justify-between items-center pt-2 border-t-2 border-foreground font-semibold">
                                        <p className="text-base font-bold text-primary">
                                            Total Assets
                                        </p>
                                        <p className="text-base font-bold text-primary">
                                            <Amount
                                                value={data.totalAssets}
                                                tone="negative"
                                            />
                                        </p>
                                    </div>
                                </div>
                            </div>

                            {/* Liabilities Section */}
                            <div>
                                <h4 className="mb-3 text-2xl font-semibold text-balance">
                                    Liabilities
                                </h4>
                                <div className="space-y-2">
                                    {data.liabilityAccounts.length === 0 ? (
                                        <p className="text-sm text-muted-foreground pl-4">
                                            No liability accounts
                                        </p>
                                    ) : (
                                        buildAccountHierarchy(
                                            data.liabilityAccounts,
                                        ).map((node) => renderAccountNode(node))
                                    )}
                                    <div className="flex justify-between items-center pt-2 border-t-2 border-foreground font-semibold">
                                        <p className="text-base font-bold text-primary">
                                            Total Liabilities
                                        </p>
                                        <p className="text-base font-bold text-primary">
                                            <Amount
                                                value={data.totalLiabilities}
                                                tone="negative"
                                            />
                                        </p>
                                    </div>
                                </div>
                            </div>

                            {/* Equity Section */}
                            <div>
                                <h4 className="mb-3 text-2xl font-semibold text-balance">
                                    Equity
                                </h4>
                                <div className="space-y-2">
                                    {data.equityAccounts.length === 0 ? (
                                        <p className="text-sm text-muted-foreground pl-4">
                                            No equity accounts
                                        </p>
                                    ) : (
                                        buildAccountHierarchy(
                                            data.equityAccounts,
                                        ).map((node) => renderAccountNode(node))
                                    )}
                                    <div className="flex justify-between items-center pt-2 border-t-2 border-foreground font-semibold">
                                        <p className="text-base font-bold text-primary">
                                            Total Equity
                                        </p>
                                        <p className="text-base font-bold text-primary">
                                            <Amount
                                                value={data.totalEquity}
                                                tone="negative"
                                            />
                                        </p>
                                    </div>
                                </div>
                            </div>

                            {/* Total Liabilities and Equity Section */}
                            <div className="pt-4 border-t-4 border-foreground">
                                <div className="flex justify-between items-center">
                                    <h3 className="text-lg font-bold text-balance">
                                        Total Liabilities and Equity
                                    </h3>
                                    <h3 className="text-lg font-bold text-balance">
                                        <Amount
                                            value={data.liabilitiesAndEquity}
                                            tone="negative"
                                        />
                                    </h3>
                                </div>
                            </div>
                        </div>
                    )}
                </CardContent>
            </Card>
        </PageShell>
    );
}
