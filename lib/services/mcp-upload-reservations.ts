import { createHash } from 'node:crypto';
import { createId } from '@paralleldrive/cuid2';
import { and, eq } from 'drizzle-orm';
import type { z } from 'zod';
import { db } from '@/db/drizzle';
import { mcpUploadRequests } from '@/db/schema';
import type { mcpDocumentUploadSchema } from './mcp-document-upload.ts';

const digest = (value: string) =>
    createHash('sha256').update(value).digest('hex');

export async function reserveUpload(
    userId: string,
    input: z.infer<typeof mcpDocumentUploadSchema>,
    documentTypeId: string,
) {
    if (!input.idempotencyKey) return { id: createId(), completed: false };
    const keyHash = digest(input.idempotencyKey);
    const requestHash = digest(
        JSON.stringify([
            input.fileName,
            input.mimeType,
            input.fileSize,
            documentTypeId,
            input.transactionId ?? null,
            input.sha256 ?? null,
        ]),
    );
    const [inserted] = await db
        .insert(mcpUploadRequests)
        .values({ id: createId(), userId, keyHash, requestHash })
        .onConflictDoNothing()
        .returning();
    const row =
        inserted ??
        (
            await db
                .select()
                .from(mcpUploadRequests)
                .where(
                    and(
                        eq(mcpUploadRequests.userId, userId),
                        eq(mcpUploadRequests.keyHash, keyHash),
                    ),
                )
        )[0];
    if (!row || row.requestHash !== requestHash) return null;
    return { id: row.id, completed: !!row.completedAt };
}
