import { Loader2 } from 'lucide-react';
import type { z } from 'zod';
import {
    Sheet,
    SheetContent,
    SheetDescription,
    SheetHeader,
    SheetTitle,
} from '@/components/ui/sheet';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { insertCustomerSchema } from '@/db/schema';
import { useDeleteCustomer } from '@/features/customers/api/use-delete-customer';
import { useEditCustomer } from '@/features/customers/api/use-edit-customer';
import { useGetCustomer } from '@/features/customers/api/use-get-customer';
import { CustomerForm } from '@/features/customers/components/customer-form';
import { CustomerHistory } from '@/features/customers/components/customer-history';
import { CustomerIbansManager } from '@/features/customers/components/customer-ibans-manager';
import { useOpenCustomer } from '@/features/customers/hooks/use-open-customer';

const formSchema = insertCustomerSchema.omit({
    userId: true,
    id: true,
    isComplete: true,
    isDeleted: true,
    deletedAt: true,
    deletedBy: true,
    deleteReason: true,
    restoredAt: true,
    restoredBy: true,
    restoreReason: true,
    avatarImage: true,
});

type FormValues = z.input<typeof formSchema>;

export const EditCustomerSheet = () => {
    const { isOpen, onClose, id } = useOpenCustomer();

    const customerQuery = useGetCustomer(id);
    const editMutation = useEditCustomer(id);
    const deleteMutation = useDeleteCustomer(id);

    const isPending = editMutation.isPending || deleteMutation.isPending;

    const isLoading = customerQuery.isLoading;

    const onSubmit = (values: FormValues) => {
        editMutation.mutate(values, {
            onSuccess: () => {
                onClose();
            },
        });
    };

    // Deletes at once; the toast offers Undo.
    const onDelete = () => {
        deleteMutation.mutate(undefined, {
            onSuccess: () => {
                onClose();
            },
        });
    };

    const defaultValues = customerQuery.data
        ? {
              name: customerQuery.data.name,
              friendlyName: customerQuery.data.friendlyName,
              website: customerQuery.data.website,
              vatNumber: customerQuery.data.vatNumber,
              address: customerQuery.data.address,
              contactEmail: customerQuery.data.contactEmail,
              contactTelephone: customerQuery.data.contactTelephone,
              country: customerQuery.data.country,
              isOwnFirm: customerQuery.data.isOwnFirm,
          }
        : {
              name: '',
              friendlyName: '',
              website: '',
              vatNumber: '',
              address: '',
              contactEmail: '',
              contactTelephone: '',
              country: undefined,
              isOwnFirm: false,
          };

    return (
        <Sheet open={isOpen} onOpenChange={onClose}>
            <SheetContent>
                <SheetHeader>
                    <SheetTitle>Edit Customer</SheetTitle>
                    <SheetDescription>
                        Edit an existing customer.
                    </SheetDescription>
                </SheetHeader>
                {isLoading ? (
                    <div className="absolute inset-0 flex items-center justify-center">
                        <Loader2 className="size-4 text-muted-foreground animate-spin" />
                    </div>
                ) : (
                    <Tabs
                        defaultValue="details"
                        className="flex-1 flex flex-col overflow-hidden"
                    >
                        <div className="px-6 mb-4">
                            <TabsList className="w-full">
                                <TabsTrigger value="details" className="flex-1">
                                    Details
                                </TabsTrigger>
                                <TabsTrigger value="ibans" className="flex-1">
                                    Bank Accounts
                                </TabsTrigger>
                                <TabsTrigger value="history" className="flex-1">
                                    History
                                </TabsTrigger>
                            </TabsList>
                        </div>
                        <TabsContent
                            value="details"
                            className="flex-1 overflow-y-auto px-6 mt-0"
                        >
                            <CustomerForm
                                id={id}
                                defaultValues={defaultValues}
                                onSubmit={onSubmit}
                                onDelete={onDelete}
                                disabled={isPending}
                            />
                        </TabsContent>
                        <TabsContent
                            value="ibans"
                            className="flex-1 overflow-y-auto px-6 mt-0"
                        >
                            {id ? (
                                <CustomerIbansManager
                                    customerId={id}
                                    disabled={isPending}
                                />
                            ) : (
                                <div className="flex items-center justify-center py-12">
                                    <p className="text-sm text-muted-foreground">
                                        Save the customer first to manage bank
                                        accounts.
                                    </p>
                                </div>
                            )}
                        </TabsContent>
                        <TabsContent
                            value="history"
                            className="flex-1 overflow-y-auto px-6 mt-0"
                        >
                            <CustomerHistory
                                customerId={id}
                                disabled={isPending}
                            />
                        </TabsContent>
                    </Tabs>
                )}
            </SheetContent>
        </Sheet>
    );
};
