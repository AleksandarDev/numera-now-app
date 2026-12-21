'use client';

import type { ColumnFiltersState } from '@tanstack/react-table';
import { format } from 'date-fns';
import { FileText, Upload } from 'lucide-react';
import { parseAsStringLiteral, useQueryState } from 'nuqs';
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
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import {
    Sheet,
    SheetBody,
    SheetContent,
    SheetDescription,
    SheetHeader,
    SheetTitle,
} from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { AuditHistoryPanel } from '@/features/audit/components/audit-history-panel';
import { useCreateStandaloneDocument } from '@/features/documents/api/use-create-standalone-document';
import {
    type DocumentListItem,
    useGetAllDocuments,
} from '@/features/documents/api/use-get-all-documents';
import { useGetUnattachedCount } from '@/features/documents/api/use-get-unattached-count';
import { DocumentPreviewDialog } from '@/features/documents/components/document-preview-dialog';
import {
    DocumentsInbox,
    isAwaitingAiReading,
} from '@/features/documents/components/documents-inbox';
import {
    documentDay,
    formatDocumentAmount,
} from '@/features/documents/lib/format';
import { usePeriod } from '@/features/period/use-period';
import { useGetSettings } from '@/features/settings/api/use-get-settings';
import {
    useDeleteDocument,
    useGetDocumentTypes,
} from '@/features/transactions/api/use-documents';
import { useOpenTransaction } from '@/features/transactions/hooks/use-open-transaction';
import { client } from '@/lib/hono';
import { DocumentActions } from './actions';
import { formatFileSize, getColumns, type ResponseType } from './columns';

const VIEWS = ['inbox', 'all'] as const;
type View = (typeof VIEWS)[number];
const isView = (value: unknown): value is View => VIEWS.includes(value as View);

export default function DocumentsPage() {
    const [showUploadSheet, setShowUploadSheet] = useState(false);
    const [historyDocumentId, setHistoryDocumentId] = useState<string | null>(
        null,
    );
    const [previewDocument, setPreviewDocument] =
        useState<DocumentListItem | null>(null);
    const [selectedTypeFilter, setSelectedTypeFilter] = useState<string>('all');
    const [columnFilters, setColumnFilters] = useState<ColumnFiltersState>([]);

    // Inbox while it has documents, otherwise All, unless one is picked.
    // Waits for the count, so the page doesn't open one view and flip.
    const [viewParam, setView] = useQueryState(
        'view',
        parseAsStringLiteral(VIEWS),
    );
    const unattachedCountQuery = useGetUnattachedCount();
    const unattachedCount = unattachedCountQuery.data;
    const choosingView = !viewParam && unattachedCountQuery.isPending;
    const view: View = viewParam ?? (unattachedCount === 0 ? 'all' : 'inbox');

    // All time until a period is picked: usePeriod ignores the saved choice
    // and the smart default on this page.
    const period = usePeriod();

    const { onOpen: openTransaction } = useOpenTransaction();

    const { data: documentTypes = [] } = useGetDocumentTypes();
    const { data: settings } = useGetSettings();
    const aiAvailable = settings?.aiDocumentExtractionAvailable === true;
    const aiEnabled = aiAvailable && settings?.aiDocumentExtraction === true;

    const documentsQuery = useGetAllDocuments(
        {
            documentTypeId:
                selectedTypeFilter !== 'all' ? selectedTypeFilter : undefined,
            from: period.from ? new Date(period.from).toISOString() : undefined,
            to: period.to ? new Date(period.to).toISOString() : undefined,
        },
        { enabled: !choosingView && view === 'all' },
    );

    // The inbox is every unattached document, whatever the period.
    const inboxQuery = useGetAllDocuments(
        { unattached: true },
        {
            enabled: !choosingView && view === 'inbox',
            // Poll while an upload is being read with AI.
            refetchInterval: (data) =>
                data?.some((document) =>
                    isAwaitingAiReading(document, aiEnabled),
                )
                    ? 4000
                    : false,
        },
    );

    const deleteDocument = useDeleteDocument();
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

    // Deletes at once; the toast offers Undo.
    const { mutate: deleteDocumentById } = deleteDocument;
    const handleDelete = useCallback(
        (documentId: string) => {
            deleteDocumentById(documentId);
        },
        [deleteDocumentById],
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
    ].filter((chip) => chip !== null);

    const clearFilters = () => {
        setColumnFilters([]);
        setSelectedTypeFilter('all');
    };

    const renderCard = (doc: ResponseType) => {
        const amount = formatDocumentAmount(doc.amount, doc.currency);
        return (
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
                            doc.issuerName,
                            amount,
                            format(
                                doc.documentDate
                                    ? documentDay(doc.documentDate)
                                    : new Date(doc.uploadedAt),
                                'MMM d, yyyy',
                            ),
                            amount ? null : formatFileSize(doc.fileSize),
                        ]
                            .filter(Boolean)
                            .join(' · ')}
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
    };

    return (
        <PageShell>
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
            <Tabs
                value={choosingView ? null : view}
                onValueChange={(value) => {
                    if (isView(value)) void setView(value);
                }}
            >
                <TabsList aria-label="Document views">
                    <TabsTrigger value="inbox">
                        Inbox
                        {unattachedCount ? (
                            <span className="ml-1.5 rounded-full bg-muted-foreground/15 px-1.5 text-xs tabular-nums">
                                {unattachedCount}
                            </span>
                        ) : null}
                    </TabsTrigger>
                    <TabsTrigger value="all">All</TabsTrigger>
                </TabsList>
                {choosingView ? (
                    <Skeleton className="mt-3 h-56 w-full" />
                ) : null}
                <TabsContent value="inbox" className="mt-3">
                    <DocumentsInbox
                        documents={inboxQuery.data ?? []}
                        isLoading={inboxQuery.isLoading}
                        isError={inboxQuery.isError}
                        documentTypes={documentTypes}
                        aiEnabled={aiEnabled}
                        aiAvailable={aiAvailable}
                        onUpload={() => setShowUploadSheet(true)}
                        onPreview={setPreviewDocument}
                        onHistory={handleHistory}
                        onDelete={handleDelete}
                        isDeleting={isDeleting}
                    />
                </TabsContent>
                <TabsContent value="all" className="mt-3">
                    <Card>
                        <CardContent className="pt-2">
                            <DataTable
                                paginationKey="documents"
                                initialColumnVisibility={{ fileSize: false }}
                                pageResetKey={[
                                    selectedTypeFilter,
                                    period.from,
                                    period.to,
                                ].join('|')}
                                columns={columns}
                                data={documents}
                                getRowId={(doc) => doc.id}
                                isLoading={isInitialLoading}
                                busy={isDeleting}
                                // Opens the transaction the document is attached to.
                                canClickRow={(doc) =>
                                    Boolean(doc.transactionId)
                                }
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
                                            onColumnFiltersChange={
                                                setColumnFilters
                                            }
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
                                                    {documentTypes.map(
                                                        (type) => (
                                                            <SelectItem
                                                                key={type.id}
                                                                value={type.id}
                                                            >
                                                                {type.name}
                                                            </SelectItem>
                                                        ),
                                                    )}
                                                </SelectContent>
                                            </Select>
                                        </div>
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
                        </CardContent>
                    </Card>
                </TabsContent>
            </Tabs>

            <UploadDocumentSheet
                open={showUploadSheet}
                onOpenChange={setShowUploadSheet}
                onUploaded={() => void setView('inbox')}
            />
            <DocumentPreviewDialog
                document={previewDocument}
                onOpenChange={(open) => {
                    if (!open) setPreviewDocument(null);
                }}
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
                        resourceId={documentId}
                    />
                </SheetBody>
            </SheetContent>
        </Sheet>
    );
}

interface UploadDocumentSheetProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onUploaded: () => void;
}

/** Uploads to the inbox; the server picks a type from each filename. */
function UploadDocumentSheet({
    open,
    onOpenChange,
    onUploaded,
}: UploadDocumentSheetProps) {
    const createDocument = useCreateStandaloneDocument();

    const handleFilesAccepted = useCallback(
        async (files: File[]) => {
            if (files.length === 0) return;

            let uploaded = 0;
            for (const file of files) {
                try {
                    await createDocument.mutateAsync({ file });
                    uploaded++;
                } catch (error) {
                    console.error('Upload error:', error);
                }
            }

            if (uploaded > 0) {
                onUploaded();
                onOpenChange(false);
            }
        },
        [createDocument, onOpenChange, onUploaded],
    );

    return (
        <Sheet open={open} onOpenChange={onOpenChange}>
            <SheetContent>
                <SheetHeader>
                    <SheetTitle>Upload documents</SheetTitle>
                    <SheetDescription>
                        Invoices and receipts go to the inbox, where you can
                        match them to transactions. The type is picked from the
                        filename; you can change it there.
                    </SheetDescription>
                </SheetHeader>

                <SheetBody className="mt-2 space-y-6 pb-6">
                    <DocumentDropzone
                        onFilesAccepted={handleFilesAccepted}
                        isUploading={createDocument.isPending}
                    />
                </SheetBody>
            </SheetContent>
        </Sheet>
    );
}
