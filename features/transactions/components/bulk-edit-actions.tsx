'use client';

import { ArrowLeftRight, CircleCheck, Pencil, Tag } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { BulkEditKind } from './bulk-edit-dialog';

const ACTIONS: { kind: BulkEditKind; label: string; icon: typeof Tag }[] = [
    { kind: 'status', label: 'Status', icon: CircleCheck },
    { kind: 'tags', label: 'Tags', icon: Tag },
    { kind: 'accounts', label: 'Accounts', icon: ArrowLeftRight },
];

/** The bulk bar's changes: buttons, or one Edit menu where space is short. */
export function BulkEditActions({
    onSelect,
}: {
    onSelect: (kind: BulkEditKind) => void;
}) {
    return (
        <>
            {ACTIONS.map(({ kind, label, icon: Icon }) => (
                <Button
                    key={kind}
                    variant="ghost"
                    size="sm"
                    className="hidden md:inline-flex"
                    onClick={() => onSelect(kind)}
                >
                    <Icon aria-hidden="true" className="size-4" />
                    {label}
                </Button>
            ))}
            <DropdownMenu>
                <DropdownMenuTrigger
                    render={
                        <Button
                            variant="ghost"
                            size="sm"
                            className="md:hidden"
                        />
                    }
                >
                    <Pencil aria-hidden="true" className="size-4" />
                    Edit
                </DropdownMenuTrigger>
                <DropdownMenuContent align="center">
                    {ACTIONS.map(({ kind, label, icon: Icon }) => (
                        <DropdownMenuItem
                            key={kind}
                            onClick={() => onSelect(kind)}
                        >
                            <Icon aria-hidden="true" className="mr-2 size-4" />
                            {label}
                        </DropdownMenuItem>
                    ))}
                </DropdownMenuContent>
            </DropdownMenu>
        </>
    );
}
