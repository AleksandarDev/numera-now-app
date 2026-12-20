'use client';

import { Check, Loader2 } from 'lucide-react';
import { useState } from 'react';
import { InvoiceZipDropzone } from '@/components/invoice-zip-dropzone';
import { Button } from '@/components/ui/button';
import {
    type ImportedInvoiceResult,
    useImportInvoiceZip,
} from '@/features/transactions/api/use-import-invoice-zip';
import { useConfirm } from '@/hooks/use-confirm';
import { cn } from '@/lib/utils';

interface InvoiceImportProps {
    onComplete?: () => void;
    onOpenTransaction?: (
        id: string,
        tab?: 'details' | 'documents' | 'history',
    ) => void;
}

type ImportStep = 'select-file' | 'importing' | 'complete';

export function InvoiceImport({
    onComplete,
    onOpenTransaction,
}: InvoiceImportProps) {
    const [step, setStep] = useState<ImportStep>('select-file');
    const [results, setResults] = useState<ImportedInvoiceResult[]>([]);

    // Don't pass open/complete callbacks to the hook: it would jump to the
    // first transaction and close the sheet, hiding the per-invoice results.
    // The results screen below offers "View" per invoice and "Done" instead.
    const importMutation = useImportInvoiceZip();
    const [ConfirmUpdateDialog, confirmUpdate] = useConfirm(
        'Update the existing transaction?',
        'A transaction with the same date and amount already exists. Update it with the invoice details and attach the new documents, or skip this invoice.',
        { confirmLabel: 'Update existing', cancelLabel: 'Skip' },
    );

    const handleZipAccepted = async (file: File) => {
        setStep('importing');
        try {
            const result = await importMutation.mutateAsync({
                zipFile: file,
                confirmUpdate: async () => (await confirmUpdate()) === true,
            });
            setResults(result);
            setStep('complete');
        } catch {
            // The hook already shows an error toast; let the user retry.
            setStep('select-file');
        }
    };

    const handleReset = () => {
        setStep('select-file');
        setResults([]);
    };

    // Render based on current step
    if (step === 'select-file') {
        return (
            <div className="space-y-4">
                <InvoiceZipDropzone
                    onZipAccepted={handleZipAccepted}
                    isProcessing={false}
                />
            </div>
        );
    }

    if (step === 'importing') {
        return (
            <>
                <ConfirmUpdateDialog />
                <div className="flex flex-col items-center justify-center py-12 space-y-4">
                    <Loader2 className="h-12 w-12 animate-spin text-primary" />
                    <div className="text-center">
                        <p className="text-sm font-medium">
                            Importing invoices…
                        </p>
                        <p className="text-xs text-muted-foreground">
                            This may take a moment
                        </p>
                    </div>
                </div>
            </>
        );
    }

    if (step === 'complete') {
        const importedCount = results.filter((result) =>
            ['created', 'updated'].includes(result.outcome),
        ).length;
        const skippedCount = results.filter(
            (result) => result.outcome === 'skipped',
        ).length;
        const errorCount = results.filter(
            (result) => result.outcome === 'failed',
        ).length;
        const hasOnlyErrors =
            errorCount > 0 && importedCount === 0 && skippedCount === 0;
        const hasOnlyImported =
            importedCount > 0 && skippedCount === 0 && errorCount === 0;

        return (
            <div className="space-y-6">
                {/* Summary */}
                <div
                    className={cn(
                        'rounded-md p-4 text-center',
                        hasOnlyImported
                            ? 'bg-positive-soft'
                            : hasOnlyErrors
                              ? 'bg-destructive/10'
                              : 'bg-warning-soft',
                    )}
                >
                    <Check
                        className={cn(
                            'mx-auto h-8 w-8 mb-2',
                            hasOnlyImported
                                ? 'text-positive'
                                : hasOnlyErrors
                                  ? 'text-destructive'
                                  : 'text-warning',
                        )}
                    />
                    <p className="font-medium">
                        {hasOnlyImported && skippedCount === 0
                            ? `Imported ${importedCount} invoice${importedCount > 1 ? 's' : ''}`
                            : hasOnlyErrors
                              ? 'Failed to import invoices'
                              : `Imported ${importedCount}, skipped ${skippedCount}, failed ${errorCount}`}
                    </p>
                </div>

                {/* Results list */}
                <div className="space-y-2 max-h-60 overflow-y-auto">
                    {results.map((result) => (
                        <div
                            key={result.invoiceNumber}
                            className={cn(
                                'flex items-center justify-between rounded-md border p-3',
                                result.outcome === 'created' ||
                                    result.outcome === 'updated'
                                    ? 'border-positive/30 bg-positive-soft/50'
                                    : result.outcome === 'skipped'
                                      ? 'border-warning/30 bg-warning-soft/50'
                                      : 'border-destructive/30 bg-destructive/5',
                            )}
                        >
                            <div>
                                <p className="text-sm font-medium">
                                    {result.invoiceNumber}
                                </p>
                                {result.outcome === 'created' ||
                                result.outcome === 'updated' ? (
                                    <p className="text-xs text-muted-foreground">
                                        {result.outcome === 'updated'
                                            ? 'Updated existing transaction; '
                                            : ''}
                                        {result.documentsUploaded} document
                                        {result.documentsUploaded !== 1
                                            ? 's'
                                            : ''}{' '}
                                        attached
                                    </p>
                                ) : result.outcome === 'skipped' ? (
                                    <p className="text-xs text-warning">
                                        Skipped matching existing transaction
                                    </p>
                                ) : (
                                    <p className="text-xs text-destructive">
                                        {result.error}
                                    </p>
                                )}
                            </div>
                            {result.transactionId &&
                                result.outcome !== 'failed' && (
                                    <Button
                                        variant="ghost"
                                        size="sm"
                                        onClick={() => {
                                            if (result.transactionId) {
                                                onOpenTransaction?.(
                                                    result.transactionId,
                                                    'details',
                                                );
                                            }
                                        }}
                                    >
                                        View
                                    </Button>
                                )}
                        </div>
                    ))}
                </div>

                {/* Actions */}
                <div className="flex justify-end gap-2">
                    <Button variant="outline" onClick={handleReset}>
                        Import More
                    </Button>
                    <Button variant="secondary" onClick={onComplete}>
                        Done
                    </Button>
                </div>
            </div>
        );
    }

    return null;
}
