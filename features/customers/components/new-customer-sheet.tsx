import type { z } from 'zod';

import {
    Sheet,
    SheetBody,
    SheetContent,
    SheetDescription,
    SheetHeader,
    SheetTitle,
} from '@/components/ui/sheet';
import { insertCustomerSchema } from '@/db/schema';
import { useCreateCustomer } from '@/features/customers/api/use-create-customer';
import { CustomerForm } from '@/features/customers/components/customer-form';
import { useNewCustomer } from '@/features/customers/hooks/use-new-customer';
import { useGetSettings } from '@/features/settings/api/use-get-settings';

const formSchema = insertCustomerSchema.omit({
    userId: true,
    id: true,
    isComplete: true,
    avatarImage: true,
});

type FormValues = z.input<typeof formSchema>;

export const NewCustomerSheet = () => {
    const { isOpen, onClose } = useNewCustomer();

    const createMutation = useCreateCustomer();
    const settingsQuery = useGetSettings();

    const onSubmit = (values: FormValues) => {
        createMutation.mutate(values, {
            onSuccess: () => {
                onClose();
            },
        });
    };

    const defaultCountry =
        settingsQuery.data?.defaultCustomerCountry ?? undefined;

    return (
        <Sheet open={isOpen} onOpenChange={onClose}>
            <SheetContent>
                <SheetHeader>
                    <SheetTitle>New Customer</SheetTitle>
                    <SheetDescription>
                        Create a new customer to assign to transactions.
                    </SheetDescription>
                </SheetHeader>
                <SheetBody>
                    <CustomerForm
                        onSubmit={onSubmit}
                        disabled={createMutation.isPending}
                        defaultValues={{
                            name: '',
                            friendlyName: '',
                            website: '',
                            vatNumber: '',
                            address: '',
                            contactEmail: '',
                            contactTelephone: '',
                            country: defaultCountry,
                        }}
                    />
                </SheetBody>
            </SheetContent>
        </Sheet>
    );
};
