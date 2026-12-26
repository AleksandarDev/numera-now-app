'use client';

import type { ColumnDef } from '@tanstack/react-table';
import { format } from 'date-fns';
import type { InferResponseType } from 'hono';
import { FileText, Link2 } from 'lucide-react';
import {
    documentDay,
    formatDocumentAmount,
} from '@/features/documents/lib/format';
import type { client } from '@/lib/hono';
import { toDisplayDate } from '@/lib/transaction-date';
import { DocumentActions } from './actions';

export type ResponseType = InferResponseType<
    typeof client.api.documents.$get,
    200
>['data'][0];

export function formatFileSize(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const MAX_PAYEE_LENGTH = 15;

interface GetColumnsProps {
    onDownload: (documentId: string) => void;
    onDelete: (documentId: string) => void;
    onHistory: (documentId: string) => void;
    isDeleting?: boolean;
}

export const getColumns = ({
    onDownload,
    onDelete,
    onHistory,
    isDeleting,
}: GetColumnsProps): ColumnDef<ResponseType>[] => [
    {
        accessorKey: 'fileName',
        header: 'File Name',
        cell: ({ row }) => {
            return (
                <div className="flex items-center gap-2">
                    <FileText className="h-4 w-4 text-muted-foreground" />
                    <span className="truncate max-w-[200px]">
                        {row.getValue('fileName')}
                    </span>
                </div>
            );
        },
    },
    {
        accessorKey: 'documentTypeName',
        header: 'Type',
        cell: ({ row }) => {
            return row.getValue('documentTypeName') || 'Unknown';
        },
    },
    {
        accessorKey: 'issuerName',
        header: 'Issuer',
        cell: ({ row }) =>
            row.original.issuerName ? (
                <span className="block max-w-[180px] truncate">
                    {row.original.issuerName}
                </span>
            ) : (
                <span className="text-muted-foreground">—</span>
            ),
    },
    {
        id: 'amount',
        header: 'Total',
        meta: { align: 'right', cellClassName: 'whitespace-nowrap' },
        cell: ({ row }) =>
            formatDocumentAmount(
                row.original.amount,
                row.original.currency,
            ) ?? <span className="text-muted-foreground">—</span>,
    },
    {
        accessorKey: 'fileSize',
        header: 'Size',
        meta: { cellClassName: 'whitespace-nowrap' },
        cell: ({ row }) => {
            return formatFileSize(row.getValue('fileSize'));
        },
    },
    {
        // The date on the document when known, else when it was uploaded.
        id: 'date',
        header: 'Date',
        meta: { cellClassName: 'whitespace-nowrap' },
        cell: ({ row }) => {
            const { documentDate, uploadedAt } = row.original;
            return documentDate ? (
                format(documentDay(documentDate), 'MMM d, yyyy')
            ) : (
                <span title="Upload date">
                    {format(new Date(uploadedAt), 'MMM d, yyyy')}
                    <span className="sr-only"> (uploaded)</span>
                </span>
            );
        },
    },
    {
        id: 'transaction',
        header: 'Transaction',
        cell: ({ row }) => {
            const doc = row.original;
            if ((doc.transactionCount ?? 0) > 1) {
                return (
                    <div className="flex items-center text-sm">
                        <Link2 className="mr-1 h-3 w-3" />
                        {doc.transactionCount} transactions
                    </div>
                );
            }

            return (
                <div className="flex items-center">
                    {doc.transactionId ? (
                        <div className="flex items-center text-sm">
                            <Link2 className="mr-1 h-3 w-3" />
                            {doc.transactionDate
                                ? format(
                                      toDisplayDate(doc.transactionDate),
                                      'MMM d',
                                  )
                                : 'View'}
                            {doc.transactionPayee &&
                                ` - ${doc.transactionPayee.length > MAX_PAYEE_LENGTH ? `${doc.transactionPayee.slice(0, MAX_PAYEE_LENGTH)}...` : doc.transactionPayee}`}
                        </div>
                    ) : (
                        <span className="text-muted-foreground text-sm">
                            Not attached
                        </span>
                    )}
                </div>
            );
        },
    },
    {
        id: 'actions',
        header: () => <span className="sr-only">Actions</span>,
        enableHiding: false,
        meta: { align: 'right' },
        cell: ({ row }) => {
            return (
                <DocumentActions
                    documentId={row.original.id}
                    onDownload={onDownload}
                    onDelete={onDelete}
                    onHistory={onHistory}
                    isDeleting={isDeleting}
                />
            );
        },
    },
];
