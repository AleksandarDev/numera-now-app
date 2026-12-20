import assert from 'node:assert/strict';
import { test } from 'node:test';

import { parseCamt053 } from '../lib/import/camt053.ts';
import { detectImportFormat } from '../lib/import/detect.ts';

// camt.053.001.02: status as text, parties directly under Dbtr/Cdtr.
const CAMT_V2 = `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.02">
  <BkToCstmrStmt>
    <GrpHdr><MsgId>1</MsgId></GrpHdr>
    <Stmt>
      <Acct><Id><IBAN>HR1210010051863000160</IBAN></Id><Ccy>EUR</Ccy></Acct>
      <Ntry>
        <Amt Ccy="EUR">1250.00</Amt>
        <CdtDbtInd>CRDT</CdtDbtInd>
        <Sts>BOOK</Sts>
        <BookgDt><Dt>2026-03-06</Dt></BookgDt>
        <ValDt><Dt>2026-03-07</Dt></ValDt>
        <AcctSvcrRef>REF-1</AcctSvcrRef>
        <NtryDtls><TxDtls>
          <Refs><EndToEndId>NOTPROVIDED</EndToEndId></Refs>
          <RltdPties>
            <Dbtr><Nm>Kupac d.o.o.</Nm></Dbtr>
            <DbtrAcct><Id><IBAN>HR2923400091110000001</IBAN></Id></DbtrAcct>
          </RltdPties>
          <RmtInf><Ustrd>Racun 12</Ustrd><Ustrd>ozujak</Ustrd></RmtInf>
        </TxDtls></NtryDtls>
      </Ntry>
      <Ntry>
        <Amt Ccy="EUR">20.00</Amt>
        <CdtDbtInd>DBIT</CdtDbtInd>
        <Sts>BOOK</Sts>
        <BookgDt><Dt>2026-03-05</Dt></BookgDt>
        <NtryDtls><TxDtls>
          <Refs><AcctSvcrRef>TX-2</AcctSvcrRef></Refs>
          <RltdPties>
            <Cdtr><Nm>Vercel Inc.</Nm></Cdtr>
            <CdtrAcct><Id><Othr><Id>123</Id></Othr></Id></CdtrAcct>
          </RltdPties>
        </TxDtls></NtryDtls>
        <AddtlNtryInf>Card payment</AddtlNtryInf>
      </Ntry>
      <Ntry>
        <Amt Ccy="EUR">5.00</Amt>
        <CdtDbtInd>DBIT</CdtDbtInd>
        <Sts>PDNG</Sts>
        <BookgDt><Dt>2026-03-08</Dt></BookgDt>
      </Ntry>
    </Stmt>
  </BkToCstmrStmt>
</Document>`;

// camt.053.001.08: status as a code, parties under Pty, a batch entry.
const CAMT_V8 = `<?xml version="1.0"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.08">
  <BkToCstmrStmt>
    <Stmt>
      <Ntry>
        <Amt Ccy="EUR">30.00</Amt>
        <CdtDbtInd>DBIT</CdtDbtInd>
        <Sts><Cd>BOOK</Cd></Sts>
        <BookgDt><DtTm>2026-04-01T09:15:00</DtTm></BookgDt>
        <NtryDtls>
          <TxDtls>
            <Amt Ccy="EUR">10.00</Amt>
            <RltdPties><Cdtr><Pty><Nm>Alpha</Nm></Pty></Cdtr></RltdPties>
          </TxDtls>
          <TxDtls>
            <AmtDtls><TxAmt><Amt Ccy="EUR">20.00</Amt></TxAmt></AmtDtls>
            <RltdPties><Cdtr><Pty><Nm>Beta</Nm></Pty></Cdtr></RltdPties>
          </TxDtls>
        </NtryDtls>
      </Ntry>
    </Stmt>
  </BkToCstmrStmt>
</Document>`;

test('parseCamt053 reads booked entries with direction and counterparty', () => {
    const statement = parseCamt053(CAMT_V2, 'march.xml');
    assert.deepEqual(statement.errors, []);
    assert.equal(statement.accountIban, 'HR1210010051863000160');
    assert.equal(statement.currency, 'EUR');
    assert.equal(statement.rows.length, 2, 'the pending entry is skipped');

    const [incoming, outgoing] = statement.rows;
    assert.equal(incoming.date, '2026-03-06');
    assert.equal(incoming.amount, 1250000);
    assert.equal(incoming.payee, 'Kupac d.o.o.');
    assert.equal(incoming.payeeIban, 'HR2923400091110000001');
    assert.equal(incoming.notes, 'Racun 12 ozujak');
    assert.equal(incoming.externalRef, 'REF-1', 'NOTPROVIDED falls back');

    assert.equal(outgoing.amount, -20000);
    assert.equal(outgoing.payee, 'Vercel Inc.');
    assert.equal(outgoing.payeeIban, null, 'non-IBAN accounts are dropped');
    assert.equal(outgoing.notes, 'Card payment');
    assert.equal(outgoing.externalRef, 'TX-2');
});

test('parseCamt053 splits batch entries that list their own amounts', () => {
    const statement = parseCamt053(CAMT_V8);
    assert.deepEqual(
        statement.rows.map((row) => [row.date, row.amount, row.payee]),
        [
            ['2026-04-01', -10000, 'Alpha'],
            ['2026-04-01', -20000, 'Beta'],
        ],
    );
});

test('parseCamt053 reports files that are not statements', () => {
    assert.deepEqual(parseCamt053('<Invoice/>').errors, [
        'This isn’t a CAMT.053 bank statement.',
    ]);
    assert.equal(parseCamt053('<a><b></a>').rows.length, 0);
});

test('detectImportFormat picks the importer from extension and content', () => {
    assert.deepEqual(detectImportFormat('x.csv', ''), { format: 'csv' });
    assert.deepEqual(detectImportFormat('x.TXT', ''), { format: 'csv' });
    assert.deepEqual(detectImportFormat('x.zip', ''), { format: 'zip' });
    assert.deepEqual(detectImportFormat('s.xml', CAMT_V2), {
        format: 'camt053',
    });
    assert.deepEqual(
        detectImportFormat(
            'i.xml',
            '<?xml version="1.0"?><Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2">',
        ),
        { format: 'ubl' },
    );
    assert.deepEqual(
        detectImportFormat('i.xml', '<sh:StandardBusinessDocument>'),
        { format: 'ubl' },
    );
    assert.equal(
        detectImportFormat('r.xml', '<BkToCstmrAcctRpt>').format,
        null,
    );
    assert.equal(detectImportFormat('photo.png', '').format, null);
});
