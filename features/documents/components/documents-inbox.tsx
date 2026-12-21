'use client';

import { format } from 'date-fns';
import {
    AlertCircle,
    Eye,
    FileCheck2,
    FileText,
    History,
    Inbox,
    Loader2,
    Sparkles,
    Trash2,
    Upload,
} from 'lucide-react';
import Link from 'next/link';
import { EmptyState } from '@/components/empty-state';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { useExtractDocument } from '@/features/documents/api/use-extract-document';
import type { DocumentListItem } from '@/features/documents/api/use-get-all-documents';
import { useUpdateDocumentFields } from '@/features/documents/api/use-update-document-fields';
import { DocumentFieldsForm } from '@/features/documents/components/document-fields-form';
import { DocumentSuggestions } from '@/features/documents/components/document-suggestions';
import { canReadWithAi, documentDay } from '@/features/documents/lib/format';

/** How long after an upload the inbox waits for the AI reading to land. */
export const AI_UPLOAD_WAIT_MS = 2 * 60 * 1000;

const formatFileSize = (bytes: number) =>
    bytes < 1024
        ? `${bytes} B`
        : bytes < 1024 * 1024
          ? `${(bytes / 1024).toFixed(1)} KB`
          : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;

/** Whether an upload is probably being read with AI right now. */
export const isAwaitingAiReading = (
    document: DocumentListItem,
    aiEnabled: boolean,
    now = Date.now(),
) =>
    aiEnabled &&
    !document.extractionSource &&
    !document.extractionError &&
    canReadWithAi(document.mimeType, document.fileSize) &&
    now - new Date(document.uploadedAt).getTime() < AI_UPLOAD_WAIT_MS;

function SourceNote({
    document,
    awaitingAi,
}: {
    document: DocumentListItem;
    awaitingAi: boolean;
}) {
    if (awaitingAi) {
        return (
            <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
                <Loader2 className="size-3.5 animate-spin" aria-hidden />
                Reading with AI…
            </span>
        );
    }
    const when = document.extractedAt
        ? format(new Date(document.extractedAt), 'MMM d')
        : null;
    return (
        <span className="flex flex-wrap items-center gap-2">
            {document.extractionSource === 'xml' && (
                <Badge variant="info" className="font-normal">
                    <FileCheck2 className="mr-1 size-3" aria-hidden />
                    Read from e-invoice
                </Badge>
            )}
            {document.extractionSource === 'ai' && (
                <Badge variant="neutral" className="font-normal">
                    <Sparkles className="mr-1 size-3" aria-hidden />
                    Read with AI{when ? ` on ${when}` : ''} · check it
                </Badge>
            )}
            {document.extractionSource === 'manual' && (
                <Badge variant="neutral" className="font-normal">
                    Typed in{when ? ` on ${when}` : ''}
                </Badge>
            )}
            {document.extractionError && (
                <span className="flex items-center gap-1 text-sm text-destructive">
                    <AlertCircle className="size-3.5" aria-hidden />
                    {document.extractionError}
                </span>
            )}
        </span>
    );
}

function InboxItem({
    document,
    documentTypes,
    aiEnabled,
    onPreview,
    onHistory,
    onDelete,
    isDeleting,
}: {
    document: DocumentListItem;
    documentTypes: Array<{ id: string; name: string }>;
    aiEnabled: boolean;
    onPreview: (document: DocumentListItem) => void;
    onHistory: (documentId: string) => void;
    onDelete: (documentId: string) => void;
    isDeleting: boolean;
}) {
    const extract = useExtractDocument();
    const updateType = useUpdateDocumentFields();
    const awaitingAi = isAwaitingAiReading(document, aiEnabled);
    const reading = extract.isPending || awaitingAi;
    const showAiButton =
        aiEnabled &&
        document.extractionSource !== 'xml' &&
        canReadWithAi(document.mimeType, document.fileSize);
    const anchor = documentDay(document.documentDate ?? document.uploadedAt);
    const hasFields = Boolean(
        document.amount || document.issuerName || document.issuerIban,
    );

    return (
        <li>
            <Card>
                <CardContent className="space-y-4 p-4">
                    <div className="flex flex-wrap items-start gap-3">
                        <FileText
                            className="mt-0.5 size-5 shrink-0 text-muted-foreground"
                            aria-hidden
                        />
                        <div className="min-w-0 flex-1 space-y-1">
                            <button
                                type="button"
                                className="max-w-full truncate text-left font-medium hover:underline focus-visible:underline focus-visible:outline-none"
                                onClick={() => onPreview(document)}
                            >
                                {document.fileName}
                            </button>
                            <p className="text-sm text-muted-foreground">
                                {formatFileSize(document.fileSize)} · Uploaded{' '}
                                {format(
                                    new Date(document.uploadedAt),
                                    'MMM d, yyyy',
                                )}
                            </p>
                            <SourceNote
                                document={document}
                                awaitingAi={awaitingAi && !extract.isPending}
                            />
                        </div>
                        <div className="flex w-full items-center gap-1 sm:w-auto">
                            <div className="min-w-0 flex-1 sm:w-40 sm:flex-none">
                                <Select
                                    value={document.documentTypeId}
                                    onValueChange={(value) => {
                                        if (
                                            value &&
                                            value !== document.documentTypeId
                                        ) {
                                            updateType.mutate({
                                                id: document.id,
                                                json: { documentTypeId: value },
                                            });
                                        }
                                    }}
                                    disabled={updateType.isPending}
                                >
                                    <SelectTrigger
                                        aria-label="Document type"
                                        className="h-9"
                                    >
                                        <SelectValue placeholder="Type">
                                            {document.documentTypeName ??
                                                'Type'}
                                        </SelectValue>
                                    </SelectTrigger>
                                    <SelectContent>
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
                            <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => onPreview(document)}
                            >
                                <Eye className="size-4 sm:mr-1.5" aria-hidden />
                                <span className="sr-only sm:not-sr-only">
                                    Preview
                                </span>
                            </Button>
                            <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => onHistory(document.id)}
                                title="History"
                                aria-label="History"
                            >
                                <History className="size-4" aria-hidden />
                            </Button>
                            <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => onDelete(document.id)}
                                disabled={isDeleting}
                                title="Delete"
                                aria-label="Delete"
                            >
                                <Trash2
                                    className="size-4 text-destructive"
                                    aria-hidden
                                />
                            </Button>
                        </div>
                    </div>

                    <div className="grid gap-6 xl:grid-cols-2 [&>*]:min-w-0">
                        <div className="space-y-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <h4 className="text-sm font-medium">Details</h4>
                                {showAiButton && (
                                    <Button
                                        size="sm"
                                        variant="outline"
                                        disabled={reading}
                                        onClick={() =>
                                            extract.mutate(document.id)
                                        }
                                        title="Sends the file to Anthropic’s Claude API to read it"
                                    >
                                        {reading ? (
                                            <Loader2
                                                className="mr-1.5 size-4 animate-spin"
                                                aria-hidden
                                            />
                                        ) : (
                                            <Sparkles
                                                className="mr-1.5 size-4"
                                                aria-hidden
                                            />
                                        )}
                                        {document.extractionSource === 'ai'
                                            ? 'Read again with AI'
                                            : 'Read with AI'}
                                    </Button>
                                )}
                            </div>
                            <DocumentFieldsForm
                                // Fresh values after a save or an AI reading.
                                key={`${document.id}:${document.extractedAt ?? ''}`}
                                document={document}
                                disabled={reading}
                            />
                        </div>
                        <DocumentSuggestions
                            // New fields mean new suggestions.
                            key={`${document.id}:${document.extractedAt ?? ''}`}
                            documentId={document.id}
                            anchor={anchor}
                            hasFields={hasFields}
                        />
                    </div>
                </CardContent>
            </Card>
        </li>
    );
}

/**
 * Documents not attached to a transaction yet, each with its details and
 * the transactions it most likely belongs to.
 */
export function DocumentsInbox({
    documents,
    isLoading,
    isError,
    documentTypes,
    aiEnabled,
    aiAvailable,
    onUpload,
    onPreview,
    onHistory,
    onDelete,
    isDeleting,
}: {
    documents: DocumentListItem[];
    isLoading: boolean;
    isError: boolean;
    documentTypes: Array<{ id: string; name: string }>;
    aiEnabled: boolean;
    /** The server has an Anthropic key, so the setting can be turned on. */
    aiAvailable: boolean;
    onUpload: () => void;
    onPreview: (document: DocumentListItem) => void;
    onHistory: (documentId: string) => void;
    onDelete: (documentId: string) => void;
    isDeleting: boolean;
}) {
    if (isLoading) {
        return (
            <div className="space-y-3" aria-busy="true">
                <Skeleton className="h-56 w-full" />
                <Skeleton className="h-56 w-full" />
            </div>
        );
    }

    if (isError) {
        return (
            <Card>
                <EmptyState
                    icon={AlertCircle}
                    title="The inbox couldn’t be loaded"
                    description="Reload the page to try again."
                />
            </Card>
        );
    }

    if (documents.length === 0) {
        return (
            <Card>
                <EmptyState
                    icon={Inbox}
                    title="Nothing to attach"
                    description="Every document is attached to a transaction. Upload invoices and receipts here to match them."
                    action={
                        <Button
                            size="sm"
                            variant="secondary"
                            onClick={onUpload}
                        >
                            <Upload className="mr-2 size-4" aria-hidden />
                            Upload
                        </Button>
                    }
                />
            </Card>
        );
    }

    return (
        <div className="space-y-3">
            {aiAvailable && !aiEnabled && (
                <p className="text-sm text-muted-foreground">
                    Type in the date, total and issuer to get suggestions, or
                    turn on reading with AI in{' '}
                    <Link
                        href="/settings/documents"
                        className="underline underline-offset-2"
                    >
                        Settings → Document types
                    </Link>
                    .
                </p>
            )}
            <ul className="space-y-3" aria-label="Unattached documents">
                {documents.map((document) => (
                    <InboxItem
                        key={document.id}
                        document={document}
                        documentTypes={documentTypes}
                        aiEnabled={aiEnabled}
                        onPreview={onPreview}
                        onHistory={onHistory}
                        onDelete={onDelete}
                        isDeleting={isDeleting}
                    />
                ))}
            </ul>
        </div>
    );
}
