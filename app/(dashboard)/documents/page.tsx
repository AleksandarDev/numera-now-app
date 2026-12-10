'use client';

import { Button } from '@signalco/ui-primitives/Button';
import {
    Card,
    CardContent,
    CardHeader,
    CardTitle,
} from '@signalco/ui-primitives/Card';
import type { ColumnFiltersState, Row } from '@tanstack/react-table';
import { Upload } from 'lucide-react';
import { useCallback, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { DataTable } from '@/components/data-table';
import { DataTableSearch } from '@/components/data-table-search';
import { DateFilter } from '@/components/date-filter';
import { DocumentDropzone } from '@/components/document-dropzone';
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
import { Skeleton } from '@/components/ui/skeleton';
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
import { getColumns, type ResponseType } from './columns';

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

    const handleRowClick = (row: Row<ResponseType>) => {
        const doc = row.original;
        if (doc.transactionId) {
            openTransaction(doc.transactionId, 'documents');
        }
    };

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

    const skeletonColumns = useMemo(
        () =>
            columns.map((column) => ({
                ...column,
                cell: () => (
                    <Skeleton className="h-[14px] w-[100%] rounded-sm" />
                ),
            })),
        [columns],
    );

    const tableColumns = isInitialLoading ? skeletonColumns : columns;
    const tableData = isInitialLoading
        ? (Array.from({ length: 10 }, () => ({})) as ResponseType[])
        : documents;

    return (
        <div className="mx-auto -mt-12 lg:-mt-24 w-full max-w-screen-2xl pb-10">
            <ConfirmDeleteDialog />
            <Card>
                <CardHeader className="gap-y-2 lg:flex-row lg:items-center lg:justify-between">
                    <CardTitle>Documents</CardTitle>
                    <div className="flex flex-row items-center gap-x-2 gap-y-2">
                        <Button
                            size="sm"
                            className="w-full lg:w-auto"
                            onClick={() => setShowUploadSheet(true)}
                        >
                            <Upload className="mr-2 h-4 w-4" />
                            Upload
                        </Button>
                    </div>
                </CardHeader>
                <CardContent>
                    {/* Filters */}
                    <div className="mb-6 space-y-4">
                        <div className="flex flex-wrap gap-4">
                            <DataTableSearch
                                filterKey="fileName"
                                placeholder="Search documents..."
                                columnFilters={columnFilters}
                                onColumnFiltersChange={setColumnFilters}
                            />
                            <div className="w-[180px]">
                                <Label className="sr-only">Document Type</Label>
                                <Select
                                    value={selectedTypeFilter}
                                    onValueChange={setSelectedTypeFilter}
                                >
                                    <SelectTrigger>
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
                                    showUnattachedOnly ? 'solid' : 'outlined'
                                }
                                onClick={() =>
                                    setShowUnattachedOnly(!showUnattachedOnly)
                                }
                            >
                                {showUnattachedOnly
                                    ? 'Showing Unattached'
                                    : 'Show Unattached Only'}
                            </Button>
                        </div>
                    </div>

                    {/* Documents Table with Pagination */}
                    <DataTable
                        paginationKey="documents"
                        autoResetPageIndex={false}
                        columns={tableColumns}
                        data={tableData}
                        disabled={isInitialLoading || isDeleting}
                        loading={isDeleting}
                        onRowClick={handleRowClick}
                        columnFilters={columnFilters}
                        onColumnFiltersChange={setColumnFilters}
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
        </div>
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
