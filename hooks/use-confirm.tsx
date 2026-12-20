import { type ReactNode, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';

type ConfirmOptions = {
    /** Defaults to "Confirm". */
    confirmLabel?: string;
    /** Defaults to "Cancel". */
    cancelLabel?: string;
    /** Styles the confirm button as destructive, for deletes and the like. */
    destructive?: boolean;
};

export const useConfirm = (
    title: string,
    message: string,
    {
        confirmLabel = 'Confirm',
        cancelLabel = 'Cancel',
        destructive = false,
    }: ConfirmOptions = {},
): [() => ReactNode, () => Promise<unknown>] => {
    const [promise, setPromise] = useState<{
        resolve: (value: boolean) => void;
    } | null>(null);

    const confirm = () =>
        new Promise((resolve, _reject) => {
            setPromise({ resolve });
        });

    const handleClose = () => {
        setPromise(null);
    };

    const handleConfirm = () => {
        promise?.resolve(true);
        handleClose();
    };

    const handleCancel = () => {
        promise?.resolve(false);
        handleClose();
    };

    const ConfirmationDialog = () => (
        <Dialog
            open={promise !== null}
            onOpenChange={(open) => {
                // Esc, the close button and clicking outside count as Cancel
                if (!open) handleCancel();
            }}
        >
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>{title}</DialogTitle>
                    <DialogDescription>{message}</DialogDescription>
                </DialogHeader>
                <DialogFooter className="pt-2">
                    <Button onClick={handleCancel} variant="outline">
                        {cancelLabel}
                    </Button>
                    <Button
                        onClick={handleConfirm}
                        variant={destructive ? 'destructive' : 'default'}
                    >
                        {confirmLabel}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );

    return [ConfirmationDialog, confirm];
};
