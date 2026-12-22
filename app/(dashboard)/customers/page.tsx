'use client';

import type { ColumnFiltersState } from '@tanstack/react-table';
import { Building2, Plus, Trash2, TriangleAlert, Users } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { DataTable } from '@/components/data-table';
import { DataTableSearch } from '@/components/data-table-search';
import { EmptyState } from '@/components/empty-state';
import { PageHeader, PageShell } from '@/components/shell/page-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { useBulkDeleteCustomers } from '@/features/customers/api/use-bulk-delete-customers';
import { useGetCustomers } from '@/features/customers/api/use-get-customers';
import { CustomerAvatar } from '@/features/customers/components/customer-avatar';
import {
    CreateFromPayeesButton,
    PayeesBanner,
} from '@/features/customers/components/customers-from-payees';
import { useCustomerHref } from '@/features/customers/hooks/use-customer-href';
import { useNewCustomer } from '@/features/customers/hooks/use-new-customer';
import { ActionsCell, columns, type ResponseType } from './columns';

function CustomerCard({ customer }: { customer: ResponseType }) {
    const detail = customer.contactEmail || customer.vatNumber;
    return (
        <div className="flex items-center gap-3">
            <CustomerAvatar customer={customer} />
            <div className="min-w-0 flex-1 space-y-0.5">
                <p className="truncate font-medium">
                    {customer.friendlyName || customer.name}
                </p>
                {(detail || !customer.isComplete || customer.isOwnFirm) && (
                    <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                        {!customer.isComplete && (
                            <Badge variant="destructive" className="text-xs">
                                <TriangleAlert className="mr-1 size-3" />
                                Incomplete
                            </Badge>
                        )}
                        {customer.isOwnFirm && (
                            <Badge variant="secondary" className="text-xs">
                                <Building2 className="mr-1 size-3" />
                                Own Firm
                            </Badge>
                        )}
                        {detail && <span className="truncate">{detail}</span>}
                    </div>
                )}
            </div>
            <span className="shrink-0 text-sm tabular-nums text-muted-foreground">
                {customer.transactionCount}
            </span>
            <ActionsCell row={{ original: customer }} />
        </div>
    );
}

const CustomersPage = () => {
    const [columnFilters, setColumnFilters] = useState<ColumnFiltersState>([]);
    const newCustomer = useNewCustomer();
    const router = useRouter();
    const customerHref = useCustomerHref();
    const customersQuery = useGetCustomers();
    const bulkDeleteMutation = useBulkDeleteCustomers();
    const hasNoCustomers = customersQuery.data?.length === 0;

    return (
        <PageShell>
            <PageHeader
                title="Customers"
                actions={
                    <Button
                        variant="secondary"
                        onClick={newCustomer.onOpen}
                        size="sm"
                    >
                        <Plus className="size-4 mr-2" />
                        Add new
                    </Button>
                }
            />
            {customersQuery.data && !hasNoCustomers && <PayeesBanner />}
            <Card>
                <CardContent className="pt-2">
                    <DataTable
                        paginationKey="customers"
                        columns={columns}
                        data={customersQuery.data ?? []}
                        getRowId={(customer) => customer.id}
                        isLoading={customersQuery.isLoading}
                        busy={bulkDeleteMutation.isPending}
                        // Opens the customer's page; Edit is in the row's menu.
                        onRowClick={(row) =>
                            router.push(customerHref(row.original.id))
                        }
                        renderCard={(row) => (
                            <CustomerCard customer={row.original} />
                        )}
                        emptyState={
                            hasNoCustomers ? (
                                <EmptyState
                                    icon={Users}
                                    title="No customers yet"
                                    description="Customers are the companies and people you pay or get paid by. Link transactions to them to see totals for each one."
                                    action={
                                        <div className="flex flex-wrap justify-center gap-3">
                                            <CreateFromPayeesButton />
                                            <Button
                                                variant="secondary"
                                                onClick={newCustomer.onOpen}
                                            >
                                                <Plus className="mr-2 size-4" />
                                                Add new
                                            </Button>
                                        </div>
                                    }
                                />
                            ) : undefined
                        }
                        columnFilters={columnFilters}
                        onColumnFiltersChange={setColumnFilters}
                        toolbar={
                            <DataTableSearch
                                filterKey="name"
                                placeholder="Search customers..."
                                columnFilters={columnFilters}
                                onColumnFiltersChange={setColumnFilters}
                            />
                        }
                        bulkActions={(selected, clearSelection) => (
                            <Button
                                variant="ghost"
                                size="sm"
                                className="text-destructive hover:text-destructive"
                                // Deletes at once; the toast offers Undo.
                                onClick={() => {
                                    bulkDeleteMutation.mutate(
                                        {
                                            ids: selected.map(
                                                (customer) => customer.id,
                                            ),
                                        },
                                        { onSuccess: clearSelection },
                                    );
                                }}
                            >
                                <Trash2 aria-hidden="true" className="size-4" />
                                Delete
                            </Button>
                        )}
                    />
                </CardContent>
            </Card>
        </PageShell>
    );
};

export default CustomersPage;
