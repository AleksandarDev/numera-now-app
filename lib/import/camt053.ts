/**
 * ISO 20022 CAMT.053 bank statements (`BkToCstmrStmt`) → `ImportRow`s.
 *
 * Covers the versions banks send today (camt.053.001.02 to .001.13): booked
 * entries only, one row per entry, or one per transaction when a batch entry
 * lists its transactions with their own amounts. The counterparty is the
 * debtor for money in and the creditor for money out.
 */

import { XMLParser } from 'fast-xml-parser';
import { looksLikeIban, normalizeIban } from './csv.ts';
import { parseImportDate, toMiliunits } from './parse-values.ts';
import type { ImportRow } from './types.ts';

type XmlNode = Record<string, unknown>;

const ARRAY_ELEMENTS = new Set(['Stmt', 'Ntry', 'NtryDtls', 'TxDtls', 'Ustrd']);

const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '@_',
    removeNSPrefix: true,
    // Keep every value as text: IBANs, references and amounts must not be
    // turned into numbers.
    parseTagValue: false,
    parseAttributeValue: false,
    trimValues: true,
    isArray: (name) => ARRAY_ELEMENTS.has(name),
});

const asNode = (value: unknown): XmlNode | undefined =>
    value && typeof value === 'object' && !Array.isArray(value)
        ? (value as XmlNode)
        : undefined;

const asArray = (value: unknown): unknown[] =>
    Array.isArray(value) ? value : value === undefined ? [] : [value];

/** Walks a path of element names; returns undefined if any step is missing. */
const at = (node: unknown, ...path: string[]): unknown => {
    let current: unknown = node;
    for (const key of path) {
        const value = asNode(current)?.[key];
        // Elements parsed as arrays: follow the first one.
        current = Array.isArray(value) ? value[0] : value;
        if (current === undefined) return undefined;
    }
    return current;
};

const text = (value: unknown): string | null => {
    if (typeof value === 'string') return value.trim() || null;
    if (typeof value === 'number') return String(value);
    const node = asNode(value);
    if (node && typeof node['#text'] === 'string') {
        return (node['#text'] as string).trim() || null;
    }
    return null;
};

const firstText = (node: unknown, paths: string[][]) => {
    for (const path of paths) {
        const value = text(at(node, ...path));
        if (value) return value;
    }
    return null;
};

/** `Amt` with its `Ccy` attribute → decimal amount and currency. */
const readAmount = (value: unknown) => {
    const amount = text(value);
    if (!amount) return null;
    const parsed = Number.parseFloat(amount);
    if (!Number.isFinite(parsed)) return null;
    const currency = asNode(value)?.['@_Ccy'];
    return {
        value: parsed,
        currency: typeof currency === 'string' ? currency : null,
    };
};

/** `Dt` or `DtTm` inside a date choice element → `yyyy-MM-dd`. */
const readDate = (value: unknown) =>
    parseImportDate(firstText(value, [['Dt'], ['DtTm']]) ?? text(value), 'ymd');

/** Booked, unless the status says pending or informational. */
const isBooked = (entry: unknown) => {
    const status = firstText(entry, [['Sts', 'Cd'], ['Sts', 'Prtry'], ['Sts']]);
    return !status || status.toUpperCase() === 'BOOK';
};

const partyName = (party: unknown) => firstText(party, [['Pty', 'Nm'], ['Nm']]);

const accountIban = (account: unknown) => {
    const iban = firstText(account, [['Id', 'IBAN']]);
    if (iban && looksLikeIban(iban)) return normalizeIban(iban);
    return null;
};

const remittance = (node: unknown) => {
    const unstructured = asArray(asNode(at(node, 'RmtInf'))?.Ustrd)
        .map(text)
        .filter(Boolean);
    if (unstructured.length > 0) return unstructured.join(' ');
    return firstText(node, [
        ['RmtInf', 'Strd', 'CdtrRefInf', 'Ref'],
        ['AddtlTxInf'],
    ]);
};

export type Camt053Statement = {
    rows: ImportRow[];
    /** The statement's own account, when it names one. */
    accountIban: string | null;
    currency: string | null;
    /** Problems with the file as a whole; row problems are on the rows. */
    errors: string[];
};

export const isCamt053 = (xml: string) => /BkToCstmrStmt/.test(xml);

export function parseCamt053(xml: string, fileName?: string): Camt053Statement {
    let document: XmlNode | undefined;
    try {
        document = asNode(parser.parse(xml));
    } catch {
        return {
            rows: [],
            accountIban: null,
            currency: null,
            errors: ['This file isn’t valid XML.'],
        };
    }

    const statementsRoot = at(document, 'Document', 'BkToCstmrStmt');
    if (!statementsRoot) {
        return {
            rows: [],
            accountIban: null,
            currency: null,
            errors: ['This isn’t a CAMT.053 bank statement.'],
        };
    }

    const statements = asArray(asNode(statementsRoot)?.Stmt);
    const rows: ImportRow[] = [];
    let accountIbanValue: string | null = null;
    let currency: string | null = null;

    statements.forEach((statement, statementIndex) => {
        accountIbanValue ??= accountIban(at(statement, 'Acct'));
        currency ??= firstText(statement, [['Acct', 'Ccy']]);

        asArray(asNode(statement)?.Ntry).forEach((entry, entryIndex) => {
            if (!isBooked(entry)) return;

            const isCredit =
                firstText(entry, [['CdtDbtInd']])?.toUpperCase() === 'CRDT';
            const date =
                readDate(at(entry, 'BookgDt')) ?? readDate(at(entry, 'ValDt'));
            const entryRef = firstText(entry, [['AcctSvcrRef'], ['NtryRef']]);
            const entryInfo = firstText(entry, [['AddtlNtryInf']]);

            const transactions = asArray(asNode(at(entry, 'NtryDtls'))?.TxDtls);
            const parts =
                transactions.length > 1 &&
                transactions.every((tx) =>
                    readAmount(
                        at(tx, 'Amt') ?? at(tx, 'AmtDtls', 'TxAmt', 'Amt'),
                    ),
                )
                    ? transactions
                    : [transactions[0]];

            parts.forEach((tx, partIndex) => {
                const amountValue =
                    parts.length > 1
                        ? readAmount(
                              at(tx, 'Amt') ??
                                  at(tx, 'AmtDtls', 'TxAmt', 'Amt'),
                          )
                        : readAmount(at(entry, 'Amt'));
                const counterparty = isCredit
                    ? at(tx, 'RltdPties', 'Dbtr')
                    : at(tx, 'RltdPties', 'Cdtr');
                const counterpartyAccount = isCredit
                    ? at(tx, 'RltdPties', 'DbtrAcct')
                    : at(tx, 'RltdPties', 'CdtrAcct');

                const errors: string[] = [];
                if (!date) errors.push('No booking date.');
                if (!amountValue) errors.push('No amount.');

                const amount = amountValue
                    ? toMiliunits(
                          isCredit
                              ? Math.abs(amountValue.value)
                              : -Math.abs(amountValue.value),
                      )
                    : null;

                rows.push({
                    key: `camt-${statementIndex}-${entryIndex}-${partIndex}`,
                    date,
                    amount,
                    payee: partyName(counterparty),
                    payeeIban: accountIban(counterpartyAccount),
                    notes: remittance(tx) ?? entryInfo,
                    externalRef:
                        firstText(tx, [
                            ['Refs', 'AcctSvcrRef'],
                            ['Refs', 'EndToEndId'],
                        ])?.replace(/^NOTPROVIDED$/i, '') || entryRef,
                    errors,
                    source: { fileName },
                });
            });
        });
    });

    return { rows, accountIban: accountIbanValue, currency, errors: [] };
}
