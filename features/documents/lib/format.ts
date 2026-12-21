/** A document total (positive miliunits) in its own currency, EUR if unknown. */
export function formatDocumentAmount(
    amount: number | null | undefined,
    currency: string | null | undefined,
) {
    if (amount === null || amount === undefined) return null;
    const code = currency && /^[A-Z]{3}$/.test(currency) ? currency : 'EUR';
    try {
        return new Intl.NumberFormat('en-US', {
            style: 'currency',
            currency: code,
            minimumFractionDigits: 2,
        }).format(amount / 1000);
    } catch {
        return `${(amount / 1000).toFixed(2)} ${code}`;
    }
}

/** `yyyy-MM-dd` of an ISO date stored at UTC midnight, as a local date. */
export function documentDay(value: string) {
    const [year, month, day] = value.slice(0, 10).split('-').map(Number);
    return new Date(year, month - 1, day);
}

const EXTRACTABLE = new Set([
    'application/pdf',
    'image/jpeg',
    'image/png',
    'image/gif',
    'image/webp',
]);

/** Whether "Read with AI" can read this kind of file. */
export const canReadWithAi = (mimeType: string, fileSize: number) =>
    EXTRACTABLE.has(mimeType) && fileSize <= 20 * 1024 * 1024;
