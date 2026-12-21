import { and, count, eq, inArray, isNull, notExists, sql } from 'drizzle-orm';

import { db } from '@/db/drizzle';
import {
    customerIbans,
    documents,
    documentTransactionLinks,
    settings,
} from '@/db/schema';
import { writeAuditEvent } from '@/lib/audit';
import { readDocumentBytes } from '@/lib/azure-storage';
import {
    AI_EXTRACTION_MAX_BYTES,
    canExtractMimeType,
    DocumentExtractionError,
    extractDocumentFields,
    isAiExtractionConfigured,
} from '@/lib/document-extraction';
import type { DocumentFields } from '@/lib/document-fields';
import {
    type CandidateTransaction,
    MATCH_WINDOW_DAYS,
    suggestTransactions,
} from '@/lib/document-matching';
import { listTransactions } from '@/lib/services/finance-entities';

type DocumentRow = typeof documents.$inferSelect;

/**
 * Documents with no transaction: no stored primary link and no row in the
 * link table. Feeds the nav badge.
 */
export async function countUnattachedDocuments(userId: string) {
    const [row] = await db
        .select({ value: count() })
        .from(documents)
        .where(
            and(
                eq(documents.uploadedBy, userId),
                eq(documents.isDeleted, false),
                isNull(documents.transactionId),
                notExists(
                    db
                        .select({ one: sql`1` })
                        .from(documentTransactionLinks)
                        .where(
                            eq(
                                documentTransactionLinks.documentId,
                                documents.id,
                            ),
                        ),
                ),
            ),
        );
    return row?.value ?? 0;
}

const isoDay = (value: Date) => value.toISOString().slice(0, 10);
const shiftDay = (day: string, days: number) => {
    const date = new Date(`${day}T00:00:00.000Z`);
    date.setUTCDate(date.getUTCDate() + days);
    return isoDay(date);
};

/**
 * The transactions a document most likely belongs to, best first, with the
 * reasons each one matched. Transactions it's already attached to are left
 * out.
 */
export async function suggestDocumentTransactions({
    userId,
    document,
    limit = 5,
}: {
    userId: string;
    document: DocumentRow;
    limit?: number;
}) {
    const anchor = isoDay(document.documentDate ?? document.uploadedAt);
    const [transactionRows, links] = await Promise.all([
        listTransactions({
            userId,
            from: shiftDay(anchor, -MATCH_WINDOW_DAYS),
            to: shiftDay(anchor, MATCH_WINDOW_DAYS),
        }),
        db
            .select({ transactionId: documentTransactionLinks.transactionId })
            .from(documentTransactionLinks)
            .where(eq(documentTransactionLinks.documentId, document.id)),
    ]);

    const attached = new Set(links.map((link) => link.transactionId));
    if (document.transactionId) attached.add(document.transactionId);
    const rows = transactionRows.filter(
        (transaction) =>
            !transaction.deletedAt && !attached.has(transaction.id),
    );

    const customerIds = [
        ...new Set(
            rows
                .map((transaction) => transaction.payeeCustomerId)
                .filter((id): id is string => Boolean(id)),
        ),
    ];
    const ibanRows =
        document.issuerIban && customerIds.length > 0
            ? await db
                  .select({
                      customerId: customerIbans.customerId,
                      iban: customerIbans.iban,
                  })
                  .from(customerIbans)
                  .where(
                      and(
                          inArray(customerIbans.customerId, customerIds),
                          eq(customerIbans.isDeleted, false),
                      ),
                  )
            : [];
    const ibansByCustomer = new Map<string, string[]>();
    for (const { customerId, iban } of ibanRows) {
        ibansByCustomer.set(customerId, [
            ...(ibansByCustomer.get(customerId) ?? []),
            iban,
        ]);
    }

    const candidates: CandidateTransaction[] = rows.map((transaction) => ({
        id: transaction.id,
        date: new Date(transaction.date).toISOString(),
        amount: transaction.amount,
        payee: transaction.payee,
        payeeCustomerId: transaction.payeeCustomerId,
        payeeCustomerName: transaction.payeeCustomerName,
        customerIbans: transaction.payeeCustomerId
            ? (ibansByCustomer.get(transaction.payeeCustomerId) ?? [])
            : [],
        splitType: transaction.splitType,
    }));

    const matches = suggestTransactions(
        {
            documentDate: document.documentDate?.toISOString() ?? null,
            uploadedAt: document.uploadedAt.toISOString(),
            amount: document.amount,
            issuerName: document.issuerName,
            issuerIban: document.issuerIban,
        },
        candidates,
        { limit },
    );

    const byId = new Map(
        rows.map((transaction) => [transaction.id, transaction]),
    );
    return matches.flatMap((match) => {
        const transaction = byId.get(match.transactionId);
        if (!transaction) return [];
        return [
            {
                score: match.score,
                daysApart: match.daysApart,
                reasons: match.reasons,
                transaction: {
                    id: transaction.id,
                    date: new Date(transaction.date).toISOString(),
                    amount: transaction.amount,
                    payee: transaction.payee,
                    payeeCustomerName: transaction.payeeCustomerName,
                    notes: transaction.notes,
                    account:
                        transaction.account ??
                        transaction.creditAccount ??
                        transaction.debitAccount,
                    status: transaction.status,
                    documentCount: transaction.documentCount,
                },
            },
        ];
    });
}

/** Whether the user turned on AI reading and a key is set. */
export async function isAiExtractionEnabled(userId: string) {
    if (!isAiExtractionConfigured()) return false;
    const [row] = await db
        .select({ enabled: settings.aiDocumentExtraction })
        .from(settings)
        .where(eq(settings.userId, userId));
    return row?.enabled === true;
}

/** Whether a freshly uploaded file should be read with AI. */
export const shouldExtractOnUpload = (
    document: Pick<DocumentRow, 'mimeType' | 'fileSize' | 'extractionSource'>,
) =>
    !document.extractionSource &&
    canExtractMimeType(document.mimeType) &&
    document.fileSize <= AI_EXTRACTION_MAX_BYTES;

/**
 * Reads a document with the Claude API and saves its fields with source
 * `ai`. On failure it saves the reason in `extractionError` and keeps the
 * fields it had. Callers check the setting first.
 */
export async function extractAndSaveDocumentFields({
    document,
    userId,
    source,
}: {
    document: DocumentRow;
    userId: string;
    source: 'documents_extract' | 'documents_upload_extract';
}): Promise<
    | { ok: true; document: DocumentRow }
    | { ok: false; error: string; document: DocumentRow }
> {
    let fields: DocumentFields;
    try {
        const file = await readDocumentBytes(
            document.storagePath,
            AI_EXTRACTION_MAX_BYTES,
        ).catch((error: unknown) => {
            console.error('Error reading document for extraction:', error);
            throw new DocumentExtractionError('The file couldn’t be loaded.');
        });
        if (file.status === 'too-large') {
            throw new DocumentExtractionError(
                'The file is larger than 20 MB, so it wasn’t read.',
            );
        }
        fields = await extractDocumentFields({
            bytes: file.bytes,
            mimeType: document.mimeType,
        });
    } catch (error) {
        const message =
            error instanceof DocumentExtractionError
                ? error.message
                : 'The document couldn’t be read.';
        const [failed] = await db
            .update(documents)
            .set({ extractionError: message })
            .where(eq(documents.id, document.id))
            .returning();
        return { ok: false, error: message, document: failed ?? document };
    }

    const [updated] = await db
        .update(documents)
        .set({
            ...fields,
            documentDate: fields.documentDate
                ? new Date(`${fields.documentDate}T00:00:00.000Z`)
                : null,
            extractionSource: 'ai',
            extractedAt: new Date(),
            extractionError: null,
        })
        .where(eq(documents.id, document.id))
        .returning();

    await writeAuditEvent(db, {
        userId,
        actorUserId: userId,
        actorType: source === 'documents_upload_extract' ? 'system' : 'user',
        action: 'update',
        resourceType: 'document',
        resourceId: document.id,
        resourceLabel: document.fileName,
        before: document,
        after: updated,
        sourceMetadata: { source },
    });

    return { ok: true, document: updated };
}
