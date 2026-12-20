import { toast } from 'sonner';

/** How long the Undo stays on screen. */
const UNDO_DURATION = 8000;

type UndoToastOptions = {
    /** E.g. "Transaction deleted". */
    message: string;
    /** E.g. "Transaction restored". */
    restoredMessage: string;
    /** Brings the deleted records back. Rejects with a message on failure. */
    restore: () => Promise<unknown>;
};

/**
 * Soft deletes happen at once and offer Undo instead of asking first.
 * Call this from a delete mutation's onSuccess.
 */
export function showUndoableDelete({
    message,
    restoredMessage,
    restore,
}: UndoToastOptions) {
    toast.success(message, {
        duration: UNDO_DURATION,
        action: {
            label: 'Undo',
            onClick: () => {
                restore().then(
                    () => toast.success(restoredMessage),
                    (error: unknown) =>
                        toast.error(
                            error instanceof Error && error.message
                                ? error.message
                                : 'Couldn’t undo the delete',
                        ),
                );
            },
        },
    });
}

/** "1 transaction" / "3 transactions". */
export const countLabel = (count: number, noun: string) =>
    `${count} ${noun}${count === 1 ? '' : 's'}`;
