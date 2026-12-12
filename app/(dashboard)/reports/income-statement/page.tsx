'use client';

import { UTCDate } from '@date-fns/utc';
import { format } from 'date-fns';
import { Amount } from '@/components/amount';
import { CardSkeleton } from '@/components/card-skeleton';
import { DateFilter } from '@/components/date-filter';
import { ReportExcludedAccounts } from '@/components/report-excluded-accounts';
import { PageHeader, PageShell } from '@/components/shell/page-shell';
import { Card, CardContent } from '@/components/ui/card';
import { useGetIncomeStatement } from '@/features/reports/api/use-get-income-statement';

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

export default function IncomeStatementPage() {
    const incomeStatement = useGetIncomeStatement();

    if (incomeStatement.isLoading) {
        return (
            <PageShell>
                <PageHeader
                    back={{ href: '/reports', label: 'Reports' }}
                    title="Income statement"
                />
                <CardSkeleton rows={8} />
            </PageShell>
        );
    }

    if (incomeStatement.isError) {
        return (
            <PageShell>
                <PageHeader
                    back={{ href: '/reports', label: 'Reports' }}
                    title="Income statement"
                />
                <Card>
                    <CardContent className="flex items-center justify-center py-12">
                        <p className="text-destructive">
                            Failed to load income statement
                        </p>
                    </CardContent>
                </Card>
            </PageShell>
        );
    }

    const data = incomeStatement.data;

    return (
        <PageShell>
            <PageHeader
                back={{ href: '/reports', label: 'Reports' }}
                title="Income statement"
                description={
                    data &&
                    `${format(new UTCDate(data.startDate), 'MMM dd, yyyy')} – ${format(new UTCDate(data.endDate), 'MMM dd, yyyy')}`
                }
                period={<DateFilter />}
            />
            <Card>
                <CardContent className="space-y-4 pt-2">
                    <ReportExcludedAccounts accounts={data?.excludedAccounts} />
                    {data && (
                        <div className="flex flex-col gap-8">
                            {/* Income Section */}
                            <div>
                                <h4 className="mb-3 text-2xl font-semibold text-balance">
                                    Income
                                </h4>
                                <div className="space-y-2">
                                    {data.incomeAccounts.length === 0 ? (
                                        <p className="text-sm text-muted-foreground pl-4">
                                            No income accounts
                                        </p>
                                    ) : (
                                        buildAccountHierarchy(
                                            data.incomeAccounts,
                                        ).map((node) => renderAccountNode(node))
                                    )}
                                    <div className="flex justify-between items-center pt-2 border-t-2 border-foreground font-semibold">
                                        <p className="text-base font-bold text-primary">
                                            Total Income
                                        </p>
                                        <p className="text-base font-bold text-primary">
                                            <Amount
                                                value={data.totalIncome}
                                                tone="negative"
                                            />
                                        </p>
                                    </div>
                                </div>
                            </div>

                            {/* Expenses Section */}
                            <div>
                                <h4 className="mb-3 text-2xl font-semibold text-balance">
                                    Expenses
                                </h4>
                                <div className="space-y-2">
                                    {data.expenseAccounts.length === 0 ? (
                                        <p className="text-sm text-muted-foreground pl-4">
                                            No expense accounts
                                        </p>
                                    ) : (
                                        buildAccountHierarchy(
                                            data.expenseAccounts,
                                        ).map((node) => renderAccountNode(node))
                                    )}
                                    <div className="flex justify-between items-center pt-2 border-t-2 border-foreground font-semibold">
                                        <p className="text-base font-bold text-primary">
                                            Total Expenses
                                        </p>
                                        <p className="text-base font-bold text-primary">
                                            <Amount
                                                value={data.totalExpenses}
                                                tone="negative"
                                            />
                                        </p>
                                    </div>
                                </div>
                            </div>

                            {/* Net Income Section */}
                            <div className="pt-4 border-t-4 border-foreground">
                                <div className="flex justify-between items-center">
                                    <h3 className="text-lg font-bold text-balance">
                                        Net Income
                                    </h3>
                                    <h3 className="text-lg font-bold text-balance">
                                        <Amount value={data.netIncome} />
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
