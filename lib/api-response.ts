type JsonResponse = {
    ok: boolean;
    json(): Promise<unknown>;
};

/**
 * Throws when an API response is not 2xx so React Query routes it to
 * `onError` instead of `onSuccess`. Uses the server's `{ error }` message
 * when present, otherwise the given fallback.
 */
export async function throwIfNotOk(
    response: JsonResponse,
    fallbackMessage: string,
): Promise<void> {
    if (response.ok) {
        return;
    }

    const body = await response.json().catch(() => null);
    const message =
        body !== null &&
        typeof body === 'object' &&
        'error' in body &&
        typeof body.error === 'string' &&
        body.error.length > 0
            ? body.error
            : fallbackMessage;

    throw new Error(message);
}
