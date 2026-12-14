import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { registerHooks } from 'node:module';
import { after, before, test } from 'node:test';
import { BlockBlobClient } from '@azure/storage-blob';
import { PGlite } from '@electric-sql/pglite';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { Hono } from 'hono';
import { createMcpFinanceCall } from '../lib/mcp/finance-tool-dispatcher.ts';
import { createNumeraMcpServer } from '../lib/mcp/server.ts';

const pg = new PGlite();
const db = drizzle(pg);
// Neon batches these raw statements transactionally. Run the same statements on PGlite.
db.batch = (statements) =>
    db.transaction(async (tx) => {
        const results = [];
        for (const statement of statements)
            results.push(await tx.execute(statement.getSQL()));
        return results;
    });
const client = new Client({ name: 'fixture', version: '1' });
const user = {
    userId: 'u',
    source: 'mcp',
    authInfo: { scopes: ['numera:read', 'numera:manage', 'numera:files:read'] },
};
const routes = new Hono();
const serverOptions = {
    callFinance: createMcpFinanceCall(user, (r) => routes.fetch(r)),
};
const year = new Date().getUTCFullYear();
let server;
const hooks = registerHooks({
    resolve(s, c, next) {
        if (s.endsWith('/db/drizzle') || s.endsWith('/db/drizzle.ts'))
            return {
                shortCircuit: true,
                url: 'data:text/javascript,export const db=globalThis.fixtureDb',
            };
        if (s.startsWith('@/'))
            return {
                shortCircuit: true,
                url: new URL(`../${s.slice(2)}.ts`, import.meta.url).href,
            };
        return next(s, c);
    },
});
before(async () => {
    globalThis.fixtureDb = db;
    process.env.ENCRYPTION_KEY = '21'.repeat(32);
    process.env.AZURE_STORAGE_ACCOUNT_NAME = 'test';
    process.env.AZURE_STORAGE_ACCOUNT_KEY = Buffer.alloc(32, 1).toString(
        'base64',
    );
    process.env.AZURE_STORAGE_CONTAINER_NAME = 'fixture';
    await migrate(db, { migrationsFolder: './drizzle' });
    await pg.exec(`
    insert into accounts(id,name,user_id) values ('a','One','u'),('b','Two','v');
    insert into customers(id,name,user_id,is_own_firm,avatar_image) values ('c','ACME','u',true,'data:fixture'),('cx','Other','v',false,null);
    insert into transactions(id,date,account_id,status,amount,deleted_at,split_group_id,payee_customer_id) values
     ('old','${year - 1}-06-30','a','reconciled',4950,null,null,'c'),
     ('new','${year}-01-01','a','pending',4990,null,'group',null),
     ('other','${year}-01-01','a','pending',4990,null,null,null),
     ('sibling','${year}-01-01','a','pending',4990,null,'group',null),
     ('foreign','${year}-01-01','b','pending',4990,null,'group',null),
     ('deleted','${year}-01-01','a','pending',4990,'${year}-01-01',null,null);
    insert into document_types(id,user_id,name) values ('invoice','u','Invoice'),('otherType','v','Receipt');
    insert into documents(id,file_name,file_size,mime_type,document_type_id,transaction_id,uploaded_by,uploaded_at,storage_path)
     select 'd'||i, i||'.pdf', 128,'application/pdf','invoice',case when i=1 then 'old' else null end,'u',timestamp '2026-12-14 16:00:00','fake/'||i from generate_series(1,217) as i;
    insert into document_transaction_links(id,document_id,transaction_id) values ('l1','d1','other'),('l2','d1','new'),('l3','d1','foreign');
    `);
    const { defaultMcpReadServices } = await import(
        '../lib/mcp/default-services.ts'
    );
    const { bookkeepingServices } = await import(
        '../lib/services/mcp-bookkeeping.ts'
    );
    routes.route(
        '/api/documents',
        (await import('../app/api/[[...route]]/documentsRoutes.ts')).default,
    );
    routes.route(
        '/api/document-types',
        (await import('../app/api/[[...route]]/documentTypesRoutes.ts'))
            .default,
    );
    routes.route(
        '/api/transactions',
        (await import('../app/api/[[...route]]/transactionsRoutes.ts')).default,
    );
    routes.route(
        '/api/reports',
        (await import('../app/api/[[...route]]/reportsRoutes.ts')).default,
    );
    server = createNumeraMcpServer(user, {
        ...serverOptions,
        readServices: defaultMcpReadServices,
        bookkeeping: bookkeepingServices,
    });
    const [c, s] = InMemoryTransport.createLinkedPair();
    await server.connect(s);
    await client.connect(c);
});
after(async () => {
    await client.close();
    await server?.close();
    hooks.deregister();
    delete globalThis.fixtureDb;
    await pg.close();
});
const invoke = (name, args) =>
    client.callTool({ name: `numera_${name}`, arguments: args });
async function call(name, args = {}) {
    const result = await invoke(name, args);
    assert.ok(!result.isError, result.content[0].text);
    return result.structuredContent;
}
test('lookups ignore year and exclude deleted and inaccessible records', async () => {
    assert.equal(
        (await call('get_transaction', { id: 'old' })).data.amount,
        4950,
    );
    for (const id of ['foreign', 'deleted', 'missing'])
        assert.equal((await call('get_transaction', { id })).found, false);
    assert.ok(
        (await call('get_transaction', { id: 'deleted', deleted: 'only' }))
            .found,
    );
    assert.equal((await call('whoami')).accountLabel, 'ACME');
});
test('all pages contain distinct documents with stable tied timestamps, full links and no private paths', async () => {
    const docs = (args) => call('list_documents', args);
    assert.equal((await docs({})).data.length, 50);
    for (const limit of [2, 50, 100]) {
        const rows = [];
        let offset = 0;
        do {
            const page = await docs({ limit, offset });
            if (page.hasMore) assert.equal(page.data.length, limit);
            rows.push(...page.data);
            offset = page.nextOffset;
            assert.ok(rows.length <= 217);
        } while (offset !== null);
        assert.equal(new Set(rows.map((d) => d.id)).size, 217);
        const first = rows[0];
        assert.equal(first.transactionId, 'old');
        assert.deepEqual(first.transactionIds, ['new', 'old', 'other']);
        assert.deepEqual(first.inheritedTransactionIds, ['sibling']);
        assert.equal(first.storagePath, undefined);
        assert.equal(first.downloadUrl, undefined);
        assert.deepEqual(
            first,
            (await call('get_document', { id: 'd1' })).data,
        );
    }
});
test('document filters combine, validate UTC ranges and include split links only on request', async () => {
    const ids = async (args) =>
        (await call('list_documents', args)).data.map((d) => d.id);
    assert.deepEqual(await ids({ transactionId: 'old', to: '2026-12-14' }), [
        'd1',
    ]);
    assert.deepEqual(
        await ids({ transactionIds: ['other', 'old'], payeeCustomerId: 'c' }),
        ['d1'],
    );
    assert.deepEqual(await ids({ transactionId: 'foreign' }), []);
    assert.deepEqual(await ids({ transactionId: 'sibling' }), []);
    assert.deepEqual(
        await ids({ transactionId: 'sibling', includeSplitGroup: true }),
        ['d1'],
    );
    assert.deepEqual(
        await ids({ documentIds: ['d1', 'd2'], fileName: '1.PDF' }),
        ['d1'],
    );
    assert.deepEqual(await ids({ to: '2026-12-14T15:59:59Z' }), []);
    for (const args of [
        { bogus: true },
        { transactionIds: [] },
        { to: '2026-02-31' },
        { from: '2026-01-02', to: '2026-01-01' },
        { transactionId: 'old', unattached: true },
    ]) {
        assert.equal((await invoke('list_documents', args)).isError, true);
    }
});
const query = async (sql) => (await pg.query(sql)).rows;
test('customers have compact profiles, fill-only edits, field evidence, and no silent overwrite', async () => {
    const [row] = (
        await call('list_customers', {
            incompleteOnly: true,
            optionalFields: ['website'],
        })
    ).data;
    assert.equal(row.avatarImage, undefined);
    assert.deepEqual(row.missingOptionalFields, ['website']);
    assert.ok(row.missingRequiredFields.includes('address'));
    assert.equal(
        (await call('get_customer', { id: 'c', includeAvatar: true })).data
            .avatarImage,
        'data:fixture',
    );
    const items = [
        { id: 'c', changes: { country: 'HR' }, evidence: { country: 'd1' } },
        { id: 'cx', changes: { name: 'Hidden' } },
    ];
    const fill = (args) => call('bulk_update_customers', args);
    assert.equal((await fill({ items })).data[0].status, 'preview');
    assert.equal(
        (await query("select country from customers where id='c'"))[0].country,
        null,
    );
    assert.deepEqual(
        await query("select * from audit_events where resource_id='c'"),
        [],
    );
    const receipt = await fill({ items, preview: false });
    assert.deepEqual(
        receipt.data.map((row) => row.status),
        ['changed', 'not_found'],
    );
    assert.ok(!receipt.data[0].missingRequiredFields.includes('country'));
    assert.equal(
        (await fill({ items, preview: false })).data[0].status,
        'unchanged',
    );
    const conflict = {
        id: 'c',
        changes: { country: 'DE', address: 'Skipped' },
    };
    assert.equal(
        (await fill({ items: [conflict], preview: false })).data[0].status,
        'conflict',
    );
    assert.equal(
        (
            await fill({
                items: [{ ...conflict, legalEntities: ['One', 'Two'] }],
                preview: false,
            })
        ).data[0].status,
        'review',
    );
    assert.equal(
        (await invoke('bulk_update_customers', { items: [conflict, conflict] }))
            .isError,
        true,
    );
    const [saved] = await query(
        "select country,address from customers where id='c'",
    );
    assert.deepEqual(saved, { country: 'HR', address: null });
    const events = await query(
        "select source_metadata from audit_events where resource_id='c'",
    );
    assert.equal(events.length, 1);
    assert.equal(events[0].source_metadata.evidence.country, 'd1');
    assert.equal(events[0].source_metadata.source, 'mcp');
});

test('document type creation and guarded reclassification are scoped, idempotent and audited', async () => {
    const name = 'Credit Note';
    const result = await call('create_document_type', { name });
    const id = result.data.id;
    assert.equal(result.created, true);
    assert.equal((await call('create_document_type', { name })).data.id, id);
    const items = [
        {
            documentId: 'd2',
            expectedTransactionIds: [],
            expectedDocumentTypeId: 'invoice',
        },
        {
            documentId: 'd1',
            expectedTransactionIds: ['new'],
            expectedDocumentTypeId: 'invoice',
        },
        {
            documentId: 'd3',
            expectedTransactionIds: [],
            expectedDocumentTypeId: 'changed',
        },
    ];
    const change = (opts) =>
        call('bulk_update_document_type', {
            documentTypeId: id,
            items,
            ...opts,
        });
    const preview = await change({});
    assert.deepEqual(
        preview.data.map((row) => row.status),
        ['preview', 'conflict', 'conflict'],
    );
    assert.equal(
        (await call('get_document', { id: 'd2' })).data.documentTypeId,
        'invoice',
    );
    assert.equal(
        (await change({ documentTypeId: 'otherType', preview: false })).data[0]
            .status,
        'not_found',
    );
    const applied = await change({ preview: false });
    assert.deepEqual(
        applied.data.map((row) => row.status),
        ['changed', 'conflict', 'conflict'],
    );
    assert.equal(
        (await change({ preview: false })).data[0].status,
        'unchanged',
    );
    const [doc] = (await call('list_documents', { documentTypeId: id })).data;
    assert.equal(doc.id, 'd2');
    assert.equal(
        (await query("select * from audit_events where resource_id='d2'"))
            .length,
        1,
    );
    assert.equal((await query('select * from settings')).length, 0);
    assert.equal(
        (
            await query(
                "select * from audit_events where resource_type='document_type' and source_metadata->>'source'='mcp'",
            )
        ).length,
        1,
    );
});

test('direct uploads verify bytes by version, handle partial failure and preserve retries', async (t) => {
    let bytes = Buffer.from('%PDF-1.7 synthetic');
    let reads = 0;
    let version = 'one';
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    t.mock.method(BlockBlobClient.prototype, 'getProperties', async () => ({
        blobType: 'BlockBlob',
        contentLength: bytes.length,
        contentType: 'application/pdf',
        etag: version,
    }));
    t.mock.method(
        BlockBlobClient.prototype,
        'downloadToBuffer',
        async (start, length, options) => {
            assert.equal(start, 0);
            assert.equal(length, bytes.length);
            assert.equal(options.conditions.ifMatch, version);
            reads++;
            return bytes;
        },
    );
    const file = {
        fileName: 'invoice.pdf',
        fileSize: bytes.length,
        mimeType: 'application/pdf',
        documentTypeId: 'invoice',
        transactionId: 'old',
        idempotencyKey: 'ref',
        sha256,
    };
    const prepare = async (items) =>
        (await call('prepare_document_uploads', { items })).data;
    const complete = async (items) =>
        (await call('complete_document_uploads', { items })).data;
    const first = await prepare([
        file,
        { ...file, idempotencyKey: 'b', sha256: '0'.repeat(64) },
        { ...file, idempotencyKey: 'c', transactionId: 'foreign' },
    ]);
    assert.deepEqual(
        first.map((row) => row.status),
        [201, 201, 404],
    );
    assert.equal(first[0].data.requiredHeaders['If-None-Match'], '*');
    assert.equal(
        (await prepare([{ ...file, fileName: 'other.pdf' }]))[0].status,
        409,
    );
    const [retry] = await prepare([file]);
    assert.equal(
        new URL(first[0].data.uploadUrl).pathname,
        new URL(retry.data.uploadUrl).pathname,
    );
    const done = await complete(
        first.slice(0, 2).map((row) => ({ uploadId: row.data.uploadId })),
    );
    assert.deepEqual(
        done.map((row) => row.status),
        [201, 422],
    );
    const doc = done[0].data;
    assert.equal(doc.sha256, sha256);
    assert.equal(doc.blobEtag, 'one');
    assert.equal(doc.storagePath, undefined);
    assert.equal(doc.transactionId, 'old');
    assert.equal(
        (await complete([{ uploadId: retry.data.uploadId }]))[0].data.id,
        doc.id,
    );
    assert.equal((await prepare([file]))[0].data.documentId, doc.id);
    assert.deepEqual(
        (await call('list_documents', { sha256 })).data.map((d) => d.id),
        [doc.id],
    );
    const verify = async () =>
        (await call('verify_document_hashes', { documentIds: [doc.id] }))
            .data[0];
    assert.equal((await verify()).status, 'verified');
    assert.equal(reads, 2);
    version = 'two';
    bytes = Buffer.from('%PDF-1.7 modified!');
    assert.equal((await verify()).status, 'conflict');
    assert.equal(reads, 3);
    assert.equal(
        (await call('get_transaction', { id: 'old' })).data.status,
        'reconciled',
    );
});
test('18 correction pairs take four upload calls and three classification calls, leaving original files and transactions intact', async (t) => {
    const pdf = Buffer.from('%PDF-1.7 placeholder');
    const sha256 = createHash('sha256').update(pdf).digest('hex');
    t.mock.method(BlockBlobClient.prototype, 'getProperties', async () => ({
        blobType: 'BlockBlob',
        contentLength: pdf.length,
        contentType: 'application/pdf',
        etag: 'batch',
    }));
    t.mock.method(
        BlockBlobClient.prototype,
        'downloadToBuffer',
        async () => pdf,
    );
    await pg.exec(`
        insert into transactions(id,date,account_id,status,amount)
         select 'tx'||i, timestamp '2025-06-01' + interval '1 month' * (i-1), 'a', case when i<=7 then 'reconciled' else 'pending' end, i*1000 from generate_series(1,18) as i;
        insert into documents(id,file_name,file_size,mime_type,document_type_id,transaction_id,uploaded_by,uploaded_at,storage_path)
         select 'orig'||i, 'old-'||i||'.pdf', 11, 'application/pdf','invoice','tx'||i,'u',now(),'old/'||i from generate_series(1,18) as i;
    `);
    const typeId = (await call('create_document_type', { name: 'Credit Note' }))
        .data.id;
    const originals = () =>
        query("select * from documents where id like 'orig%' order by id");
    const transactions = () =>
        query("select * from transactions where id like 'tx%' order by id");
    const before = [await originals(), await transactions()];
    let uploads = 0;
    let classification = 0;
    const batchCall = (tool, args) => {
        if (tool.endsWith('uploads')) uploads++;
        else classification++;
        return call(tool, args);
    };
    const transactionIds = Array.from({ length: 18 }, (_, i) => `tx${i + 1}`);
    const credits = [];
    for (const kind of ['correction', 'credit']) {
        const items = transactionIds.map((transactionId) => ({
            fileName: `${kind}-${transactionId}.pdf`,
            transactionId,
            idempotencyKey: `${kind}-${transactionId}`,
            fileSize: pdf.length,
            mimeType: 'application/pdf',
            documentTypeId: 'invoice',
            sha256,
        }));
        const prepared = await batchCall('prepare_document_uploads', { items });
        assert.ok(prepared.data.every((r) => r.status === 201));
        const completed = await batchCall('complete_document_uploads', {
            items: prepared.data.map((row) => ({
                uploadId: row.data.uploadId,
            })),
        });
        assert.equal(completed.data.length, 18);
        for (const row of completed.data) {
            assert.equal(row.status, 201);
            assert.equal(row.data.transactionId, transactionIds[row.index]);
            assert.equal(row.data.sha256, sha256);
            if (kind === 'credit')
                credits.push({
                    documentId: row.data.id,
                    expectedDocumentTypeId: 'invoice',
                    expectedTransactionIds: [row.data.transactionId],
                });
        }
    }
    const change = { items: credits, documentTypeId: typeId };
    const planned = await batchCall('bulk_update_document_type', change);
    assert.ok(planned.data.every((row) => row.status === 'preview'));
    const applied = await batchCall('bulk_update_document_type', {
        ...change,
        preview: false,
    });
    assert.ok(
        applied.data.every((row) => row.status === 'changed'),
        JSON.stringify(applied),
    );
    const { data, hasMore } = await batchCall('list_documents', {
        transactionIds,
        limit: 100,
    });
    assert.equal(hasMore, false);
    assert.equal(data.length, 54);
    for (const id of transactionIds) {
        const attached = data.filter((d) => d.transactionIds.includes(id));
        assert.equal(attached.length, 3);
        assert.equal(
            attached.filter((d) => d.documentTypeId === typeId).length,
            1,
        );
        assert.ok(
            attached
                .find((d) => d.documentTypeId === typeId)
                .fileName.startsWith('credit-'),
        );
    }
    assert.deepEqual([await originals(), await transactions()], before);
    assert.equal(uploads, 4);
    assert.equal(classification, 3);
});
test('a concurrent customer edit between lookup and write wins without a partial fill or audit event', async (t) => {
    await pg.exec(
        "insert into customers(id,name,user_id) values ('concurrent','Example','u')",
    );
    const request = {
        items: [
            {
                id: 'concurrent',
                changes: {
                    website: 'https://example.test',
                    address: 'Pending address',
                },
            },
        ],
    };
    let requests = 0;
    t.mock.method(globalThis, 'fetch', async () => {
        if (requests++ === 0)
            await pg.exec(
                "update customers set address='Other edit' where id='concurrent'",
            );
        return new Response(null, { status: 404 });
    });
    const preview = await call('bulk_update_customers', request);
    assert.equal(preview.data[0].status, 'preview');
    assert.equal(requests, 0);
    const result = await call('bulk_update_customers', {
        ...request,
        preview: false,
    });
    assert.equal(result.data[0].status, 'conflict');
    assert.deepEqual(
        await query(
            "select address,website from customers where id='concurrent'",
        ),
        [{ address: 'Other edit', website: null }],
    );
    assert.deepEqual(
        await query(
            "select id from audit_events where resource_id='concurrent'",
        ),
        [],
    );
});
test('a failed audit insert rolls back only its own update', async () => {
    await pg.exec(`
        insert into customers(id,name,user_id) values ('fail','Fail','u'),('pass','Pass','u');
        alter table audit_events add constraint fixture_reject check(resource_id <> 'fail');
    `);
    const result = await call('bulk_update_customers', {
        preview: false,
        items: ['fail', 'pass'].map((id) => ({
            id,
            changes: { country: 'HR' },
        })),
    });
    assert.deepEqual(
        result.data.map((row) => row.status),
        ['error', 'changed'],
    );
    assert.deepEqual(
        await query(
            "select id,country from customers where id in ('fail','pass') order by id",
        ),
        [
            { id: 'fail', country: null },
            { id: 'pass', country: 'HR' },
        ],
    );
});
test('legacy verification hashes only owned bytes, without writing records or issuing download URLs', async (t) => {
    await pg.exec(`
        insert into documents(id,file_name,file_size,mime_type,document_type_id,uploaded_by,uploaded_at,storage_path)
        values ('legacy','original.pdf',9,'application/pdf','invoice','u',now(),'users/u/legacy/original.pdf'),
        ('unowned','another.pdf',9,'application/pdf','otherType','v',now(),'users/v/files/another.pdf');
    `);
    const bytes = Buffer.from('%PDF-test');
    const storage = t.mock.method(
        BlockBlobClient.prototype,
        'getProperties',
        async () => ({
            blobType: 'BlockBlob',
            contentLength: bytes.length,
            contentType: 'application/pdf',
            etag: 'legacy-etag',
        }),
    );
    t.mock.method(
        BlockBlobClient.prototype,
        'downloadToBuffer',
        async () => bytes,
    );
    const result = await call('verify_document_hashes', {
        documentIds: ['legacy', 'unowned', 'd1'],
    });
    assert.deepEqual(
        result.data.map((row) => row.status),
        ['verified', 'not_found', 'not_found'],
    );
    assert.equal(storage.mock.callCount(), 1);
    assert.equal(
        result.data[0].sha256,
        createHash('sha256').update(bytes).digest('hex'),
    );
    assert.equal(
        (await call('get_document', { id: 'legacy' })).data.sha256,
        null,
    );
    assert.equal((await call('get_document', { id: 'unowned' })).found, false);
    assert.ok(!JSON.stringify(result).includes('downloadUrl'));
});
test('default customer results stay compact for a 21-customer page with inline images', async () => {
    await pg.exec(`
        insert into customers(id,name,user_id,avatar_image)
         select 'avatar'||i, 'Profile '||i, 'u', 'data:image/png;base64,'||repeat('A',8192) from generate_series(1,21) as i;
    `);
    const args = { search: 'Profile ' };
    const compact = await invoke('list_customers', args);
    const images = await invoke('list_customers', {
        ...args,
        includeAvatar: true,
    });
    assert.equal(compact.structuredContent.data.length, 21);
    assert.deepEqual(
        JSON.parse(compact.content[0].text),
        compact.structuredContent,
    );
    assert.ok(
        images.structuredContent.data.every(
            (row) => row.avatarImage.length > 8192,
        ),
    );
    assert.ok(
        compact.structuredContent.data.every(
            (row) => !Object.hasOwn(row, 'avatarImage'),
        ),
    );
    const bytes = (result) => Buffer.byteLength(JSON.stringify(result));
    assert.ok(bytes(compact) < 0.1 * bytes(images));
});
test('attachment totals count only owned files across primary, additional and inherited links', async () => {
    await pg.exec(`
      insert into transactions(id,date,account_id,status,amount,split_group_id)
        values ('scopeA','2026-01-01','a','pending',100,'scope'), ('scopeB','2026-01-02','a','pending',200,'scope');
      insert into documents(id,file_name,file_size,mime_type,document_type_id,transaction_id,uploaded_by,storage_path)
        values ('mine','mine.pdf',9,'application/pdf','invoice','scopeA','u','users/u/mine.pdf'),
               ('private1','a.pdf',9,'application/pdf','otherType','scopeA','v','users/v/a.pdf'),
               ('private2','b.pdf',9,'application/pdf','otherType',null,'v','users/v/b.pdf');
      insert into document_transaction_links(id,document_id,transaction_id)
        values ('scopeLink','private2','scopeB');
    `);
    for (const id of ['scopeA', 'scopeB']) {
        const docs = (
            await call('list_documents', {
                transactionId: id,
                includeSplitGroup: true,
            })
        ).data;
        assert.deepEqual(
            docs.map((doc) => doc.id),
            ['mine'],
        );
        assert.equal(
            (await call('get_transaction', { id })).data.documentCount,
            docs.length,
        );
    }
});

test('incompleteOnly and profile details follow current required fields even with stale stored flags', async () => {
    await pg.exec(`
      insert into customers(id,name,user_id,vat_number,address,contact_email,contact_telephone,country,is_complete)
      values ('missingField','Flag missing','u','1','Street','a@example.test','','HR',true),
             ('completeRow','Flag complete','u','2','Road','b@example.test','123','HR',false);
    `);
    const rows = (
        await call('list_customers', { search: 'Flag', incompleteOnly: true })
    ).data;
    assert.deepEqual(
        rows.map((row) => row.id),
        ['missingField'],
    );
    assert.equal(rows[0].isComplete, false);
    assert.deepEqual(rows[0].missingRequiredFields, ['contactTelephone']);
    assert.equal(
        (await call('get_customer', { id: 'completeRow' })).data.isComplete,
        true,
    );
});

test('read tools advertise output schemas and return matching finance API data', async () => {
    const { tools } = await client.listTools();
    for (const tool of tools.filter((t) => t.annotations?.readOnlyHint))
        assert.ok(tool.outputSchema, tool.name);
    assert.ok(
        (await call('list_document_types')).data.some(
            (t) => t.id === 'invoice',
        ),
    );
    await pg.exec(`insert into documents(id,file_name,file_size,mime_type,document_type_id,uploaded_by,storage_path)
                 values ('ownedFile','x.pdf',9,'application/pdf','invoice','u','users/u/owned/x.pdf');`);
    const { data: download } = await call('get_document_download_url', {
        documentId: 'ownedFile',
    });
    assert.equal(download.expiresInSeconds, 300);
    assert.ok(
        (await call('get_split_group', { splitGroupId: 'group' })).data
            .length >= 2,
    );
    assert.deepEqual(
        (await call('get_transaction_status_history', { id: 'old' })).data,
        [],
    );
    assert.equal(
        typeof (await call('check_transaction_reconciliation', { id: 'old' }))
            .data.isReconciled,
        'boolean',
    );
    assert.equal(
        typeof (await call('get_income_statement')).data.netIncome,
        'number',
    );
    assert.equal(
        typeof (await call('get_balance_sheet')).data.isBalanced,
        'boolean',
    );
    assert.equal(
        (await invoke('get_split_group', { splitGroupId: 'group', typo: true }))
            .isError,
        true,
    );
});
