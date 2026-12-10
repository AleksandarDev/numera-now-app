import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import {
    generateMcpDocumentDownloadUrl,
    generateMcpDocumentUploadUrl,
} from '../lib/azure-storage.ts';
import { encrypt } from '../lib/crypto.ts';
import {
    registerDocumentMcpMetadataTools,
    registerDocumentMcpReadTools,
    registerDocumentMcpWriteTools,
} from '../lib/mcp/document-tools.ts';
import {
    createMcpDocumentUpload,
    isMcpUploadExtensionValid,
    MCP_DOCUMENT_MAX_BYTES,
    matchesMcpUploadFormat,
    mcpDocumentUploadSchema,
    readMcpDocumentUpload,
} from '../lib/services/mcp-document-upload.ts';

before(() => {
    process.env.ENCRYPTION_KEY = '21'.repeat(32);
    process.env.AZURE_STORAGE_ACCOUNT_NAME = 'numera-fixture';
    process.env.AZURE_STORAGE_ACCOUNT_KEY = Buffer.alloc(32, 1).toString(
        'base64',
    );
    process.env.AZURE_STORAGE_CONTAINER_NAME = 'fixture-documents';
});

const file = {
    fileName: 'Receipt.PDF',
    fileSize: 24,
    mimeType: 'application/pdf',
};

test('upload tickets bind the caller, document metadata, expiration and destination', () => {
    const now = Date.parse('2026-07-05T00:00:00.000Z');
    const upload = createMcpDocumentUpload(
        {
            ...file,
            userId: 'user_first',
            documentTypeId: 'type_receipt',
            transactionId: 'transaction_test',
        },
        now,
    );
    assert.match(
        upload.storagePath,
        /^users\/user_first\/mcp\/\w+\/Receipt\.PDF$/,
    );
    const intent = readMcpDocumentUpload(upload.uploadId, 'user_first', now);
    assert.ok(intent);
    assert.equal(intent.transactionId, 'transaction_test');
    assert.equal(intent.documentTypeId, 'type_receipt');
    assert.equal(intent.fileSize, file.fileSize);
    assert.equal(upload.uploadExpiresAt.getTime(), now + 10 * 60 * 1000);
    assert.equal(intent.expiresAt, now + 30 * 60 * 1000);
    assert.equal(
        readMcpDocumentUpload(
            encrypt(JSON.stringify(intent)),
            'user_first',
            now,
        ),
        null,
    );
    assert.equal(
        readMcpDocumentUpload(upload.uploadId, 'user_second', now),
        null,
    );
    assert.equal(
        readMcpDocumentUpload(upload.uploadId, 'user_first', intent.expiresAt),
        null,
    );
    const [iv, tag, body] = upload.uploadId.split(':');
    const truncated = Buffer.from(tag, 'base64')
        .subarray(0, 4)
        .toString('base64');
    assert.equal(
        readMcpDocumentUpload(`${iv}:${truncated}:${body}`, 'user_first', now),
        null,
    );
    const modified = Buffer.from(body, 'base64');
    modified[0] ^= 0x01;
    assert.equal(
        readMcpDocumentUpload(
            `${iv}:${tag}:${modified.toString('base64')}`,
            'user_first',
            now,
        ),
        null,
    );
});

test('upload policy checks names, declared type, size and file header', () => {
    assert.equal(mcpDocumentUploadSchema.safeParse(file).success, true);
    assert.equal(
        mcpDocumentUploadSchema.safeParse({
            ...file,
            fileName: '../private.pdf',
        }).success,
        false,
    );
    assert.equal(
        mcpDocumentUploadSchema.safeParse({
            ...file,
            fileSize: MCP_DOCUMENT_MAX_BYTES + 1,
        }).success,
        false,
    );
    assert.equal(
        mcpDocumentUploadSchema.safeParse({ ...file, mimeType: 'text/html' })
            .success,
        false,
    );
    assert.equal(isMcpUploadExtensionValid(file), true);
    assert.equal(
        isMcpUploadExtensionValid({ ...file, fileName: 'receipt.png' }),
        false,
    );
    assert.equal(
        matchesMcpUploadFormat(Buffer.from('%PDF-1.7\n'), file.mimeType),
        true,
    );
    assert.equal(
        matchesMcpUploadFormat(Buffer.from('not a PDF'), file.mimeType),
        false,
    );
    assert.equal(
        matchesMcpUploadFormat(Buffer.from('GIF89a'), 'image/gif'),
        true,
    );
    assert.equal(
        matchesMcpUploadFormat(Buffer.from('name,amount\nRent,50'), 'text/csv'),
        true,
    );
    assert.equal(
        matchesMcpUploadFormat(Buffer.from([0, 2, 0, 5]), 'text/csv'),
        false,
    );
    assert.equal(
        matchesMcpUploadFormat(
            Buffer.from([0x50, 0x4b, 0x03, 0x04]),
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        ),
        true,
    );
    assert.equal(
        matchesMcpUploadFormat(
            Buffer.from('<?xml version="1.0"?>'),
            'application/xml',
        ),
        true,
    );
});

test('blob capabilities constrain permission, transport, destination and download behavior', () => {
    const storagePath = 'users/user_first/mcp/document-test/receipt.pdf';
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
    const upload = new URL(
        generateMcpDocumentUploadUrl(storagePath, expiresAt),
    );
    const download = new URL(generateMcpDocumentDownloadUrl(storagePath));
    assert.equal(upload.host, 'numera-fixture.blob.core.windows.net');
    assert.equal(upload.pathname, `/fixture-documents/${storagePath}`);
    assert.equal(upload.searchParams.get('sp'), 'c');
    assert.equal(upload.searchParams.get('spr'), 'https');
    assert.equal(download.searchParams.get('sp'), 'r');
    assert.equal(download.searchParams.get('spr'), 'https');
    assert.equal(download.searchParams.get('rscd'), 'attachment');
    const seconds =
        (Date.parse(download.searchParams.get('se')) - Date.now()) / 1000;
    assert.ok(seconds > 295 && seconds <= 300);
});

test('document tools dispatch only their declared operations and require a transaction for unlinking', async (t) => {
    const requests = [];
    const call = async (request) => {
        requests.push(request);
        return { content: [{ type: 'text', text: 'ok' }] };
    };
    const server = new McpServer({
        name: 'document-tools-fixture',
        version: '1.0.0',
    });
    const client = new Client({ name: 'test-client', version: '1.0.0' });
    const [clientTransport, serverTransport] =
        InMemoryTransport.createLinkedPair();
    registerDocumentMcpMetadataTools(server, call);
    registerDocumentMcpReadTools(server, call);
    registerDocumentMcpWriteTools(server, call);
    t.after(async () => {
        await client.close();
        await server.close();
    });
    await server.connect(serverTransport);
    await client.connect(clientTransport);

    await client.callTool({
        name: 'numera_list_document_types',
        arguments: {},
    });
    await client.callTool({
        name: 'numera_prepare_document_upload',
        arguments: {
            ...file,
            transactionId: 'transaction_test',
        },
    });
    await client.callTool({
        name: 'numera_complete_document_upload',
        arguments: { uploadId: 'ticket' },
    });
    await client.callTool({
        name: 'numera_get_document_download_url',
        arguments: { documentId: 'doc_test' },
    });
    await client.callTool({
        name: 'numera_link_document',
        arguments: {
            documentId: 'doc_test',
            transactionId: 'transaction_test',
        },
    });
    await client.callTool({
        name: 'numera_unlink_document',
        arguments: {
            documentId: 'doc_test',
            transactionId: 'transaction_test',
        },
    });
    await client.callTool({
        name: 'numera_update_document_type',
        arguments: {
            documentId: 'doc_test',
            documentTypeId: 'type_invoice',
        },
    });

    assert.deepEqual(requests, [
        { method: 'GET', path: '/documents/types' },
        {
            method: 'POST',
            path: '/documents/mcp-uploads',
            body: { ...file, transactionId: 'transaction_test' },
        },
        {
            method: 'POST',
            path: '/documents/mcp-uploads/complete',
            body: { uploadId: 'ticket' },
        },
        { method: 'GET', path: '/documents/doc_test/download-url' },
        {
            method: 'POST',
            path: '/documents/doc_test/link',
            body: { transactionId: 'transaction_test' },
        },
        {
            method: 'POST',
            path: '/documents/doc_test/unlink',
            body: { transactionId: 'transaction_test' },
        },
        {
            method: 'PATCH',
            path: '/documents/doc_test',
            body: { documentTypeId: 'type_invoice' },
        },
    ]);

    const invalid = await client.callTool({
        name: 'numera_unlink_document',
        arguments: { documentId: 'doc_test' },
    });
    assert.equal(invalid.isError, true);
    const invalidPath = await client.callTool({
        name: 'numera_get_document_download_url',
        arguments: { documentId: '../test' },
    });
    assert.equal(invalidPath.isError, true);
    assert.equal(requests.length, 7);
});
