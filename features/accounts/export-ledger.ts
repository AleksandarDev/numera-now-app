/** What the ledger export needs from an entry; amounts in currency units. */
type ExportableLedgerEntry = {
    date: string | Date;
    payee?: string | null;
    customerName?: string | null;
    notes?: string | null;
    status?: string | null;
    counterAccount?: { name: string; code?: string | null } | null;
    debit: number;
    credit: number;
    balance: number;
};

export type ExportableLedger = {
    account: { name: string; code?: string | null };
    /** `yyyy-MM-dd`; null for all time. */
    from: string | null;
    to: string | null;
    openingBalance: number;
    entries: ExportableLedgerEntry[];
};

const HEADER = [
    'Date',
    'Description',
    'Notes',
    'Counter-account',
    'Status',
    'Debit',
    'Credit',
    'Balance',
];

const csvCell = (value: string) =>
    value.includes(',') || value.includes('"') || value.includes('\n')
        ? `"${value.replace(/"/g, '""')}"`
        : value;

const money = (value: number) => value.toFixed(2);
const optionalMoney = (value: number) => (value === 0 ? '' : money(value));
const accountLabel = (account: { name: string; code?: string | null }) =>
    account.code ? `${account.code} ${account.name}` : account.name;

/**
 * The ledger as CSV: a header, the balance carried into the period, then
 * each entry with its running balance.
 */
export function formatLedgerCsv(ledger: ExportableLedger): string {
    const rows = [
        [
            ledger.from ?? '',
            'Opening balance',
            '',
            '',
            '',
            '',
            '',
            money(ledger.openingBalance),
        ],
        ...ledger.entries.map((entry) => [
            new Date(entry.date).toISOString().split('T')[0],
            entry.customerName || entry.payee || '',
            entry.notes || '',
            entry.counterAccount ? accountLabel(entry.counterAccount) : '',
            entry.status ?? '',
            optionalMoney(entry.debit),
            optionalMoney(entry.credit),
            money(entry.balance),
        ]),
    ];

    return [HEADER, ...rows]
        .map((row) => row.map(csvCell).join(','))
        .join('\n');
}

const fileSafe = (value: string) =>
    value
        .normalize('NFKD')
        .replace(/\p{M}+/gu, '')
        .replace(/[^\w-]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .toLowerCase();

/** `ledger-1000-cash-2025-01-01-2025-12-31.csv` */
export function getLedgerFileName(ledger: ExportableLedger): string {
    const name = fileSafe(accountLabel(ledger.account)) || 'account';
    const period =
        ledger.from && ledger.to ? `-${ledger.from}-${ledger.to}` : '';
    return `ledger-${name}${period}.csv`;
}

/** Downloads the ledger as a CSV file. */
export function downloadLedgerCsv(ledger: ExportableLedger) {
    // The byte-order mark makes Excel read the CSV as UTF-8.
    const blob = new Blob([`\uFEFF${formatLedgerCsv(ledger)}`], {
        type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = getLedgerFileName(ledger);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
}
