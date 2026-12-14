import { z } from 'zod';
import {
    optionalProfileFields,
    requiredProfileFields,
} from '../customer-profile.ts';

const id = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
const profileField = z.enum([
    ...requiredProfileFields,
    ...optionalProfileFields,
]);
const value = z.string().trim().min(1).max(500);
const fill = z
    .strictObject({
        name: value.optional(),
        friendlyName: value.optional(),
        vatNumber: value.optional(),
        address: value.optional(),
        country: z
            .string()
            .regex(/^[A-Z]{2}$/)
            .optional(),
        contactTelephone: value.optional(),
        contactEmail: z.email().optional(),
        website: z.string().trim().min(1).max(2048).optional(),
    })
    .refine(
        (record) => Object.keys(record).length > 0,
        'Supply at least one missing field.',
    );
const customerEdit = z
    .strictObject({
        id,
        changes: fill,
        evidence: z
            .partialRecord(profileField, value)
            .optional()
            .describe(
                'Field to evidence reference, e.g. document ID or public source. Never include a signed URL.',
            ),
        legalEntities: z
            .array(value)
            .max(20)
            .optional()
            .describe(
                'Distinct issuers found in the evidence. Multiple issuers flag the row for review.',
            ),
    })
    .refine(
        (item) =>
            Object.keys(item.evidence ?? {}).every((key) =>
                Object.hasOwn(item.changes, key),
            ),
        'Evidence must refer to a supplied field.',
    );
const preview = z
    .boolean()
    .default(true)
    .describe('Defaults to a preview. Set false to apply eligible rows.');
const distinct = (values: string[]) => new Set(values).size === values.length;
export const customerBatch = z.strictObject({
    preview,
    items: z
        .array(customerEdit)
        .min(1)
        .max(50)
        .refine(
            (items) => distinct(items.map((i) => i.id)),
            'Duplicate customer ID.',
        ),
});
export const documentBatch = z.strictObject({
    preview,
    documentTypeId: id,
    items: z
        .array(
            z.strictObject({
                documentId: id,
                expectedDocumentTypeId: id,
                expectedTransactionIds: z
                    .array(id)
                    .max(100)
                    .refine(distinct, 'Duplicate link.')
                    .describe(
                        'Complete direct transactionIds from list_documents, excluding inherited links.',
                    ),
            }),
        )
        .min(1)
        .max(50)
        .refine(
            (items) => distinct(items.map((i) => i.documentId)),
            'Duplicate document ID.',
        ),
});
export const digestBatch = z.strictObject({
    documentIds: z
        .array(id)
        .min(1)
        .max(20)
        .refine(distinct, 'Duplicate document ID.'),
});
export type BatchRow = { id: string; status: string; [key: string]: unknown };
export type BookkeepingServices = {
    fillCustomers: (
        userId: string,
        input: z.infer<typeof customerBatch>,
    ) => Promise<BatchRow[]>;
    reclassifyDocuments: (
        userId: string,
        input: z.infer<typeof documentBatch>,
    ) => Promise<BatchRow[]>;
    verifyDocuments: (
        userId: string,
        input: z.infer<typeof digestBatch>,
    ) => Promise<BatchRow[]>;
};

// Limit concurrent DB and storage requests. Preserve input order even across failures.
export async function mapBatch<T, R>(
    items: T[],
    fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
    const rows: R[] = [];
    let next = 0;
    async function worker() {
        while (next < items.length) {
            const index = next++;
            rows[index] = await fn(items[index], index);
        }
    }
    await Promise.all(
        Array.from({ length: Math.min(4, items.length) }, worker),
    );
    return rows;
}
