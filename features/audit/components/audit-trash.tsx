'use client';

import { format } from 'date-fns';
import { RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useGetDeletedCustomers } from '@/features/audit/api/use-get-deleted-customers';
import { useGetDeletedDocuments } from '@/features/audit/api/use-get-deleted-documents';
import { useGetDeletedTransactions } from '@/features/audit/api/use-get-deleted-transactions';
import { useRestoreCustomer } from '@/features/audit/api/use-restore-customer';
import { useRestoreDocument } from '@/features/audit/api/use-restore-document';
import { useRestoreTransaction } from '@/features/audit/api/use-restore-transaction';
import { formatCurrency } from '@/lib/utils';

const formatDeletedAt = (value?: string | Date | null) =>
    value ? `Deleted ${format(new Date(value), 'MMM d, yyyy HH:mm')}` : null;

type TrashItem = {
    id: string;
    title: string;
    details: (string | null | undefined)[];
};

const TrashSection = ({
    title,
    items,
    isLoading,
    isError,
    isRestoring,
    onRestore,
}: {
    title: string;
    items?: TrashItem[];
    isLoading: boolean;
    isError: boolean;
    isRestoring: boolean;
    onRestore: (id: string) => void;
}) => {
    const noun = title.toLowerCase();

    return (
        <section className="space-y-3">
            <div className="flex items-center justify-between gap-3">
                <h2 className="text-base font-semibold">{title}</h2>
                <span className="text-sm text-muted-foreground">
                    {items?.length ?? 0}
                </span>
            </div>
            {isLoading ? (
                <div className="h-24 animate-pulse rounded-md border bg-muted/30" />
            ) : isError ? (
                <div className="rounded-md border border-destructive/30 p-4 text-sm text-destructive">
                    Failed to load deleted {noun}.
                </div>
            ) : items?.length ? (
                <ul className="divide-y rounded-md border">
                    {items.map((item) => (
                        <li
                            key={item.id}
                            className="flex items-center justify-between gap-3 p-3"
                        >
                            <div className="min-w-0">
                                <div className="truncate text-sm font-medium">
                                    {item.title}
                                </div>
                                <div className="text-xs text-muted-foreground">
                                    {item.details.filter(Boolean).join(' · ')}
                                </div>
                            </div>
                            <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                disabled={isRestoring}
                                onClick={() => onRestore(item.id)}
                            >
                                <RotateCcw className="mr-2 size-4" />
                                Restore
                            </Button>
                        </li>
                    ))}
                </ul>
            ) : (
                <div className="rounded-md border p-4 text-sm text-muted-foreground">
                    No deleted {noun}.
                </div>
            )}
        </section>
    );
};

/** Deleted transactions, documents and customers, each with Restore. */
export const AuditTrash = () => {
    const deletedTransactions = useGetDeletedTransactions();
    const deletedDocuments = useGetDeletedDocuments();
    const deletedCustomers = useGetDeletedCustomers();
    const restoreTransaction = useRestoreTransaction();
    const restoreDocument = useRestoreDocument();
    const restoreCustomer = useRestoreCustomer();

    return (
        <div className="space-y-6">
            <TrashSection
                title="Transactions"
                items={deletedTransactions.data?.map((transaction) => ({
                    id: transaction.id,
                    title:
                        transaction.payeeCustomerName ||
                        transaction.payee ||
                        'Untitled transaction',
                    details: [
                        formatCurrency(transaction.amount),
                        formatDeletedAt(transaction.deletedAt),
                    ],
                }))}
                isLoading={deletedTransactions.isLoading}
                isError={deletedTransactions.isError}
                isRestoring={restoreTransaction.isPending}
                onRestore={(id) => restoreTransaction.mutate(id)}
            />
            <TrashSection
                title="Documents"
                items={deletedDocuments.data?.map((document) => ({
                    id: document.id,
                    title: document.fileName,
                    details: [
                        document.documentTypeName || 'Unknown type',
                        formatDeletedAt(document.deletedAt),
                    ],
                }))}
                isLoading={deletedDocuments.isLoading}
                isError={deletedDocuments.isError}
                isRestoring={restoreDocument.isPending}
                onRestore={(id) => restoreDocument.mutate(id)}
            />
            <TrashSection
                title="Customers"
                items={deletedCustomers.data?.map((customer) => ({
                    id: customer.id,
                    title: customer.friendlyName || customer.name,
                    details: [
                        customer.friendlyName ? customer.name : null,
                        customer.vatNumber,
                        formatDeletedAt(customer.deletedAt),
                    ],
                }))}
                isLoading={deletedCustomers.isLoading}
                isError={deletedCustomers.isError}
                isRestoring={restoreCustomer.isPending}
                onRestore={(id) => restoreCustomer.mutate(id)}
            />
        </div>
    );
};
