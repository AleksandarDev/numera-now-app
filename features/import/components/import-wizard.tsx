'use client';

import { useEffect, useMemo, useState } from 'react';
import { useGetCustomers } from '@/features/customers/api/use-get-customers';
import {
    autoMapColumns,
    buildCsvRows,
    type ColumnMapping,
    findHeaderRow,
    mappingSignature,
} from '@/lib/import/csv';
import type { ImportRow } from '@/lib/import/types';
import type { CommitResult } from '../api/use-commit-import';
import {
    ImportFileError,
    invoiceRows,
    type LoadedImport,
    readImportFile,
} from '../lib/read-import-file';
import { type ImportStep, ImportSteps } from './import-steps';
import { MapStep } from './map-step';
import { ResultsStep } from './results-step';
import { ReviewStep } from './review-step';
import { UploadStep } from './upload-step';

const MAPPING_STORAGE_PREFIX = 'numera:import-mapping:';

type CsvState = { headerRow: number; mapping: ColumnMapping };

const samplesBelow = (data: string[][], headerRow: number) =>
    data
        .slice(headerRow + 1)
        .filter((row) => row.some((cell) => cell?.trim()))
        .slice(0, 50);

/** The mapping saved for files with these headers, or a fresh guess. */
const initialMapping = (data: string[][], headerRow: number): ColumnMapping => {
    const headers = data[headerRow] ?? [];
    try {
        const saved = localStorage.getItem(
            MAPPING_STORAGE_PREFIX + mappingSignature(headers),
        );
        const parsed: unknown = saved ? JSON.parse(saved) : null;
        if (Array.isArray(parsed) && parsed.length === headers.length) {
            return parsed as ColumnMapping;
        }
    } catch {
        // A broken saved mapping is the same as none.
    }
    return autoMapColumns(headers, samplesBelow(data, headerRow));
};

export function ImportWizard() {
    const [step, setStep] = useState<ImportStep>('upload');
    const [loaded, setLoaded] = useState<LoadedImport | null>(null);
    const [csv, setCsv] = useState<CsvState | null>(null);
    const [csvRows, setCsvRows] = useState<ImportRow[]>([]);
    const [results, setResults] = useState<CommitResult[]>([]);
    const [isReading, setIsReading] = useState(false);
    const [readError, setReadError] = useState<string | null>(null);

    const customers = useGetCustomers();
    const ownFirm = useMemo(() => {
        const firm = customers.data?.find((customer) => customer.isOwnFirm);
        return firm ? { name: firm.name, vatNumber: firm.vatNumber } : null;
    }, [customers.data]);

    // Invoices are re-read once the own firm is known, so a file dropped
    // before customers load still tells sales from purchases.
    const rows = useMemo<ImportRow[]>(() => {
        if (!loaded) return [];
        if (loaded.format === 'csv') return csvRows;
        if (loaded.format === 'camt053') return loaded.rows;
        return invoiceRows(loaded.entries, ownFirm);
    }, [loaded, csvRows, ownFirm]);

    // Leaving mid-import loses the mapping and the review choices.
    const hasWork = step === 'map' || step === 'review';
    useEffect(() => {
        if (!hasWork) return;
        const warn = (event: BeforeUnloadEvent) => event.preventDefault();
        window.addEventListener('beforeunload', warn);
        return () => window.removeEventListener('beforeunload', warn);
    }, [hasWork]);

    const restart = () => {
        setStep('upload');
        setLoaded(null);
        setCsv(null);
        setCsvRows([]);
        setResults([]);
        setReadError(null);
    };

    const onFile = async (file: File) => {
        setIsReading(true);
        setReadError(null);
        try {
            const result = await readImportFile(file);
            setLoaded(result);
            if (result.format === 'csv') {
                const headerRow = findHeaderRow(result.data);
                setCsv({
                    headerRow,
                    mapping: initialMapping(result.data, headerRow),
                });
                setStep('map');
            } else {
                setStep('review');
            }
        } catch (error) {
            setReadError(
                error instanceof ImportFileError
                    ? error.message
                    : 'The file couldn’t be read. Check that it isn’t damaged.',
            );
        } finally {
            setIsReading(false);
        }
    };

    const continueFromMap = () => {
        if (loaded?.format !== 'csv' || !csv) return;
        const headers = loaded.data[csv.headerRow] ?? [];
        localStorage.setItem(
            MAPPING_STORAGE_PREFIX + mappingSignature(headers),
            JSON.stringify(csv.mapping),
        );
        setCsvRows(buildCsvRows(loaded.data, csv.headerRow, csv.mapping));
        setStep('review');
    };

    return (
        <div className="space-y-4 lg:space-y-6">
            <ImportSteps
                step={step}
                skipsMap={!!loaded && loaded.format !== 'csv'}
            />

            {step === 'upload' && (
                <UploadStep
                    onFile={onFile}
                    isReading={isReading}
                    error={readError}
                />
            )}

            {step === 'map' && loaded?.format === 'csv' && csv && (
                <MapStep
                    fileName={loaded.fileName}
                    data={loaded.data}
                    headerRow={csv.headerRow}
                    mapping={csv.mapping}
                    onHeaderRowChange={(headerRow) =>
                        setCsv({
                            headerRow,
                            mapping: initialMapping(loaded.data, headerRow),
                        })
                    }
                    onMappingChange={(mapping) =>
                        setCsv((current) =>
                            current ? { ...current, mapping } : current,
                        )
                    }
                    onBack={restart}
                    onContinue={continueFromMap}
                />
            )}

            {step === 'review' && loaded && (
                <ReviewStep
                    rows={rows}
                    fileName={loaded.fileName}
                    statementIban={
                        loaded.format === 'camt053' ? loaded.accountIban : null
                    }
                    invoiceEntries={
                        loaded.format === 'zip' || loaded.format === 'ubl'
                            ? loaded.entries
                            : undefined
                    }
                    onBack={() =>
                        loaded.format === 'csv' ? setStep('map') : restart()
                    }
                    onDone={(committed) => {
                        setResults(committed);
                        setStep('results');
                    }}
                />
            )}

            {step === 'results' && (
                <ResultsStep
                    rows={rows}
                    results={results}
                    onRestart={restart}
                />
            )}
        </div>
    );
}
