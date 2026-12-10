'use client';

import { Button } from '@signalco/ui-primitives/Button';
import {
    Card,
    CardContent,
    CardHeader,
    CardTitle,
} from '@signalco/ui-primitives/Card';
import { Input } from '@signalco/ui-primitives/Input';
import { Stack } from '@signalco/ui-primitives/Stack';
import { Typography } from '@signalco/ui-primitives/Typography';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
    CalendarClock,
    ChevronDown,
    ChevronRight,
    Download,
    Expand,
    FileText,
    EyeOff,
    Loader2,
    Minimize2,
    MoreHorizontal,
    Plus,
} from 'lucide-react';
import {
    Suspense,
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState,
} from 'react';
import { toast } from 'sonner';
import { type CSVResult, ImportButton } from '@/components/import-button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import type { accounts as accountsSchema } from '@/db/schema';
import { YearClosingWizard } from '@/features/accounting-periods/components/year-closing-wizard';
import { useYearClosingWizard } from '@/features/accounting-periods/hooks/use-year-closing-wizard';
import { useBulkCreateAccounts } from '@/features/accounts/api/use-bulk-create-accounts';
import { useGetAccountBalances } from '@/features/accounts/api/use-get-account-balances';
import { useGetAccounts } from '@/features/accounts/api/use-get-accounts';
import { useNewAccount } from '@/features/accounts/hooks/use-new-accounts';
import { useOpenAccount } from '@/features/accounts/hooks/use-open-account';
import { useGetSettings } from '@/features/settings/api/use-get-settings';
import { ACCOUNT_CLASS_LABELS } from '@/lib/accounting';
import { cn, formatCurrency } from '@/lib/utils';
import { ImportCard } from '../../../components/import/import-card';
import { Actions } from './actions';

enum VARIANTS {
    LIST = 'LIST',
    IMPORT = 'IMPORT',
}

const INITIAL_IMPORT_RESULTS = {
    data: [] as string[][],
    errors: [] as unknown[],
    meta: [] as unknown[],
};

function AccountsDataTable({
    search,
    onSearchChange,
    showClosed,
    onShowClosedChange,
}: {
    search: string;
    onSearchChange: (value: string) => void;
    showClosed: boolean;
    onShowClosedChange: (value: boolean) => void;
}) {
    const [expandedAccounts, setExpandedAccounts] = useState<Set<string>>(
        new Set(),
    );
    const accountsQuery = useGetAccounts({
        search,
        pageSize: 9999,
        showClosed,
    });
    const balancesQuery = useGetAccountBalances();
    const settingsQuery = useGetSettings();
    const doubleEntryMode = settingsQuery.data?.doubleEntryMode ?? false;

    const allAccounts = accountsQuery.data || [];
    const balances = balancesQuery.data || {};
    const newAccount = useNewAccount();
    const { onOpen } = useOpenAccount();

    const isDisabled = accountsQuery.isLoading;

    const existingCodes = useMemo(
        () =>
            new Set(
                allAccounts
                    .map((account) => account.code)
                    .filter((code): code is string => Boolean(code)),
            ),
        [allAccounts],
    );

    // An account's parent is its longest code prefix that is a real account,
    // so codes like "CASH" or gaps like "12" -> "1234" still nest correctly.
    const parentCodes = useMemo(() => {
        const parents = new Set<string>();
        for (const code of existingCodes) {
            for (let i = code.length - 1; i >= 1; i--) {
                const prefix = code.substring(0, i);
                if (existingCodes.has(prefix)) {
                    parents.add(prefix);
                    break;
                }
            }
        }
        return parents;
    }, [existingCodes]);

    // Helper function to check if account has children
    const hasChildren = (account: { code?: string | null }) => {
        const code = account.code;
        return code ? parentCodes.has(code) : false;
    };

    const isSearching = search.trim().length > 0;

    // Indent by the number of ancestor accounts that actually exist
    const getDepth = (code?: string | null) => {
        if (!code) return 0;
        let depth = 0;
        for (let i = 1; i < code.length; i++) {
            if (existingCodes.has(code.substring(0, i))) depth++;
        }
        return depth;
    };

    // Helper function to check if account should be visible
    const isAccountVisible = useCallback(
        (account: { code?: string | null }) => {
            // While searching, show every match regardless of collapsed parents
            if (isSearching) return true;

            const code = account.code;
            if (!code || code.length <= 1) return true; // Root level accounts are always visible

            // Only prefixes that are real accounts act as parents. Otherwise a
            // code like "CASH" would need "C", "CA" and "CAS" expanded first,
            // which can't be done, so the account would never show.
            for (let i = 1; i < code.length; i++) {
                const parentCode = code.substring(0, i);
                if (
                    existingCodes.has(parentCode) &&
                    !expandedAccounts.has(parentCode)
                ) {
                    return false;
                }
            }
            return true;
        },
        [expandedAccounts, existingCodes, isSearching],
    );

    // Filter and sort accounts, then apply visibility rules
    const visibleAccounts = useMemo(() => {
        return allAccounts.filter(isAccountVisible).sort((a, b) => {
            const codeA = a.code || '';
            const codeB = b.code || '';
            return codeA.localeCompare(codeB);
        });
    }, [allAccounts, isAccountVisible]);

    // Toggle expand/collapse for an account
    const toggleExpand = (code: string) => {
        setExpandedAccounts((prev) => {
            const newSet = new Set(prev);
            if (newSet.has(code)) {
                newSet.delete(code);
            } else {
                newSet.add(code);
            }
            return newSet;
        });
    };

    // The scrollable element for your list
    const parentRef = useRef(null);

    // The virtualizer
    const rowVirtualizer = useVirtualizer({
        count: visibleAccounts.length,
        getScrollElement: () => parentRef.current,
        estimateSize: () => 56.5,
    });

    return (
        <Stack spacing={2}>
            {accountsQuery.isLoading && (
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Loader2 className="size-4 animate-spin" />
                    Loading accounts...
                </div>
            )}
            {allAccounts.length === 0 &&
            !accountsQuery.isLoading &&
            !isSearching ? (
                <div className="flex flex-col items-center justify-center py-12 px-4 text-center">
                    <p className="text-lg font-medium text-gray-900 mb-2">
                        No accounts yet
                    </p>
                    <p className="text-sm text-gray-500 mb-6">
                        Get started by creating your first account or importing
                        existing accounts.
                    </p>
                    <div className="flex gap-3">
                        <Button onClick={newAccount.onOpen}>
                            <Plus className="mr-2 size-4" />
                            Create Account
                        </Button>
                        <ImportButton
                            onUpload={(
                                results: typeof INITIAL_IMPORT_RESULTS,
                            ) => {
                                // Handle import inline
                                window.dispatchEvent(
                                    new CustomEvent('accounts-import', {
                                        detail: results,
                                    }),
                                );
                            }}
                        />
                    </div>
                </div>
            ) : (
                <>
                    <div className="flex flex-col sm:flex-row justify-between gap-2">
                        <div className="flex flex-col sm:flex-row gap-2">
                            <Input
                                placeholder={`Filter accounts...`}
                                value={search}
                                onChange={(event) =>
                                    onSearchChange(event.target.value)
                                }
                                className="max-w-sm"
                            />

                            <div className="flex items-center space-x-2 px-3 rounded-md border bg-background">
                                <EyeOff className="size-4 text-muted-foreground shrink-0" />
                                <Label
                                    htmlFor="show-closed"
                                    className="text-sm font-medium leading-none text-nowrap"
                                >
                                    Closed accounts
                                </Label>
                                <Switch
                                    id="show-closed"
                                    checked={showClosed}
                                    onCheckedChange={(checked) =>
                                        onShowClosedChange(checked === true)
                                    }
                                />
                            </div>
                        </div>

                        <div className="flex">
                            <Button
                                variant="plain"
                                className="h-10 w-10 p-0"
                                onClick={() => {
                                    // Expand all accounts that have children
                                    const accountsWithChildren = allAccounts
                                        .filter((account) =>
                                            hasChildren(account),
                                        )
                                        .map((account) => account.code)
                                        .filter((code): code is string =>
                                            Boolean(code),
                                        );
                                    setExpandedAccounts(
                                        new Set(accountsWithChildren),
                                    );
                                }}
                                disabled={isDisabled}
                            >
                                <Expand className="size-4" />
                            </Button>
                            <Button
                                variant="plain"
                                className="h-10 w-10 p-0"
                                onClick={() => setExpandedAccounts(new Set())}
                                disabled={isDisabled}
                            >
                                <Minimize2 className="size-4" />
                            </Button>
                        </div>
                    </div>
                    {isSearching &&
                        allAccounts.length === 0 &&
                        !accountsQuery.isLoading && (
                            <p className="py-8 text-center text-sm text-muted-foreground">
                                No accounts match "{search}".
                            </p>
                        )}
                    <div
                        ref={parentRef}
                        className="overflow-auto flex-1 border rounded-md"
                    >
                        <div
                            className="relative w-full"
                            style={{
                                height: `${rowVirtualizer.getTotalSize()}px`,
                            }}
                        >
                            {rowVirtualizer
                                .getVirtualItems()
                                .map((virtualItem) => {
                                    const account =
                                        visibleAccounts[virtualItem.index];
                                    const { name, code } = account;
                                    const depth = getDepth(account.code);
                                    const accountHasChildren =
                                        hasChildren(account);
                                    const isExpanded = code
                                        ? expandedAccounts.has(code)
                                        : false;

                                    return (
                                        <div
                                            key={virtualItem.key}
                                            className="absolute top-0 left-0 w-full"
                                            style={{
                                                height: `${virtualItem.size}px`,
                                                transform: `translateY(${virtualItem.start}px)`,
                                            }}
                                        >
                                            <div
                                                className="border-b group hover:bg-neutral-100 w-full"
                                                style={{
                                                    paddingLeft: depth * 20,
                                                }}
                                            >
                                                <div className="grid grid-cols-[auto_1fr_auto_auto] items-center px-2 sm:px-4 py-2 gap-1">
                                                    {/* Expand/Collapse Button */}
                                                    <div className="w-10 flex justify-center">
                                                        {accountHasChildren &&
                                                        code ? (
                                                            <Button
                                                                variant="plain"
                                                                size="sm"
                                                                className="h-10 w-10 p-0 hover:bg-neutral-200"
                                                                onClick={() =>
                                                                    toggleExpand(
                                                                        code,
                                                                    )
                                                                }
                                                            >
                                                                {isExpanded ? (
                                                                    <ChevronDown className="h-5 w-5" />
                                                                ) : (
                                                                    <ChevronRight className="h-5 w-5" />
                                                                )}
                                                            </Button>
                                                        ) : (
                                                            <span className="w-10" />
                                                        )}
                                                    </div>

                                                    {/* Account Info - clickable button */}
                                                    <button
                                                        type="button"
                                                        className="text-left cursor-pointer bg-transparent border-none p-0"
                                                        onClick={() =>
                                                            onOpen(account.id)
                                                        }
                                                    >
                                                        <Stack>
                                                            <div className="flex items-center gap-2">
                                                                <Typography
                                                                    title={name}
                                                                    level="body1"
                                                                    className="line-clamp-1"
                                                                    style={{
                                                                        fontWeight:
                                                                            accountHasChildren
                                                                                ? 'bold'
                                                                                : 'normal',
                                                                    }}
                                                                >
                                                                    {name}
                                                                </Typography>
                                                                {!account.isOpen && (
                                                                    <span className="inline-flex items-center px-2 py-1 text-xs font-medium bg-red-800 text-red-100 rounded-full">
                                                                        Closed
                                                                    </span>
                                                                )}
                                                                {account.isReadOnly && (
                                                                    <span className="inline-flex items-center px-2 py-1 text-xs font-medium bg-neutral-100 text-neutral-800 rounded-full">
                                                                        Read-only
                                                                    </span>
                                                                )}
                                                                {account.accountClass && (
                                                                    <span className="inline-flex items-center px-2 py-1 text-xs font-medium bg-blue-100 text-blue-800 rounded-full">
                                                                        {
                                                                            ACCOUNT_CLASS_LABELS[
                                                                                account
                                                                                    .accountClass
                                                                            ]
                                                                        }
                                                                    </span>
                                                                )}
                                                                {doubleEntryMode &&
                                                                    !account.accountClass && (
                                                                        <span
                                                                            className="inline-flex items-center px-2 py-1 text-xs font-medium bg-yellow-100 text-yellow-800 rounded-full"
                                                                            title="Account class is required for double-entry mode"
                                                                        >
                                                                            ⚠️ No
                                                                            Class
                                                                        </span>
                                                                    )}
                                                                {account.accountType ===
                                                                    'credit' && (
                                                                    <span className="inline-flex items-center px-2 py-1 text-xs font-medium bg-red-100 text-red-800 rounded-full">
                                                                        Credit
                                                                    </span>
                                                                )}
                                                                {account.accountType ===
                                                                    'debit' && (
                                                                    <span className="inline-flex items-center px-2 py-1 text-xs font-medium bg-emerald-100 text-emerald-800 rounded-full">
                                                                        Debit
                                                                    </span>
                                                                )}
                                                                {account.hasInvalidConfig && (
                                                                    <span
                                                                        className="inline-flex items-center px-2 py-1 text-xs font-medium bg-yellow-100 text-yellow-800 rounded-full"
                                                                        title="Account is open but one or more parent accounts are closed"
                                                                    >
                                                                        ⚠️
                                                                        Invalid
                                                                        Config
                                                                    </span>
                                                                )}
                                                            </div>
                                                            <Typography
                                                                level="body2"
                                                                mono
                                                            >
                                                                {code}
                                                            </Typography>
                                                        </Stack>
                                                    </button>

                                                    {/* Balance */}
                                                    <div className="text-right min-w-[100px] px-2">
                                                        {account.isOpen &&
                                                            balances[
                                                                account.id
                                                            ] !== undefined && (
                                                                <Typography
                                                                    level="body1"
                                                                    mono
                                                                    className={cn(
                                                                        'font-medium',
                                                                        balances[
                                                                            account
                                                                                .id
                                                                        ] < 0 &&
                                                                            'text-red-600',
                                                                    )}
                                                                >
                                                                    {formatCurrency(
                                                                        balances[
                                                                            account
                                                                                .id
                                                                        ],
                                                                    )}
                                                                </Typography>
                                                            )}
                                                        {account.isOpen &&
                                                            balances[
                                                                account.id
                                                            ] === undefined &&
                                                            balancesQuery.isLoading && (
                                                                <span className="text-muted-foreground text-sm">
                                                                    ...
                                                                </span>
                                                            )}
                                                    </div>

                                                    {/* Actions */}
                                                    <Actions
                                                        id={account.id}
                                                        disabled={isDisabled}
                                                    />
                                                </div>
                                            </div>
                                        </div>
                                    );
                                })}
                        </div>
                    </div>
                    {/* <DataTable
                columns={columns}
                data={accounts}
                onDelete={(row) => {
                    const ids = row.map((r) => r.original.id);

                    deleteAccounts.mutate({ ids });
                }}
                loading={accountsQuery.isLoading}
                disabled={isDisabled}
            /> */}
                </>
            )}
        </Stack>
    );
}

export default function AccountsPage() {
    const [variant, setVariant] = useState<VARIANTS>(VARIANTS.LIST);
    const [importResults, setImportResults] = useState<CSVResult>(
        INITIAL_IMPORT_RESULTS,
    );
    const [bulkDeleteMode, setBulkDeleteMode] = useState(false);
    const [search, setSearch] = useState('');
    const [showClosed, setShowClosed] = useState(false);
    const newAccount = useNewAccount();
    const yearClosingWizard = useYearClosingWizard();
    const createAccounts = useBulkCreateAccounts();
    const accountsQuery = useGetAccounts({
        search,
        pageSize: 9999,
        showClosed,
    });

    const exportAccounts = useCallback((format: 'csv' | 'md') => {
        const accounts = accountsQuery.data;
        if (!accounts || accounts.length === 0) {
            toast.error('No accounts to export');
            return;
        }

        // Sort accounts by code (string sort: 0, 01, 010, 0100, 1, 10, 100, ...)
        const sortedAccounts = [...accounts].sort((a, b) => {
            const codeA = a.code ?? '';
            const codeB = b.code ?? '';
            return codeA.localeCompare(codeB);
        });

        const rows = sortedAccounts.map((account) => {
            // Force code to be treated as text in Excel by using ="value" format to preserve leading zeros
            const code = account.code ?? '';
            const name =
                account.name.includes(',') || account.name.includes('"')
                    ? `"${account.name.replace(/"/g, '""')}"`
                    : account.name;
            const status = account.isOpen ? 'Open' : 'Closed';
            // Convert milliunits to units (divide by 1000)
            const openingBalance = (account.openingBalance / 1000).toFixed(2);
            const accountClass = account.accountClass ?? '';
            return { code, name, status, openingBalance, accountClass };
        });
        const datePart = new Date().toISOString().split('T')[0];
        let blob: Blob;
        let extension: 'csv' | 'md';
        if (format === 'csv') {
            const headers = ['Code', 'Name', 'Status', 'OpeningBalance', 'AccountClass'];
            const csvRows = rows.map((row) => {
                const code = row.code ? `="${row.code}"` : '';
                return [code, row.name, row.status, row.openingBalance, row.accountClass].join(',');
            });
            const csvContent = [headers.join(','), ...csvRows].join('\n');
            blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
            extension = 'csv';
        } else {
            const markdownContent = [
                '| Code | Name | Status | Opening Balance | Account Class |',
                '|---|---|---|---:|---|',
                ...rows.map(
                    (row) =>
                        `| ${row.code || '-'} | ${row.name || '-'} | ${row.status} | ${row.openingBalance} | ${row.accountClass || '-'} |`,
                ),
            ].join('\n');
            blob = new Blob([markdownContent], { type: 'text/markdown;charset=utf-8;' });
            extension = 'md';
        }
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.setAttribute('href', url);
        link.setAttribute('download', `accounts-export-${datePart}.${extension}`);
        link.style.visibility = 'hidden';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);

        toast.success(`Exported ${accounts.length} accounts`);
    }, [accountsQuery.data]);

    const onImport = useCallback((results: CSVResult) => {
        if (!results?.data || results.data.length === 0) {
            toast.error(
                'No data found in the CSV file. Please check the file format.',
            );
            return;
        }

        setImportResults(results);
        setVariant(VARIANTS.IMPORT);
    }, []);

    // Listen for import events from empty state
    useEffect(() => {
        const handleImport = (event: CustomEvent<CSVResult>) => {
            onImport(event.detail);
        };
        window.addEventListener(
            'accounts-import',
            handleImport as EventListener,
        );
        return () =>
            window.removeEventListener(
                'accounts-import',
                handleImport as EventListener,
            );
    }, [onImport]);

    const onCancelImport = () => {
        setImportResults(INITIAL_IMPORT_RESULTS);
        setVariant(VARIANTS.LIST);
    };

    const onSubmitImport = async (values: Record<string, string | null>[]) => {
        // Transform the imported records to match the accounts schema
        const accountsData = values.map((value) => {
            const data: Record<string, unknown> = { ...value };
            // Convert null to undefined for optional fields
            if (!data.accountClass) {
                data.accountClass = undefined;
            }
            if (!data.code) {
                data.code = undefined;
            }
            // Ensure openingBalance is a number (default to 0)
            if (
                data.openingBalance === null ||
                data.openingBalance === undefined
            ) {
                data.openingBalance = 0;
            } else if (typeof data.openingBalance === 'string') {
                const parsed = Number(data.openingBalance);
                data.openingBalance = Number.isNaN(parsed) ? 0 : parsed;
            }
            return data;
        }) as (typeof accountsSchema.$inferInsert)[];
        createAccounts.mutate(accountsData, {
            onSuccess: () => {
                onCancelImport();
            },
        });
    };

    if (variant === VARIANTS.IMPORT) {
        return (
            <ImportCard
                header="Accounts Import"
                requiredOptions={['name', 'code']}
                options={['name', 'code']}
                data={importResults.data}
                onCancel={onCancelImport}
                onSubmit={onSubmitImport}
            />
        );
    }

    return (
        <div className="mx-auto -mt-12 lg:-mt-24 w-full max-w-screen-2xl pb-10 flex flex-col h-[calc(100vh-150px)]">
            <Card className="flex-1 flex flex-col min-h-0">
                <CardHeader className="gap-y-2 md:flex-row md:items-center md:justify-between flex-shrink-0">
                    <CardTitle>Accounts</CardTitle>
                    <div className="flex flex-col items-center gap-x-2 gap-y-2 md:flex-row">
                        <Button
                            size="sm"
                            onClick={newAccount.onOpen}
                            className="w-full lg:w-auto"
                        >
                            <Plus className="mr-2 size-4" /> Add new
                        </Button>
                        <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                                <Button
                                    size="sm"
                                    variant="plain"
                                    className="w-full lg:w-auto"
                                >
                                    <MoreHorizontal className="size-4" />
                                </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                                <ImportButton
                                    onUpload={onImport}
                                    variant="menu"
                                />
                                <DropdownMenuItem
                                    onClick={() => exportAccounts('csv')}
                                    disabled={
                                        accountsQuery.isLoading ||
                                        !accountsQuery.data?.length
                                    }
                                >
                                    <Download className="mr-2 size-4" />
                                    Export CSV
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                    onClick={() => exportAccounts('md')}
                                    disabled={
                                        accountsQuery.isLoading ||
                                        !accountsQuery.data?.length
                                    }
                                >
                                    <FileText className="mr-2 size-4" />
                                    Export Markdown
                                </DropdownMenuItem>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem
                                    onClick={yearClosingWizard.onOpen}
                                >
                                    <CalendarClock className="mr-2 size-4" />
                                    Close Year
                                </DropdownMenuItem>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem
                                    onClick={() =>
                                        setBulkDeleteMode(!bulkDeleteMode)
                                    }
                                >
                                    {bulkDeleteMode
                                        ? 'Cancel bulk delete'
                                        : 'Bulk delete'}
                                </DropdownMenuItem>
                            </DropdownMenuContent>
                        </DropdownMenu>
                    </div>
                </CardHeader>
                <CardContent className="flex-1 flex flex-col min-h-0">
                    <Suspense
                        fallback={
                            <div className="flex h-full w-full items-center justify-center">
                                <Loader2 className="size-6 animate-spin text-slate-300" />
                            </div>
                        }
                    >
                        <AccountsDataTable
                            search={search}
                            onSearchChange={setSearch}
                            showClosed={showClosed}
                            onShowClosedChange={setShowClosed}
                        />
                    </Suspense>
                </CardContent>
            </Card>
            <YearClosingWizard />
        </div>
    );
}
