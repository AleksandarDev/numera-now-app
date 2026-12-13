type ExportableTransaction = {
    date: string | Date;
    payee?: string | null;
    payeeCustomerName?: string | null;
    /** In currency units. */
    amount: number;
    status?: string | null;
    account?: string | null;
    creditAccount?: string | null;
    debitAccount?: string | null;
    notes?: string | null;
    splitSummary?: { status: string } | null;
};

export type TransactionExportFormat = 'csv' | 'md';

const toRow = (transaction: ExportableTransaction) => ({
    date: new Date(transaction.date).toISOString().split('T')[0],
    payee: transaction.payeeCustomerName || transaction.payee || '',
    amount: transaction.amount.toFixed(2),
    status: transaction.splitSummary?.status ?? transaction.status ?? '',
    account:
        transaction.account ||
        transaction.creditAccount ||
        transaction.debitAccount ||
        '',
    notes: transaction.notes || '',
});

const csvCell = (value: string) =>
    value.includes(',') || value.includes('"') || value.includes('\n')
        ? `"${value.replace(/"/g, '""')}"`
        : value;

/** The file's text: CSV with a header row, or a Markdown table. */
export function formatTransactionsExport(
    transactions: ExportableTransaction[],
    format: TransactionExportFormat,
) {
    const rows = transactions.map(toRow);
    if (format === 'csv') {
        return [
            'Date,Payee,Amount,Status,Account,Notes',
            ...rows.map((row) =>
                [
                    row.date,
                    row.payee,
                    row.amount,
                    row.status,
                    row.account,
                    row.notes,
                ]
                    .map(csvCell)
                    .join(','),
            ),
        ].join('\n');
    }
    return [
        '| Date | Payee | Amount | Status | Account | Notes |',
        '|---|---|---:|---|---|---|',
        ...rows.map(
            (row) =>
                `| ${row.date} | ${row.payee || '-'} | ${row.amount} | ${row.status} | ${row.account || '-'} | ${row.notes || '-'} |`,
        ),
    ].join('\n');
}

/** Downloads the transactions as a CSV or Markdown file. */
export function downloadTransactionsExport(
    transactions: ExportableTransaction[],
    format: TransactionExportFormat,
) {
    const content = formatTransactionsExport(transactions, format);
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
