'use client';

import type { ColumnFiltersState, Row } from '@tanstack/react-table';
import { Loader2, MoreHorizontal, Plus } from 'lucide-react';
import { useState } from 'react';
import { DataTable } from '@/components/data-table';
import { DataTableSearch } from '@/components/data-table-search';
import { PageHeader, PageShell } from '@/components/shell/page-shell';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useBulkDeleteCustomers } from '@/features/customers/api/use-bulk-delete-customers';
import { useGetCustomers } from '@/features/customers/api/use-get-customers';
import { useNewCustomer } from '@/features/customers/hooks/use-new-customer';
import { useOpenCustomer } from '@/features/customers/hooks/use-open-customer';
import { useConfirm } from '@/hooks/use-confirm';
import { columns, type ResponseType, selectColumn } from './columns';

const CustomersPage = () => {
    const [bulkDeleteMode, setBulkDeleteMode] = useState(false);
    const [columnFilters, setColumnFilters] = useState<ColumnFiltersState>([]);
    const [ConfirmDialog, confirm] = useConfirm(
        'Delete customers?',
        'This action cannot be undone.',
    );
    const newCustomer = useNewCustomer();
    const { onOpen } = useOpenCustomer();
    const customersQuery = useGetCustomers();
    const bulkDeleteMutation = useBulkDeleteCustomers();
    const customers = customersQuery.data || [];

    const isDisabled = customersQuery.isLoading || bulkDeleteMutation.isPending;

    const handleBulkDelete = async (rows: Row<ResponseType>[]) => {
        const ok = await confirm();
        if (!ok) return;

        const ids = rows.map((row) => row.original.id);
        bulkDeleteMutation.mutate({ ids });
    };

    const handleRowClick = (row: Row<ResponseType>) => {
        onOpen(row.original.id);
    };

    // Add select column when in bulk delete mode
    const tableColumns = bulkDeleteMode ? [selectColumn, ...columns] : columns;

    if (customersQuery.isLoading) {
        return (
            <PageShell>
                <PageHeader title="Customers" />
                <Card>
                    <CardContent className="pt-2">
                        <div className="h-[500px] w-full flex items-center justify-center">
                            <Loader2 className="size-6 animate-spin text-muted-foreground" />
                        </div>
                    </CardContent>
                </Card>
            </PageShell>
        );
    }

    return (
        <PageShell>
            <ConfirmDialog />
            <PageHeader
                title="Customers"
                actions={
                    <div className="flex flex-row items-center gap-2">
                        <Button
                            variant="secondary"
                            onClick={newCustomer.onOpen}
                            size="sm"
                        >
                            <Plus className="size-4 mr-2" />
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
                }
            />
            <Card>
                <CardContent className="pt-2">
                    <div className="mb-4 flex items-center">
                        <DataTableSearch
                            filterKey="name"
                            columnFilters={columnFilters}
                            onColumnFiltersChange={setColumnFilters}
                        />
                    </div>
                    <DataTable
                        paginationKey="customers"
                        columns={tableColumns}
                        data={customers}
                        onDelete={bulkDeleteMode ? handleBulkDelete : undefined}
                        onRowClick={bulkDeleteMode ? undefined : handleRowClick}
                        disabled={isDisabled}
                        columnFilters={columnFilters}
                        onColumnFiltersChange={setColumnFilters}
                    />
                </CardContent>
            </Card>
        </PageShell>
    );
};

export default CustomersPage;
