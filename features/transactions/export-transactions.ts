import {
    type ExportableTransaction,
    formatTransactionsExport,
    type TransactionExportFormat,
} from '@/lib/export-transactions';

/** Downloads these transactions as a CSV or Markdown file. */
export const downloadTransactionsExport = (
    transactions: ExportableTransaction[],
    format: TransactionExportFormat,
) => downloadExportFile(formatTransactionsExport(transactions, format), format);

/** Downloads an export's text as a CSV or Markdown file. */
export function downloadExportFile(
    content: string,
    format: TransactionExportFormat,
) {
    // The byte-order mark makes Excel read the CSV as UTF-8.
    const blob =
        format === 'csv'
            ? new Blob([`﻿${content}`], {
                  type: 'text/csv;charset=utf-8;',
              })
            : new Blob([content], { type: 'text/markdown;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `transactions-export-${new Date().toISOString().split('T')[0]}.${format}`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
}
