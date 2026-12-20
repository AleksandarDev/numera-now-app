'use client';

import { ArrowLeft, ArrowRight, CircleAlert } from 'lucide-react';
import { useId, useMemo } from 'react';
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
    buildCsvRows,
    type ColumnMapping,
    IMPORT_FIELD_LABELS,
    IMPORT_FIELDS,
    type ImportField,
    validateMapping,
} from '@/lib/import/csv';
import { isImportableRow } from '@/lib/import/types';

const IGNORE = 'ignore';
const HEADER_CHOICES = 10;

const isFilled = (row: string[]) => row.some((cell) => cell?.trim());

export function MapStep({
    fileName,
    data,
    headerRow,
    mapping,
    onHeaderRowChange,
    onMappingChange,
    onBack,
    onContinue,
}: {
    fileName: string;
    data: string[][];
    headerRow: number;
    mapping: ColumnMapping;
    onHeaderRowChange: (index: number) => void;
    onMappingChange: (mapping: ColumnMapping) => void;
    onBack: () => void;
    onContinue: () => void;
}) {
    const headerRowId = useId();
    const headers = data[headerRow] ?? [];
    const samples = useMemo(
        () =>
            data
                .slice(headerRow + 1)
                .filter(isFilled)
                .slice(0, 3),
        [data, headerRow],
    );
    const problems = validateMapping(mapping);
    const preview = useMemo(() => {
        if (problems.length > 0) return null;
        const rows = buildCsvRows(data, headerRow, mapping);
        const readable = rows.filter(isImportableRow).length;
        return { total: rows.length, readable };
    }, [data, headerRow, mapping, problems.length]);

    const setField = (column: number, field: ImportField | null) => {
        const next = [...mapping];
        next[column] = field;
        onMappingChange(next);
    };

    const headerChoices = data
        .slice(0, HEADER_CHOICES)
        .map((row, index) => ({ row, index }))
        .filter(({ row }) => isFilled(row));

    return (
        <div className="space-y-4">
            <Card>
                <CardContent className="space-y-4 p-4 sm:p-6">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                        <div className="space-y-1">
                            <h2 className="font-medium">
                                Which column is which?
                            </h2>
                            <p className="text-sm text-muted-foreground">
                                We matched the columns of {fileName} by their
                                names and values. Check them, and set any we
                                missed.
                            </p>
                        </div>
                        <div className="space-y-1 sm:w-72">
                            <label
                                htmlFor={headerRowId}
                                className="text-sm font-medium"
                            >
                                Header row
                            </label>
                            <Select
                                value={String(headerRow)}
                                onValueChange={(value) =>
                                    value && onHeaderRowChange(Number(value))
                                }
                            >
                                <SelectTrigger id={headerRowId}>
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    {headerChoices.map(({ row, index }) => (
                                        <SelectItem
                                            key={index}
                                            value={String(index)}
                                        >
                                            <span className="truncate">
                                                Row {index + 1}:{' '}
                                                {row
                                                    .filter((cell) =>
                                                        cell?.trim(),
                                                    )
                                                    .slice(0, 3)
                                                    .join(' · ')}
                                            </span>
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>
                    </div>

                    <div className="divide-y rounded-md border">
                        <div className="hidden gap-4 bg-muted/50 px-4 py-2 text-xs font-medium text-muted-foreground md:grid md:grid-cols-[minmax(0,1fr)_14rem_minmax(0,2fr)]">
                            <span>Column in the file</span>
                            <span>Imports as</span>
                            <span>First values</span>
                        </div>
                        {headers.map((header, column) => {
                            const label =
                                header?.trim() || `Column ${column + 1}`;
                            const values = samples
                                .map((row) => row[column]?.trim())
                                .filter(Boolean);
                            return (
                                <div
                                    // Columns have no id; their position is
                                    // what the mapping refers to.
                                    // biome-ignore lint/suspicious/noArrayIndexKey: see above
                                    key={column}
                                    className="grid gap-2 px-4 py-3 md:grid-cols-[minmax(0,1fr)_14rem_minmax(0,2fr)] md:items-center md:gap-4"
                                >
                                    <span className="truncate font-medium">
                                        {label}
                                    </span>
                                    <Select
                                        value={mapping[column] ?? IGNORE}
                                        onValueChange={(value) =>
                                            setField(
                                                column,
                                                !value || value === IGNORE
                                                    ? null
                                                    : (value as ImportField),
                                            )
                                        }
                                    >
                                        <SelectTrigger
                                            aria-label={`Import "${label}" as`}
                                            className={
                                                mapping[column]
                                                    ? undefined
                                                    : 'text-muted-foreground'
                                            }
                                        >
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value={IGNORE}>
                                                Don’t import
                                            </SelectItem>
                                            {IMPORT_FIELDS.map((field) => (
                                                <SelectItem
                                                    key={field}
                                                    value={field}
                                                >
                                                    {IMPORT_FIELD_LABELS[field]}
                                                </SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                    <span className="truncate text-sm text-muted-foreground">
                                        {values.length > 0
                                            ? values.join(' · ')
                                            : 'Empty'}
                                    </span>
                                </div>
                            );
                        })}
                    </div>

                    {problems.length > 0 ? (
                        <ul
                            className="space-y-1 text-sm text-destructive"
                            aria-live="polite"
                        >
                            {problems.map((problem) => (
                                <li
                                    key={problem}
                                    className="flex items-center gap-2"
                                >
                                    <CircleAlert
                                        aria-hidden="true"
                                        className="size-4 shrink-0"
                                    />
                                    {problem}
                                </li>
                            ))}
                        </ul>
                    ) : (
                        preview && (
                            <p
                                className="text-sm text-muted-foreground"
                                aria-live="polite"
                            >
                                {preview.readable} of {preview.total} rows can
                                be read.
                                {preview.readable < preview.total &&
                                    ' The others are listed with their problem in the review.'}
                            </p>
                        )
                    )}
                </CardContent>
            </Card>

            <div className="flex justify-between gap-2">
                <Button variant="ghost" onClick={onBack}>
                    <ArrowLeft aria-hidden="true" className="mr-2 size-4" />
                    Choose another file
                </Button>
                <Button
                    onClick={onContinue}
                    disabled={!preview || preview.readable === 0}
                >
                    Review rows
                    <ArrowRight aria-hidden="true" className="ml-2 size-4" />
                </Button>
            </div>
        </div>
    );
}
