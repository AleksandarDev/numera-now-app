'use client';

import type { ColumnFiltersState } from '@tanstack/react-table';
import { Download, FileText, Loader2, MoreHorizontal, Plus, Upload } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { parseAsString, useQueryState } from 'nuqs';
import { Suspense, useState } from 'react';
import { toast } from 'sonner';
import { AccountFilter } from '@/components/account-filter';
import { CustomerFilter } from '@/components/customer-filter';
import { DataTableSearch } from '@/components/data-table-search';
import { DateFilter } from '@/components/date-filter';
import { type FilterChip, FilterChips } from '@/components/filter-chips';
import { PageHeader, PageShell } from '@/components/shell/page-shell';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useGetAccount } from '@/features/accounts/api/use-get-account';
import { useGetCustomers } from '@/features/customers/api/use-get-customers';
import { useGetTransactions } from '@/features/transactions/api/use-get-transactions';
import {
    NeedsAttentionToggle,
    TransactionStatusFilter,
} from '@/features/transactions/components/transaction-list-filters';
import { downloadTransactionsExport } from '@/features/transactions/export-transactions';
import { useNewTransaction } from '@/features/transactions/hooks/use-new-transaction';
import { useTransactionListFilters } from '@/features/transactions/hooks/use-transaction-list-filters';
import type { ResponseType } from './columns';
import { TransactionsDataTable } from './TransactionsDataTable';

export default function TransactionsPage() {
    const [columnFilters, setColumnFilters] = useState<ColumnFiltersState>([]);
    const [customerId, setCustomerId] = useQueryState(
        'customerId',
        parseAsString,
    );
    const [accountId, setAccountId] = useQueryState('accountId', parseAsString);
    const listFilters = useTransactionListFilters();
    const transactionsQuery = useGetTransactions();
    // Both are already loaded by the filter pickers.
    const customersQuery = useGetCustomers();
    const accountQuery = useGetAccount(accountId ?? undefined);

    const newTransaction = useNewTransaction();
    const router = useRouter();

    const exportTransactions = (format: 'csv' | 'md') => {
        const transactions = listFilters.filterRows(
            (transactionsQuery.data || []) as ResponseType[],
        );
        const payeeFilter = columnFilters.find(
            (filter) => filter.id === 'payeeCustomerName',
        )?.value;
        const normalizedPayeeFilter =
            typeof payeeFilter === 'string' ? payeeFilter.toLowerCase() : '';
        const filteredTransactions = normalizedPayeeFilter
            ? transactions.filter((transaction) =>
                  (transaction.payeeCustomerName || transaction.payee || '')
                      .toLowerCase()
                      .includes(normalizedPayeeFilter),
              )
            : transactions;

        if (filteredTransactions.length === 0) {
            toast.error('No transactions to export with the current filters');
            return;
        }

        downloadTransactionsExport(filteredTransactions, format);
        toast.success(`Exported ${filteredTransactions.length} transactions`);
    };

    const searchFilter = columnFilters.find(
        (filter) => filter.id === 'payeeCustomerName',
    )?.value;
    const customerName = customersQuery.data?.find(
        (customer) => customer.id === customerId,
    )?.name;
    const filterChips: FilterChip[] = [
        typeof searchFilter === 'string' && searchFilter
            ? {
                  id: 'search',
                  label: `Search: ${searchFilter}`,
                  onRemove: () =>
                      setColumnFilters((prev) =>
                          prev.filter(
                              (filter) => filter.id !== 'payeeCustomerName',
                          ),
                      ),
              }
            : null,
        customerId
            ? {
                  id: 'customer',
                  label: `Customer: ${customerName ?? '…'}`,
                  onRemove: () => void setCustomerId(null),
              }
            : null,
        accountId
            ? {
                  id: 'account',
                  label: `Account: ${accountQuery.data?.name ?? '…'}`,
                  onRemove: () => void setAccountId(null),
              }
            : null,
        listFilters.statusLabel
            ? {
                  id: 'status',
                  label: `Status: ${listFilters.statusLabel}`,
                  onRemove: () => void listFilters.setStatus(null),
              }
            : null,
        listFilters.attentionLabel
            ? {
                  id: 'attention',
                  label: listFilters.attentionLabel,
                  onRemove: () => void listFilters.setAttention(null),
              }
            : null,
    ].filter((chip) => chip !== null);

    const clearFilters = () => {
        setColumnFilters([]);
        void setCustomerId(null);
        void setAccountId(null);
        void listFilters.setStatus(null);
        void listFilters.setAttention(null);
    };

    return (
        <PageShell>
            <PageHeader
                title="Transactions"
                actions={
                    <div className="flex flex-row items-center gap-2">
                        <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => newTransaction.onOpen()}
                        >
                            <Plus className="mr-2 size-4" />
                            Add new
                        </Button>
                        <DropdownMenu>
                            <DropdownMenuTrigger
                                render={
                                    <Button
                                        size="sm"
                                        variant="ghost"
                                        aria-label="More actions"
                                    />
                                }
                            >
                                <MoreHorizontal className="size-4" />
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                                <DropdownMenuItem
                                    onClick={() =>
                                        router.push('/transactions/import')
                                    }
                                >
                                    <Upload className="mr-2 h-4 w-4" />
                                    Import…
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                    onClick={() => exportTransactions('csv')}
                                    disabled={transactionsQuery.isLoading}
                                >
                                    <Download className="mr-2 h-4 w-4" />
                                    Export CSV
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                    onClick={() => exportTransactions('md')}
                                    disabled={transactionsQuery.isLoading}
                                >
                                    <FileText className="mr-2 h-4 w-4" />
                                    Export Markdown
                                </DropdownMenuItem>
                            </DropdownMenuContent>
                        </DropdownMenu>
                    </div>
                }
            />
            <Card>
                <CardContent className="pt-2">
                    <Suspense
                        fallback={
                            <div className="flex h-[500px] w-full items-center justify-center">
                                <Loader2 className="size-6 animate-spin text-muted-foreground" />
                            </div>
                        }
                    >
                        <TransactionsDataTable
                            columnFilters={columnFilters}
                            onColumnFiltersChange={setColumnFilters}
                            toolbar={
                                <div className="flex flex-col items-stretch gap-2 md:flex-row md:flex-wrap md:items-start">
                                    <DataTableSearch
                                        filterKey="payeeCustomerName"
                                        placeholder="Filter transactions..."
                                        columnFilters={columnFilters}
                                        onColumnFiltersChange={setColumnFilters}
                                        className="w-full md:w-[220px]"
                                    />
                                    <CustomerFilter />
                                    <AccountFilter />
                                    <TransactionStatusFilter />
                                    <NeedsAttentionToggle />
                                    <DateFilter />
                                </div>
                            }
                            chips={
                                <FilterChips
                                    chips={filterChips}
                                    onClearAll={clearFilters}
                                />
                            }
                        />
                    </Suspense>
                </CardContent>
            </Card>
        </PageShell>
    );
}
