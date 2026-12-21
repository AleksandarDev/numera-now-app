'use client';

import type { ColumnFiltersState } from '@tanstack/react-table';
import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { DataTable } from '@/components/data-table';
import { DataTableSearch } from '@/components/data-table-search';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { SettingsSection } from '@/features/settings/components/settings-section';
import { useBulkDeleteTags } from '@/features/tags/api/use-bulk-delete-tags';
import { useGetTags } from '@/features/tags/api/use-get-tags';
import { useNewTag } from '@/features/tags/hooks/use-new-tag';
import { useOpenTag } from '@/features/tags/hooks/use-open-tag';
import { useConfirm } from '@/hooks/use-confirm';
import { tagColumns } from './tag-columns';

export function TagsSettings() {
    const newTag = useNewTag();
    const { onOpen: openTag } = useOpenTag();
    const deleteTags = useBulkDeleteTags();
    const tagsQuery = useGetTags();
    const [columnFilters, setColumnFilters] = useState<ColumnFiltersState>([]);
    const [ConfirmDeleteDialog, confirmDelete] = useConfirm(
        'Delete the selected tags?',
        'They’re removed from every transaction. This can’t be undone.',
        { confirmLabel: 'Delete', destructive: true },
    );

    return (
        <SettingsSection
            slug="tags"
            actions={
                <Button variant="secondary" onClick={newTag.onOpen} size="sm">
                    <Plus className="size-4 mr-2" />
                    New tag
                </Button>
            }
        >
            <Card>
                <CardContent className="pt-2">
                    <ConfirmDeleteDialog />
                    <DataTable
                        paginationKey="settingsTags"
                        columns={tagColumns}
                        data={tagsQuery.data ?? []}
                        getRowId={(tag) => tag.id}
                        isLoading={tagsQuery.isLoading}
                        busy={deleteTags.isPending}
                        onRowClick={(row) => openTag(row.original.id)}
                        columnFilters={columnFilters}
                        onColumnFiltersChange={setColumnFilters}
                        toolbar={
                            <DataTableSearch
                                filterKey="name"
                                placeholder="Search tags..."
                                columnFilters={columnFilters}
                                onColumnFiltersChange={setColumnFilters}
                            />
                        }
                        bulkActions={(selected, clearSelection) => (
                            <Button
                                variant="ghost"
                                size="sm"
                                className="text-destructive hover:text-destructive"
                                // Not returned: the button would show a spinner
                                // while the confirm dialog is open.
                                onClick={() => {
                                    void confirmDelete().then((ok) => {
                                        if (!ok) return;
                                        deleteTags.mutate(
                                            {
                                                ids: selected.map(
                                                    (tag) => tag.id,
                                                ),
                                            },
                                            { onSuccess: clearSelection },
                                        );
                                    });
                                }}
                            >
                                <Trash2 aria-hidden="true" className="size-4" />
                                Delete
                            </Button>
                        )}
                    />
                </CardContent>
            </Card>
        </SettingsSection>
    );
}
