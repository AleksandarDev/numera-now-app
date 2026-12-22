'use client';

import { Plus, Trash2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
    useCreateDocumentType,
    useDeleteDocumentType,
    useGetDocumentTypes,
    useUpdateDocumentType,
} from '@/features/transactions/api/use-documents';
import { useConfirm } from '@/hooks/use-confirm';

export function DocumentTypesSettingsCard() {
    const [dialogOpen, setDialogOpen] = useState(false);
    const [editingId, setEditingId] = useState<string | null>(null);
    const [formData, setFormData] = useState({
        name: '',
        description: '',
    });

    const {
        data: documentTypes = [],
        isLoading,
        refetch,
    } = useGetDocumentTypes();
    const createDocumentType = useCreateDocumentType();
    const updateDocumentType = useUpdateDocumentType();
    const deleteDocumentType = useDeleteDocumentType();
    const save = editingId ? updateDocumentType : createDocumentType;
    const saving = useRef(false);

    const handleOpenDialog = (docType?: (typeof documentTypes)[0]) => {
        if (docType) {
            updateDocumentType.reset();
            setEditingId(docType.id);
            setFormData({
                name: docType.name,
                description: docType.description || '',
            });
        } else {
            createDocumentType.reset();
            setEditingId(null);
            setFormData({
                name: '',
                description: '',
            });
        }
        setDialogOpen(true);
    };

    const saveDocumentType = async () => {
        // A second submit can arrive before the mutation renders as pending.
        if (saving.current) return;
        saving.current = true;
        try {
            if (editingId) {
                await updateDocumentType.mutateAsync({
                    id: editingId,
                    ...formData,
                });
                toast.success('Document type updated');
            } else {
                await createDocumentType.mutateAsync(formData);
                toast.success('Document type created');
            }

            setDialogOpen(false);
            refetch();
        } catch {
            // The mutation error is shown inline. Keep both controlled fields
            // intact when React resets the form after the action resolves.
        } finally {
            saving.current = false;
        }
    };

    const [ConfirmDeleteDialog, confirmDelete] = useConfirm(
        'Delete document type?',
        'This can’t be undone. A type that documents still use can’t be deleted.',
        { confirmLabel: 'Delete', destructive: true },
    );

    const handleDelete = async (id: string) => {
        if (!(await confirmDelete())) return;

        try {
            await deleteDocumentType.mutateAsync(id);
            toast.success('Document type deleted');
            refetch();
        } catch (error) {
            toast.error(
                error instanceof Error
                    ? error.message
                    : 'Couldn’t delete the document type',
            );
        }
    };

    if (isLoading) {
        return <div>Loading document types...</div>;
    }

    return (
        <Card>
            <ConfirmDeleteDialog />
            <CardHeader>
                <CardTitle>Document Types</CardTitle>
                <p className="text-sm text-muted-foreground">
                    Define document types that can be attached to transactions
                    (e.g., Receipt, Invoice, Contract).
                </p>
            </CardHeader>
            <CardContent className="space-y-4">
                <Dialog
                    open={dialogOpen}
                    onOpenChange={(open, details) => {
                        if (!open && saving.current) {
                            details.cancel();
                            return;
                        }
                        setDialogOpen(open);
                    }}
                >
                    <DialogTrigger
                        render={
                            <Button
                                variant="secondary"
                                onClick={() => handleOpenDialog()}
                            />
                        }
                    >
                        <Plus className="h-4 w-4 mr-2" />
                        Add Document Type
                    </DialogTrigger>

                    <DialogContent>
                        <DialogHeader>
                            <DialogTitle>
                                {editingId
                                    ? 'Edit Document Type'
                                    : 'Create Document Type'}
                            </DialogTitle>
                        </DialogHeader>

                        <form
                            action={saveDocumentType}
                            onChange={() => {
                                if (save.isError) save.reset();
                            }}
                            className="space-y-4"
                        >
                            <div>
                                <Label htmlFor="name">Name *</Label>
                                <Input
                                    id="name"
                                    required
                                    pattern=".*\S.*"
                                    title="Enter a name that isn’t just spaces."
                                    disabled={save.isPending}
                                    value={formData.name}
                                    onChange={(e) =>
                                        setFormData({
                                            ...formData,
                                            name: e.target.value,
                                        })
                                    }
                                    placeholder="e.g., Receipt, Invoice, Contract"
                                />
                            </div>

                            <div>
                                <Label htmlFor="description">Description</Label>
                                <Input
                                    id="description"
                                    disabled={save.isPending}
                                    value={formData.description}
                                    onChange={(e) =>
                                        setFormData({
                                            ...formData,
                                            description: e.target.value,
                                        })
                                    }
                                    placeholder="Optional description"
                                />
                            </div>

                            <span role="status" className="sr-only">
                                {save.isPending && 'Saving document type…'}
                            </span>
                            {save.isError && (
                                <p
                                    id="document-type-error"
                                    role="alert"
                                    className="text-sm text-destructive"
                                >
                                    {save.error.message}
                                </p>
                            )}
                            <Button
                                type="submit"
                                variant="secondary"
                                loading={save.isPending}
                                aria-describedby={
                                    save.isError
                                        ? 'document-type-error'
                                        : undefined
                                }
                            >
                                {save.isError
                                    ? 'Retry'
                                    : editingId
                                      ? 'Update'
                                      : 'Create'}
                            </Button>
                        </form>
                    </DialogContent>
                </Dialog>

                <div className="space-y-2">
                    {documentTypes.length === 0 ? (
                        <p className="text-sm text-muted-foreground">
                            No document types created yet.
                        </p>
                    ) : (
                        documentTypes.map((docType) => (
                            <div
                                key={docType.id}
                                className="flex items-start justify-between p-3 border rounded-lg"
                            >
                                <div className="flex-1">
                                    <p className="font-medium">
                                        {docType.name}
                                    </p>
                                    {docType.description && (
                                        <p className="text-sm text-muted-foreground">
                                            {docType.description}
                                        </p>
                                    )}
                                </div>

                                <div className="flex items-center gap-2">
                                    <Button
                                        size="sm"
                                        variant="outline"
                                        onClick={() =>
                                            handleOpenDialog(docType)
                                        }
                                    >
                                        Edit
                                    </Button>
                                    <Button
                                        size="sm"
                                        variant="ghost"
                                        aria-label="Delete document type"
                                        // Not returned: the button would show a
                                        // spinner while the confirm dialog is open.
                                        onClick={() => {
                                            void handleDelete(docType.id);
                                        }}
                                        disabled={deleteDocumentType.isPending}
                                    >
                                        <Trash2 className="h-4 w-4 text-destructive" />
                                    </Button>
                                </div>
                            </div>
                        ))
                    )}
                </div>
            </CardContent>
        </Card>
    );
}
