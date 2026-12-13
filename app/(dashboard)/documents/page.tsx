'use client';

import type { ColumnFiltersState } from '@tanstack/react-table';
import { format } from 'date-fns';
import { FileText, Upload } from 'lucide-react';
import { useCallback, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { DataTable } from '@/components/data-table';
import { DataTableSearch } from '@/components/data-table-search';
import { DateFilter } from '@/components/date-filter';
import { DocumentDropzone } from '@/components/document-dropzone';
import { type FilterChip, FilterChips } from '@/components/filter-chips';
import { PageHeader, PageShell } from '@/components/shell/page-shell';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import {
    Sheet,
    SheetContent,
    SheetDescription,
    SheetHeader,
    SheetTitle,
} from '@/components/ui/sheet';
import { AuditHistoryPanel } from '@/features/audit/components/audit-history-panel';
import { useCreateStandaloneDocument } from '@/features/documents/api/use-create-standalone-document';
import { useGetAllDocuments } from '@/features/documents/api/use-get-all-documents';
import { usePeriod } from '@/features/period/use-period';
import {
    useDeleteDocument,
    useGetDocumentTypes,
} from '@/features/transactions/api/use-documents';
import { useOpenTransaction } from '@/features/transactions/hooks/use-open-transaction';
import { useConfirm } from '@/hooks/use-confirm';
import { client } from '@/lib/hono';
import { DocumentActions } from './actions';
import { formatFileSize, getColumns, type ResponseType } from './columns';

export default function DocumentsPage() {
    const [showUploadSheet, setShowUploadSheet] = useState(false);
    const [historyDocumentId, setHistoryDocumentId] = useState<string | null>(
        null,
    );
    const [selectedTypeFilter, setSelectedTypeFilter] = useState<string>('all');
    const [showUnattachedOnly, setShowUnattachedOnly] = useState(false);
    const [columnFilters, setColumnFilters] = useState<ColumnFiltersState>([]);

    // All time until a period is picked: usePeriod ignores the saved choice
    // and the smart default on this page.
    const period = usePeriod();

    const { onOpen: openTransaction } = useOpenTransaction();

    const { data: documentTypes = [] } = useGetDocumentTypes();

    const documentsQuery = useGetAllDocuments({
        documentTypeId:
            selectedTypeFilter !== 'all' ? selectedTypeFilter : undefined,
        from: period.from ? new Date(period.from).toISOString() : undefined,
        to: period.to ? new Date(period.to).toISOString() : undefined,
        unattached: showUnattachedOnly,
    });

    const deleteDocument = useDeleteDocument();
    const [ConfirmDeleteDialog, confirmDelete] = useConfirm(
        'Delete document?',
        'The document will be moved to trash.',
    );
    const documents = documentsQuery.data || [];
    const isInitialLoading = documentsQuery.isLoading;
    const isDeleting = deleteDocument.isPending;

    const handleDownload = useCallback(async (documentId: string) => {
        try {
            const response = await client.api.documents[':id'][
                'download-url'
            ].$get({
                param: { id: documentId },
            });

            if (!response.ok) {
                throw new Error('Failed to get download URL');
            }

            const { data } = await response.json();
            window.open(data.downloadUrl, '_blank');
        } catch (error) {
            console.error('Download error:', error);
            toast.error('Failed to download document');
        }
    }, []);

    const handleDelete = useCallback(
        async (documentId: string) => {
            if (!(await confirmDelete())) return;

            try {
                await deleteDocument.mutateAsync(documentId);
                toast.success('Document deleted successfully');
            } catch (error) {
                console.error('Delete error:', error);
                toast.error('Failed to delete document');
            }
        },
        [deleteDocument, confirmDelete],
    );

    const handleHistory = useCallback((documentId: string) => {
        setHistoryDocumentId(documentId);
    }, []);

    const columns = useMemo(
        () =>
            getColumns({
                onDownload: handleDownload,
                onDelete: handleDelete,
                onHistory: handleHistory,
                isDeleting,
            }),
        [isDeleting, handleDownload, handleDelete, handleHistory],
    );

    const searchFilter = columnFilters.find(
        (filter) => filter.id === 'fileName',
    )?.value;
    const filterChips: FilterChip[] = [
        typeof searchFilter === 'string' && searchFilter
            ? {
                  id: 'search',
                  label: `Search: ${searchFilter}`,
                  onRemove: () =>
                      setColumnFilters((prev) =>
                          prev.filter((filter) => filter.id !== 'fileName'),
                      ),
              }
            : null,
        selectedTypeFilter !== 'all'
            ? {
                  id: 'type',
                  label: `Type: ${
                      documentTypes.find(
                          (type) => type.id === selectedTypeFilter,
                      )?.name ?? '…'
                  }`,
                  onRemove: () => setSelectedTypeFilter('all'),
              }
            : null,
        showUnattachedOnly
            ? {
                  id: 'unattached',
                  label: 'Not attached',
                  onRemove: () => setShowUnattachedOnly(false),
              }
            : null,
    ].filter((chip) => chip !== null);

    const clearFilters = () => {
        setColumnFilters([]);
        setSelectedTypeFilter('all');
        setShowUnattachedOnly(false);
    };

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
                {!doc.transactionId && (
                    <p className="text-sm text-muted-foreground">
                        Not attached
                    </p>
                )}
            </div>
            <DocumentActions
                documentId={doc.id}
                onDownload={handleDownload}
                onDelete={handleDelete}
                onHistory={handleHistory}
                isDeleting={isDeleting}
            />
        </div>
    );

    return (
        <PageShell>
            <ConfirmDeleteDialog />
            <PageHeader
                title="Documents"
                actions={
                    <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => setShowUploadSheet(true)}
                    >
                        <Upload className="mr-2 h-4 w-4" />
                        Upload
                    </Button>
                }
            />
            <Card>
                <CardContent className="pt-2">
                    <DataTable
                        paginationKey="documents"
                        pageResetKey={[
                            selectedTypeFilter,
                            showUnattachedOnly,
                            period.from,
                            period.to,
                        ].join('|')}
                        columns={columns}
                        data={documents}
                        getRowId={(doc) => doc.id}
                        isLoading={isInitialLoading}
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
                        columnFilters={columnFilters}
                        onColumnFiltersChange={setColumnFilters}
                        toolbar={
                            <div className="flex flex-wrap gap-2">
                                <DataTableSearch
                                    filterKey="fileName"
                                    placeholder="Search documents..."
                                    columnFilters={columnFilters}
                                    onColumnFiltersChange={setColumnFilters}
                                />
                                <div className="w-[180px]">
                                    <Select
                                        value={selectedTypeFilter}
                                        onValueChange={(value) =>
                                            setSelectedTypeFilter(
                                                value || 'all',
                                            )
                                        }
                                    >
                                        <SelectTrigger aria-label="Document type">
                                            <SelectValue placeholder="All types" />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="all">
                                                All types
                                            </SelectItem>
                                            {documentTypes.map((type) => (
                                                <SelectItem
                                                    key={type.id}
                                                    value={type.id}
                                                >
                                                    {type.name}
                                                </SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                </div>
                                <DateFilter />
                                <Button
                                    variant={
                                        showUnattachedOnly
                                            ? 'default'
                                            : 'outline'
                                    }
                                    aria-pressed={showUnattachedOnly}
                                    onClick={() =>
                                        setShowUnattachedOnly(
                                            !showUnattachedOnly,
                                        )
                                    }
                                >
                                    Not attached only
                                </Button>
                            </div>
                        }
                        chips={
                            <FilterChips
                                chips={filterChips}
                                onClearAll={clearFilters}
                            />
                        }
                    />
                </CardContent>
            </Card>

            {/* Upload Sheet */}
            <UploadDocumentSheet
                open={showUploadSheet}
                onOpenChange={setShowUploadSheet}
                documentTypes={documentTypes}
            />
            <DocumentHistorySheet
                documentId={historyDocumentId}
                onOpenChange={(open) => {
                    if (!open) {
                        setHistoryDocumentId(null);
                    }
                }}
            />
        </PageShell>
    );
}

function DocumentHistorySheet({
    documentId,
    onOpenChange,
}: {
    documentId: string | null;
    onOpenChange: (open: boolean) => void;
}) {
    return (
        <Sheet open={Boolean(documentId)} onOpenChange={onOpenChange}>
            <SheetContent className="flex h-full flex-col p-0">
                <div className="px-6 pt-6">
                    <SheetHeader>
                        <SheetTitle>Document History</SheetTitle>
                        <SheetDescription>
                            Audit events for this document.
                        </SheetDescription>
                    </SheetHeader>
                </div>
                <div className="flex-1 overflow-y-auto px-6 py-4">
                    <AuditHistoryPanel
                        resourceType="document"
                        resourceId={documentId}
                    />
                </div>
            </SheetContent>
        </Sheet>
    );
}

interface UploadDocumentSheetProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    documentTypes: Array<{ id: string; name: string }>;
}

function UploadDocumentSheet({
    open,
    onOpenChange,
    documentTypes,
}: UploadDocumentSheetProps) {
    const [selectedTypeId, setSelectedTypeId] = useState<string>('');
    const createDocument = useCreateStandaloneDocument();

    const handleFilesAccepted = useCallback(
        async (files: File[]) => {
            if (files.length === 0) return;

            if (!selectedTypeId) {
                toast.error('Please select a document type first');
                return;
            }

            for (const file of files) {
                try {
                    await createDocument.mutateAsync({
                        documentTypeId: selectedTypeId,
                        file,
                    });
                } catch (error) {
                    console.error('Upload error:', error);
                }
            }

            setSelectedTypeId('');
            onOpenChange(false);
        },
        [selectedTypeId, createDocument, onOpenChange],
    );

    return (
        <Sheet open={open} onOpenChange={onOpenChange}>
            <SheetContent>
                <SheetHeader>
                    <SheetTitle>Upload Document</SheetTitle>
                    <SheetDescription>
                        Upload a standalone document that can be linked to
                        transactions later.
                    </SheetDescription>
                </SheetHeader>

                <div className="mt-6 space-y-6">
                    <div className="space-y-2">
                        <Label>Document Type</Label>
                        <Select
                            value={selectedTypeId}
                            onValueChange={setSelectedTypeId}
                        >
                            <SelectTrigger>
                                <SelectValue placeholder="Select a document type" />
                            </SelectTrigger>
                            <SelectContent>
                                {documentTypes.map((type) => (
                                    <SelectItem key={type.id} value={type.id}>
                                        {type.name}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </div>

                    <DocumentDropzone
                        onFilesAccepted={handleFilesAccepted}
                        isUploading={createDocument.isPending}
                        disabled={!selectedTypeId}
                    />

                    {!selectedTypeId && (
                        <p className="text-sm text-muted-foreground">
                            Please select a document type before uploading.
                        </p>
                    )}
                </div>
            </SheetContent>
        </Sheet>
    );
}
