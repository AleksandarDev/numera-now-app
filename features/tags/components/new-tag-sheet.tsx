import type { z } from 'zod';

import {
    Sheet,
    SheetBody,
    SheetContent,
    SheetDescription,
    SheetHeader,
    SheetTitle,
} from '@/components/ui/sheet';
import { insertTagSchema } from '@/db/schema';
import { useCreateTag } from '@/features/tags/api/use-create-tag';
import { TagForm } from '@/features/tags/components/tag-form';
import { useNewTag } from '@/features/tags/hooks/use-new-tag';

const formSchema = insertTagSchema.pick({
    name: true,
    color: true,
    tagType: true,
});

type FormValues = z.infer<typeof formSchema>;

export const NewTagSheet = () => {
    const { isOpen, onClose } = useNewTag();
    const mutation = useCreateTag();

    const onSubmit = (values: FormValues) => {
        mutation.mutate(values, {
            onSuccess: () => {
                onClose();
            },
        });
    };

    return (
        <Sheet open={isOpen || mutation.isPending} onOpenChange={onClose}>
            <SheetContent>
                <SheetHeader>
                    <SheetTitle>New Tag</SheetTitle>

                    <SheetDescription>
                        Create a new tag to organize your transactions.
                    </SheetDescription>
                </SheetHeader>

                <SheetBody>
                    <TagForm
                        defaultValues={{
                            name: '',
                            color: '#3b82f6',
                            tagType: 'general' as const,
                        }}
                        onSubmit={onSubmit}
                        disabled={mutation.isPending}
                    />
                </SheetBody>
            </SheetContent>
        </Sheet>
    );
};
