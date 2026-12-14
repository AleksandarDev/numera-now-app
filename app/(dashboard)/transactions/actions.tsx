'use client';

import { Copy, Edit, MoreHorizontal, Paperclip, Trash } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useDeleteTransaction } from '@/features/transactions/api/use-delete-transaction';
import { StatusAdvanceMenuItem } from '@/features/transactions/components/status-advance-menu-item';
import { useNewTransaction } from '@/features/transactions/hooks/use-new-transaction';
import { useOpenTransaction } from '@/features/transactions/hooks/use-open-transaction';
import { useStatusTransition } from '@/features/transactions/hooks/use-status-transition';
import { useConfirm } from '@/hooks/use-confirm';
import { toDuplicateDefaults } from '@/lib/transaction-form';

type ActionsProps = {
    transaction: {
        id: string;
        date?: Date | string | null;
        amount?: number | null;
        payeeCustomerId?: string | null;
        payee?: string | null;
        notes?: string | null;
        status?: string | null;
        accountId?: string | null;
        creditAccountId?: string | null;
        debitAccountId?: string | null;
        splitGroupId?: string | null;
        splitType?: string | null;
        tags?: Array<{
            id: string;
            name: string;
            color?: string | null;
        }> | null;
        documentCount?: number | null;
        requiredDocumentTypes?: number | null;
        attachedRequiredTypes?: number | null;
        minRequiredDocuments?: number | null;
    };
};

export const Actions = ({ transaction }: ActionsProps) => {
    const deleteMutation = useDeleteTransaction(transaction.id);
    const [menuOpen, setMenuOpen] = useState(false);
    const transition = useStatusTransition({
        transactionId: transaction.id,
        status: transaction.status,
        transaction,
        documents: {
            requiredTypes: transaction.requiredDocumentTypes ?? 0,
            minRequired: transaction.minRequiredDocuments,
            attachedTypes: transaction.attachedRequiredTypes ?? 0,
        },
        documentCount: transaction.documentCount ?? undefined,
        checkServer: menuOpen,
    });
    const { onOpen } = useOpenTransaction();
    const { onOpen: onOpenNew } = useNewTransaction();

    const [ConfirmDialog, confirm] = useConfirm(
        'Are you sure?',
        'You are about to delete this transaction.',
    );

    const handleDuplicate = () => {
        // The amount is already converted from miliunits by useGetTransactions.
        onOpenNew(toDuplicateDefaults(transaction));
    };

    const handleDelete = async () => {
        const ok = await confirm();

        if (ok) {
            deleteMutation.mutate();
        }
    };

    const canAdvance = transition.next !== null;
    const isCompleted = transition.current === 'reconciled';
    const isSplitParent = transaction.splitType === 'parent';

    const handleAttachDocuments = () => {
        // Open the edit sheet and navigate to documents tab
        onOpen(transaction.id, 'documents');
    };

    const isPending = deleteMutation.isPending || transition.pending;

    return (
        <>
            <ConfirmDialog />
            <DropdownMenu onOpenChange={setMenuOpen}>
                <DropdownMenuTrigger
                    render={
                        <Button
                            variant="ghost"
                            className="size-8 p-0"
                            aria-label="Transaction actions"
                        />
                    }
                >
                    <MoreHorizontal className="size-4" />
                </DropdownMenuTrigger>

                <DropdownMenuContent align="end">
                    {/* Quick Actions */}
                    {!isSplitParent && !transition.automatic && (
                        <StatusAdvanceMenuItem
                            transition={transition}
                            disabled={isPending}
                        />
                    )}

                    {!isSplitParent && !isCompleted && (
                        <DropdownMenuItem
                            disabled={isPending}
                            onClick={handleAttachDocuments}
                        >
                            <Paperclip className="mr-2 size-4" />
                            Attach Documents
                        </DropdownMenuItem>
                    )}

                    {!isSplitParent && (canAdvance || !isCompleted) && (
                        <DropdownMenuSeparator />
                    )}

                    {/* Standard Actions */}
                    <DropdownMenuItem
                        disabled={isPending}
                        onClick={() => onOpen(transaction.id)}
                    >
                        <Edit className="mr-2 size-4" />
                        Edit
                    </DropdownMenuItem>

                    <DropdownMenuItem
                        disabled={isPending}
                        onClick={handleDuplicate}
                    >
                        <Copy className="mr-2 size-4" />
                        Duplicate
                    </DropdownMenuItem>

                    <DropdownMenuItem
                        disabled={isPending}
                        onClick={handleDelete}
                    >
                        <Trash className="mr-2 size-4" />
                        Delete
                    </DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>
        </>
    );
};
