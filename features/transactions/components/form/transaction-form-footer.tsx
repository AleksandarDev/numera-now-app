'use client';

import { Copy, MoreHorizontal, Trash } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { SheetFooter } from '@/components/ui/sheet';

type Props = {
    /** The Save button's label. */
    submitLabel: string;
    disabled?: boolean;
    isSubmitting?: boolean;
    onDuplicate?: () => void | Promise<void>;
    onDelete?: () => void | Promise<void>;
};

/**
 * Save, and a "…" menu with Duplicate and Delete when there are any. Sticks
 * to the bottom of the sheet while the form scrolls.
 */
export function TransactionFormFooter({
    submitLabel,
    disabled,
    isSubmitting,
    onDuplicate,
    onDelete,
}: Props) {
    const hasMenu = !!onDuplicate || !!onDelete;

    return (
        <SheetFooter className="flex-row">
            <Button
                type="submit"
                className="flex-1"
                disabled={disabled}
                loading={isSubmitting}
            >
                {submitLabel}
            </Button>

            {hasMenu && (
                <DropdownMenu>
                    <DropdownMenuTrigger
                        render={
                            <Button
                                variant="outline"
                                size="icon"
                                aria-label="More actions"
                                disabled={disabled}
                            />
                        }
                    >
                        <MoreHorizontal aria-hidden className="size-4" />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" side="top">
                        {onDuplicate && (
                            <DropdownMenuItem
                                // Not returned: the item would wait on the
                                // discard prompt the sheet may show.
                                onClick={() => {
                                    void onDuplicate();
                                }}
                            >
                                <Copy aria-hidden className="mr-2 size-4" />
                                Duplicate
                            </DropdownMenuItem>
                        )}
                        {onDelete && (
                            <DropdownMenuItem
                                destructive
                                onClick={() => {
                                    void onDelete();
                                }}
                            >
                                <Trash aria-hidden className="mr-2 size-4" />
                                Delete
                            </DropdownMenuItem>
                        )}
                    </DropdownMenuContent>
                </DropdownMenu>
            )}
        </SheetFooter>
    );
}
