import { client } from '@/lib/hono';
import { invoiceDocumentFields } from '@/lib/import/invoices';
import type { ZipInvoiceEntry } from '@/lib/invoice-xml-parser';

const getDocumentKey = (fileName: string, fileSize: number) =>
    `${fileName}:${fileSize}`;

const getExistingDocumentKeys = async (transactionId: string) => {
    const response = await client.api.documents.transaction[
        ':transactionId'
    ].$get({
        param: { transactionId },
    });

    if (!response.ok) {
        return new Set<string>();
    }

    const { data } = await response.json();
    return new Set(
        data.map((document) =>
            getDocumentKey(document.fileName, document.fileSize),
        ),
    );
};

/**
 * Uploads an e-invoice's embedded files (usually its PDF) to a transaction,
 * skipping files it already has, with the invoice's date, total, issuer and
 * number saved on each. Returns how many were uploaded.
 */
export const uploadInvoiceAttachments = async (
    entry: ZipInvoiceEntry,
    transactionId: string,
) => {
    let documentsUploaded = 0;

    if (entry.attachments.length > 0) {
        const invoiceFields = entry.invoice
            ? invoiceDocumentFields(entry.invoice)
            : undefined;
        const existingDocumentKeys =
            await getExistingDocumentKeys(transactionId);
        // Get document types
        const docTypesResponse = await client.api['document-types'].$get();
        let defaultDocTypeId: string | undefined;

        if (docTypesResponse.ok) {
            const { data: docTypes } = await docTypesResponse.json();
            // Try to find "Invoice" type, or use first available
            const invoiceType = docTypes.find(
                (t) =>
                    t.name.toLowerCase().includes('invoice') ||
                    t.name.toLowerCase().includes('receipt'),
            );
            defaultDocTypeId = invoiceType?.id || docTypes[0]?.id;
        }

        if (defaultDocTypeId) {
            for (const attachment of entry.attachments) {
                try {
                    const documentKey = getDocumentKey(
                        attachment.fileName,
                        attachment.data.size,
                    );
                    if (existingDocumentKeys.has(documentKey)) {
                        continue;
                    }

                    // Create File object from Blob
                    const file = new File(
                        [attachment.data],
                        attachment.fileName,
                        {
                            type: attachment.mimeType,
                        },
                    );

                    // Generate upload URL
                    const uploadUrlResponse = await client.api.documents[
                        'generate-upload-url'
                    ].$post({
                        json: {
                            transactionId,
                            fileName: attachment.fileName,
                        },
                    });

                    if (!uploadUrlResponse.ok) {
                        console.error(
                            'Failed to generate upload URL for',
                            attachment.fileName,
                        );
                        continue;
                    }

                    const { data: uploadData } = await uploadUrlResponse.json();
                    const { uploadUrl } = uploadData;

                    // Extract storage path from SAS URL
                    const url = new URL(uploadUrl);
                    const storagePath = url.pathname.substring(
                        url.pathname.indexOf('/documents/') +
                            '/documents/'.length,
                    );

                    // Upload to blob storage
                    const uploadResponse = await fetch(uploadUrl, {
                        method: 'PUT',
                        headers: {
                            'x-ms-blob-type': 'BlockBlob',
                            'Content-Type': attachment.mimeType,
                        },
                        body: file,
                    });

                    if (!uploadResponse.ok) {
                        console.error(
                            'Failed to upload to blob storage:',
                            attachment.fileName,
                        );
                        continue;
                    }

                    // Save document metadata
                    const saveResponse = await client.api.documents.$post({
                        json: {
                            transactionId,
                            documentTypeId: defaultDocTypeId,
                            fileName: attachment.fileName,
                            fileSize: file.size,
                            mimeType: attachment.mimeType,
                            storagePath,
                            invoiceFields,
                        },
                    });

                    if (saveResponse.ok) {
                        documentsUploaded++;
                        existingDocumentKeys.add(documentKey);
                    }
                } catch (error) {
                    console.error(
                        'Error uploading attachment:',
                        attachment.fileName,
                        error,
                    );
                }
            }
        }
    }

    return documentsUploaded;
};
