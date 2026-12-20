'use client';

import type { ColumnDef } from '@tanstack/react-table';
import type { InferResponseType } from 'hono';
import { MoreHorizontal, Pencil, Trash } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useDeleteTag } from '@/features/tags/api/use-delete-tag';
import { TagBadge } from '@/features/tags/components/tag-badge';
import { useOpenTag } from '@/features/tags/hooks/use-open-tag';
import { useConfirm } from '@/hooks/use-confirm';
import type { client } from '@/lib/hono';

export type ResponseType = InferResponseType<
    typeof client.api.tags.$get,
    200
>['data'][0];

const Actions = ({ id }: { id: string }) => {
    const [ConfirmDialog, confirm] = useConfirm(
        'Delete tag?',
        'It’s removed from every transaction. This can’t be undone.',
        { confirmLabel: 'Delete', destructive: true },
    );

    const deleteMutation = useDeleteTag(id);
    const { onOpen } = useOpenTag();

    const handleDelete = async () => {
        const ok = await confirm();

        if (ok) {
            deleteMutation.mutate();
        }
    };

    return (
        <>
            <ConfirmDialog />
            <DropdownMenu>
                <DropdownMenuTrigger
                    render={
                        <Button
                            variant="ghost"
                            className="size-8 p-0"
                            aria-label="Tag actions"
                        />
                    }
                >
                    <MoreHorizontal className="size-4" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                    <DropdownMenuItem
                        disabled={deleteMutation.isPending}
                        onClick={() => onOpen(id)}
                    >
                        <Pencil className="mr-2 size-4" />
                        Edit
                    </DropdownMenuItem>
                    <DropdownMenuItem
                        disabled={deleteMutation.isPending}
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

export const tagColumns: ColumnDef<ResponseType>[] = [
    {
        accessorKey: 'name',
        header: 'Name',
        cell: ({ row }) => {
            return (
                <TagBadge
                    name={row.original.name}
                    color={row.original.color}
                    size="sm"
                />
            );
        },
    },
    {
        accessorKey: 'tagType',
        header: 'Type',
        cell: ({ row }) => {
            const tagType = row.original.tagType || 'general';
            return <span className="capitalize">{tagType}</span>;
        },
    },
    {
        id: 'actions',
        header: () => <span className="sr-only">Actions</span>,
        enableHiding: false,
        meta: { align: 'right', cellClassName: 'w-12' },
        cell: ({ row }) => <Actions id={row.original.id} />,
    },
];
