'use client';

import { useQuery } from '@tanstack/react-query';
import { Download, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { client } from '@/lib/hono';

type PreviewDocument = {
    id: string;
    fileName: string;
    mimeType: string;
};

const canPreview = (mimeType: string) =>
    mimeType === 'application/pdf' || mimeType.startsWith('image/');

/** Shows a PDF or image inline; anything else gets a download link. */
export function DocumentPreviewDialog({
    document,
    onOpenChange,
}: {
    document: PreviewDocument | null;
    onOpenChange: (open: boolean) => void;
}) {
    const { data: url, isLoading } = useQuery({
        queryKey: ['document-download-url', document?.id],
        enabled: Boolean(document),
        // SAS links last an hour; refetch well before that.
        staleTime: 30 * 60 * 1000,
        queryFn: async () => {
            const response = await client.api.documents[':id'][
                'download-url'
            ].$get({ param: { id: document?.id ?? '' } });
            if (!response.ok) throw new Error('No download link.');
            const { data } = await response.json();
            return data.downloadUrl;
        },
    });

    return (
        <Dialog open={Boolean(document)} onOpenChange={onOpenChange}>
            <DialogContent className="flex h-[85dvh] max-w-4xl flex-col">
                <DialogHeader className="pr-8">
                    <DialogTitle className="truncate">
                        {document?.fileName}
                    </DialogTitle>
                    <DialogDescription className="sr-only">
                        Preview of the document
                    </DialogDescription>
                </DialogHeader>
                <div className="relative min-h-0 flex-1 overflow-auto rounded-md border bg-muted/40">
                    {isLoading || !document ? (
                        <div className="flex h-full items-center justify-center">
                            <Loader2
                                className="size-5 animate-spin text-muted-foreground"
                                aria-label="Loading preview"
                            />
                        </div>
                    ) : !url ? (
                        <p className="p-6 text-sm text-muted-foreground">
                            The file couldn’t be loaded.
                        </p>
                    ) : !canPreview(document.mimeType) ? (
                        <p className="p-6 text-sm text-muted-foreground">
                            This file type can’t be previewed. Download it to
                            open it.
                        </p>
                    ) : document.mimeType === 'application/pdf' ? (
                        <iframe
                            src={url}
                            title={document.fileName}
                            className="size-full"
                        />
                    ) : (
                        // biome-ignore lint/performance/noImgElement: a signed blob URL, not a static asset
                        <img
                            src={url}
                            alt={document.fileName}
                            className="mx-auto max-h-full object-contain"
                        />
                    )}
                </div>
                {url && (
                    <div className="flex justify-end">
                        <Button
                            variant="outline"
                            size="sm"
                            render={
                                // biome-ignore lint/a11y/useAnchorContent: the Button renders the label inside
                                <a
                                    href={url}
                                    target="_blank"
                                    rel="noreferrer"
                                />
                            }
                        >
                            <Download className="mr-2 size-4" aria-hidden />
                            Download
                        </Button>
                    </div>
                )}
            </DialogContent>
        </Dialog>
    );
}
