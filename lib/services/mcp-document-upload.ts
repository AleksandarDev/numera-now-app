import { createId } from '@paralleldrive/cuid2';
import { z } from 'zod';
import { decrypt, encrypt } from '../crypto.ts';

export const MCP_DOCUMENT_MAX_BYTES = 10 * 1024 * 1024;
const UPLOAD_MINUTES = 10;
const COMPLETION_MINUTES = 30;
const UPLOAD_ENCRYPTION_CONTEXT = 'numera-mcp-document-upload-v1';

const MIME_TYPES = [
    'application/pdf',
    'application/msword',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'image/gif',
    'image/jpeg',
    'image/png',
    'image/webp',
    'application/xml',
    'text/csv',
    'text/xml',
] as const;

const extensions = {
    'application/pdf': ['pdf'],
    'application/msword': ['doc'],
    'application/vnd.ms-excel': ['xls'],
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': [
        'docx',
    ],
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': [
        'xlsx',
    ],
    'image/gif': ['gif'],
    'image/jpeg': ['jpg', 'jpeg'],
    'image/png': ['png'],
    'image/webp': ['webp'],
    'application/xml': ['xml'],
    'text/csv': ['csv'],
    'text/xml': ['xml'],
} satisfies Record<(typeof MIME_TYPES)[number], string[]>;

const recordId = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/u);
const fileSchema = z.strictObject({
    sha256: z
        .string()
        .regex(/^[0-9a-f]{64}$/i)
        .toLowerCase()
        .optional()
        .describe('Expected SHA-256 of the file bytes. Checked at completion.'),
    fileName: z
        .string()
        .trim()
        .min(1)
        .max(255)
        .refine(
            (name) => !/[/\\\p{Cc}\p{Cf}]/u.test(name),
            'Use a file name without path separators or control characters.',
        ),
    fileSize: z.number().int().positive().max(MCP_DOCUMENT_MAX_BYTES),
    mimeType: z.enum(MIME_TYPES),
});

export const mcpDocumentUploadSchema = fileSchema.extend({
    idempotencyKey: z
        .string()
        .trim()
        .min(1)
        .max(128)
        .optional()
        .describe(
            'Stable per-file retry key. Reuse only with identical metadata and bytes.',
        ),
    documentTypeId: recordId.optional(),
    transactionId: recordId.optional(),
});

const uploadIntentSchema = fileSchema.extend({
    id: recordId,
    documentTypeId: recordId,
    transactionId: recordId.nullable(),
    userId: recordId,
    expiresAt: z.number().int(),
    environment: z.string(),
});
type UploadIntent = z.infer<typeof uploadIntentSchema>;

export const isMcpUploadExtensionValid = ({
    fileName,
    mimeType,
}: z.infer<typeof fileSchema>) => {
    const extension = fileName.split('.').at(-1)?.toLowerCase();
    return (
        fileName.includes('.') &&
        !!extension &&
        extensions[mimeType].includes(extension)
    );
};

const getEnvironment = () => process.env.VERCEL_ENV ?? 'local';

export const createMcpDocumentUpload = (
    input: z.infer<typeof fileSchema> &
        Pick<UploadIntent, 'documentTypeId' | 'transactionId' | 'userId'> & {
            id?: string;
        },
    now = Date.now(),
) => {
    const intent = uploadIntentSchema.parse({
        ...input,
        id: input.id ?? createId(),
        expiresAt: now + COMPLETION_MINUTES * 60 * 1000,
        environment: getEnvironment(),
    });
    return {
        uploadExpiresAt: new Date(now + UPLOAD_MINUTES * 60 * 1000),
        uploadId: encrypt(JSON.stringify(intent), UPLOAD_ENCRYPTION_CONTEXT),
        storagePath: getMcpDocumentStoragePath(intent),
    };
};

export const readMcpDocumentUpload = (
    uploadId: string,
    userId: string,
    now = Date.now(),
): UploadIntent | null => {
    if (uploadId.length > 4096) return null;

    try {
        const [iv, tag, body, extra] = uploadId.split(':');
        if (
            !iv ||
            !tag ||
            !body ||
            extra !== undefined ||
            Buffer.from(iv, 'base64').length !== 16 ||
            Buffer.from(tag, 'base64').length !== 16
        ) {
            return null;
        }
        const intent = uploadIntentSchema.safeParse(
            JSON.parse(decrypt(uploadId, UPLOAD_ENCRYPTION_CONTEXT)),
        );
        if (
            !intent.success ||
            intent.data.userId !== userId ||
            intent.data.environment !== getEnvironment() ||
            intent.data.expiresAt <= now
        ) {
            return null;
        }
        return intent.data;
    } catch {
        return null;
    }
};

export const getMcpDocumentStoragePath = ({
    userId,
    id,
    fileName,
}: Pick<UploadIntent, 'userId' | 'id' | 'fileName'>) =>
    `users/${userId}/mcp/${id}/${fileName.replace(/[^A-Za-z0-9.-]/gu, '_')}`;

export const matchesMcpUploadFormat = (
    header: Buffer,
    mimeType: UploadIntent['mimeType'],
) => {
    switch (mimeType) {
        case 'application/pdf':
            return header.subarray(0, 5).toString('ascii') === '%PDF-';
        case 'application/msword':
        case 'application/vnd.ms-excel':
            return header
                .subarray(0, 8)
                .equals(
                    Buffer.from([
                        0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1,
                    ]),
                );
        case 'application/vnd.openxmlformats-officedocument.wordprocessingml.document':
        case 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':
            return header
                .subarray(0, 4)
                .equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]));
        case 'image/gif':
            return ['GIF87a', 'GIF89a'].includes(
                header.subarray(0, 6).toString('ascii'),
            );
        case 'image/jpeg':
            return header
                .subarray(0, 3)
                .equals(Buffer.from([0xff, 0xd8, 0xff]));
        case 'image/png':
            return header
                .subarray(0, 8)
                .equals(
                    Buffer.from([
                        0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
                    ]),
                );
        case 'image/webp':
            return (
                header.subarray(0, 4).toString('ascii') === 'RIFF' &&
                header.subarray(8, 12).toString('ascii') === 'WEBP'
            );
        case 'text/csv':
            return !header.some(
                (byte) =>
                    byte < 0x20 &&
                    byte !== 0x09 &&
                    byte !== 0x0a &&
                    byte !== 0x0d,
            );
        case 'application/xml':
        case 'text/xml':
            return /^\s*<(?:\?xml(?:\s|\?)|[A-Za-z_][\w:.-]*(?:\s|[/>]))/u.test(
                header.toString('utf8'),
            );
    }
};
