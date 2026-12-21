'use client';

import { format } from 'date-fns';
import { FileText } from 'lucide-react';
import { useCallback, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { DocumentActions } from '@/app/(dashboard)/documents/actions';
import {
    formatFileSize,
    getColumns,
    type ResponseType,
} from '@/app/(dashboard)/documents/columns';
import { DataTable } from '@/components/data-table';
import { EmptyState } from '@/components/empty-state';
import {
    Sheet,
    SheetBody,
    SheetContent,
    SheetDescription,
    SheetHeader,
    SheetTitle,
} from '@/components/ui/sheet';
import { AuditHistoryPanel } from '@/features/audit/components/audit-history-panel';
import { useGetAllDocuments } from '@/features/documents/api/use-get-all-documents';
import { useDeleteDocument } from '@/features/transactions/api/use-documents';
import { useOpenTransaction } from '@/features/transactions/hooks/use-open-transaction';
import { client } from '@/lib/hono';

/**
 * Every document attached to the customer's transactions, all time: upload
 * dates don't follow the period.
 */
export function CustomerDocuments({ customerId }: { customerId: string }) {
    const [historyDocumentId, setHistoryDocumentId] = useState<string | null>(
        null,
    );
    const documentsQuery = useGetAllDocuments({ payeeCustomerId: customerId });
    const deleteDocument = useDeleteDocument();
    const { onOpen: openTransaction } = useOpenTransaction();
    const isDeleting = deleteDocument.isPending;

    const handleDownload = useCallback(async (documentId: string) => {
        try {
            const response = await client.api.documents[':id'][
                'download-url'
            ].$get({ param: { id: documentId } });
            if (!response.ok) throw new Error('Failed to get download URL');
            const { data } = await response.json();
            window.open(data.downloadUrl, '_blank');
        } catch {
            toast.error('Failed to download document');
        }
    }, []);

    // Deletes at once; the toast offers Undo.
    const { mutate: deleteDocumentById } = deleteDocument;
    const handleDelete = useCallback(
        (documentId: string) => deleteDocumentById(documentId),
        [deleteDocumentById],
    );

    const columns = useMemo(
        () =>
            getColumns({
                onDownload: handleDownload,
                onDelete: handleDelete,
                onHistory: setHistoryDocumentId,
                isDeleting,
            }),
        [handleDownload, handleDelete, isDeleting],
    );

    const renderCard = (doc: ResponseType) => (
        <div className="flex items-start gap-3">
            <FileText
                aria-hidden="true"
                className="mt-0.5 size-4 shrink-0 text-muted-foreground"
            />
            <div className="min-w-0 flex-1 space-y-0.5">
                <p className="truncate font-medium">{doc.fileName}</p>
                <p className="truncate text-sm text-muted-foreground">
                    {[
                        doc.documentTypeName || 'Unknown',
                        formatFileSize(doc.fileSize),
                        format(new Date(doc.uploadedAt), 'MMM d, yyyy'),
                    ].join(' · ')}
                </p>
            </div>
            <DocumentActions
                documentId={doc.id}
                onDownload={handleDownload}
                onDelete={handleDelete}
                onHistory={setHistoryDocumentId}
                isDeleting={isDeleting}
            />
        </div>
    );

    return (
        <>
            <DataTable
                paginationKey="customerDocuments"
                pageResetKey={customerId}
                columns={columns}
                data={documentsQuery.data ?? []}
                getRowId={(doc) => doc.id}
                isLoading={documentsQuery.isLoading}
                busy={isDeleting}
                // Opens the transaction the document is attached to.
                canClickRow={(doc) => Boolean(doc.transactionId)}
                onRowClick={(row) => {
                    if (row.original.transactionId) {
                        openTransaction(
                            row.original.transactionId,
                            'documents',
                        );
                    }
                }}
                renderCard={(row) => renderCard(row.original)}
                emptyState={
                    <EmptyState
                        icon={FileText}
                        title="No documents yet"
                        description="Documents attached to this customer’s transactions show up here."
                    />
                }
            />
            <Sheet
                open={Boolean(historyDocumentId)}
                onOpenChange={(open) => !open && setHistoryDocumentId(null)}
            >
                <SheetContent>
                    <SheetHeader>
                        <SheetTitle>Document History</SheetTitle>
                        <SheetDescription>
                            Audit events for this document.
                        </SheetDescription>
                    </SheetHeader>
                    <SheetBody className="py-4">
                        <AuditHistoryPanel
                            resourceType="document"
                            resourceId={historyDocumentId}
                        />
                    </SheetBody>
                </SheetContent>
            </Sheet>
        </>
    );
}
