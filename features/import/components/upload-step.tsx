'use client';

import {
    FileSpreadsheet,
    Files,
    FileText,
    Loader2,
    Upload,
} from 'lucide-react';
import { useState } from 'react';
import { type DropzoneOptions, useDropzone } from 'react-dropzone';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Card, CardContent } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { MAX_IMPORT_FILE_SIZE } from '../lib/read-import-file';

const ACCEPT: DropzoneOptions['accept'] = {
    'text/csv': ['.csv'],
    'application/vnd.ms-excel': ['.csv'],
    'text/plain': ['.txt', '.csv'],
    'application/xml': ['.xml'],
    'text/xml': ['.xml'],
    'application/zip': ['.zip'],
    'application/x-zip-compressed': ['.zip'],
};

const FORMATS = [
    {
        icon: FileSpreadsheet,
        title: 'Bank statement (CSV)',
        description:
            'Any bank’s export. You’ll check which column is which next.',
    },
    {
        icon: FileText,
        title: 'Bank statement (CAMT.053 XML)',
        description: 'The ISO 20022 statement most European banks offer.',
    },
    {
        icon: Files,
        title: 'E-invoices (UBL XML, or a ZIP of them)',
        description:
            'Each invoice becomes a transaction, with its PDF attached.',
    },
];

export function UploadStep({
    onFile,
    isReading,
    error,
}: {
    onFile: (file: File) => void;
    isReading: boolean;
    error: string | null;
}) {
    const [rejected, setRejected] = useState<string | null>(null);
    const { getRootProps, getInputProps, isDragActive } = useDropzone({
        accept: ACCEPT,
        maxFiles: 1,
        multiple: false,
        maxSize: MAX_IMPORT_FILE_SIZE,
        disabled: isReading,
        onDrop: (accepted, rejections) => {
            if (rejections.length > 0) {
                setRejected(
                    rejections[0].errors[0]?.code === 'file-too-large'
                        ? 'The file is larger than 50 MB.'
                        : 'Upload one .csv, .txt, .xml or .zip file.',
                );
                return;
            }
            setRejected(null);
            if (accepted[0]) onFile(accepted[0]);
        },
    });
    const message = rejected ?? error;

    return (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <Card>
                <CardContent className="space-y-4 p-4 sm:p-6">
                    <div
                        {...getRootProps()}
                        className={cn(
                            'flex min-h-56 cursor-pointer flex-col items-center justify-center gap-3 rounded-lg border-2 border-dashed p-8 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                            isDragActive
                                ? 'border-primary bg-primary/5'
                                : 'border-muted-foreground/25 hover:border-primary/50 hover:bg-muted/50',
                            isReading && 'cursor-wait opacity-70',
                        )}
                    >
                        <input {...getInputProps()} aria-label="Import file" />
                        {isReading ? (
                            <Loader2
                                aria-hidden="true"
                                className="size-10 animate-spin text-muted-foreground"
                            />
                        ) : (
                            <Upload
                                aria-hidden="true"
                                className={cn(
                                    'size-10 text-muted-foreground',
                                    isDragActive && 'text-primary',
                                )}
                            />
                        )}
                        <div className="space-y-1">
                            <p className="font-medium">
                                {isReading
                                    ? 'Reading the file…'
                                    : isDragActive
                                      ? 'Drop the file here'
                                      : 'Drop a file here, or click to choose one'}
                            </p>
                            <p className="text-sm text-muted-foreground">
                                CSV, XML or ZIP, up to 50 MB. Nothing is saved
                                until you confirm the review.
                            </p>
                        </div>
                    </div>
                    {message && (
                        <Alert variant="destructive" role="alert">
                            <AlertTitle>This file can’t be imported</AlertTitle>
                            <AlertDescription>{message}</AlertDescription>
                        </Alert>
                    )}
                </CardContent>
            </Card>
            <Card>
                <CardContent className="space-y-4 p-4 sm:p-6">
                    <h2 className="text-sm font-medium">What you can import</h2>
                    <ul className="space-y-4">
                        {FORMATS.map(({ icon: Icon, title, description }) => (
                            <li key={title} className="flex gap-3">
                                <Icon
                                    aria-hidden="true"
                                    className="mt-0.5 size-5 shrink-0 text-muted-foreground"
                                />
                                <div className="space-y-0.5">
                                    <p className="text-sm font-medium">
                                        {title}
                                    </p>
                                    <p className="text-sm text-muted-foreground">
                                        {description}
                                    </p>
                                </div>
                            </li>
                        ))}
                    </ul>
                </CardContent>
            </Card>
        </div>
    );
}
