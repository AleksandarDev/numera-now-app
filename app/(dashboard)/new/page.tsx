'use client';

import { Card, CardContent } from '@signalco/ui-primitives/Card';
import { Loader2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { Suspense, useState } from 'react';
import { InvoiceImport } from '@/components/invoice-import';
import { PageHeader, PageShell } from '@/components/shell/page-shell';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useCreateCustomer } from '@/features/customers/api/use-create-customer';
import { useCreateTag } from '@/features/tags/api/use-create-tag';
import { useGetTags } from '@/features/tags/api/use-get-tags';
import { useCreateUnifiedTransaction } from '@/features/transactions/api/use-create-unified-transaction';
import {
    toCreateTransactionInput,
    UnifiedEditTransactionForm,
    type UnifiedEditTransactionFormValues,
} from '@/features/transactions/components/unified-edit-transaction-form';
import { useOpenTransaction } from '@/features/transactions/hooks/use-open-transaction';

function NewTransactionContent() {
    const router = useRouter();
    const [activeTab, setActiveTab] = useState('details');
    const { onOpen: onOpenTransaction } = useOpenTransaction();

    const createMutation = useCreateUnifiedTransaction();
    const tagMutation = useCreateTag();
    const tagQuery = useGetTags();
    const tagOptions = (tagQuery.data ?? []).map((tag) => ({
        label: tag.name,
        value: tag.id,
        color: tag.color,
    }));

    const customerMutation = useCreateCustomer();

    const onCreateTag = (name: string) => tagMutation.mutate({ name });
    const onCreateCustomer = (name: string) =>
        customerMutation.mutateAsync({ name }).then((response) => {
            if ('data' in response) {
                return response.data.id;
            }

            throw new Error(response.error ?? 'Failed to create customer.');
        });

    const isPending =
        createMutation.isPending ||
        tagMutation.isPending ||
        customerMutation.isPending;
    const isLoading = tagQuery.isLoading;

    const onSubmit = (values: UnifiedEditTransactionFormValues) => {
        createMutation.mutate(toCreateTransactionInput(values), {
            onSuccess: () => {
                router.push('/transactions');
            },
        });
    };

    const handleImportComplete = () => {
        router.push('/transactions');
    };

    return (
        <PageShell>
            <PageHeader
                back={{ href: '/transactions', label: 'Transactions' }}
                title="New transaction"
            />
            <Card>
                <CardContent noHeader className="space-y-4">
                    {isLoading ? (
                        <div className="flex h-[500px] w-full items-center justify-center">
                            <Loader2 className="size-6 animate-spin text-muted-foreground" />
                        </div>
                    ) : (
                        <Tabs
                            value={activeTab}
                            onValueChange={(value) => {
                                if (value) setActiveTab(value);
                            }}
                            className="w-full"
                        >
                            <TabsList className="w-full max-w-md">
                                <TabsTrigger value="details" className="flex-1">
                                    Manual Entry
                                </TabsTrigger>
                                <TabsTrigger value="import" className="flex-1">
                                    Import from ZIP
                                </TabsTrigger>
                            </TabsList>

                            <TabsContent value="details" className="mt-6">
                                <UnifiedEditTransactionForm
                                    disabled={isPending}
                                    tagOptions={tagOptions}
                                    onCreateTag={onCreateTag}
                                    onCreateCustomer={onCreateCustomer}
                                    onSubmit={onSubmit}
                                />
                            </TabsContent>

                            <TabsContent value="import" className="mt-6">
                                <InvoiceImport
                                    onComplete={handleImportComplete}
                                    onOpenTransaction={onOpenTransaction}
                                />
                            </TabsContent>
                        </Tabs>
                    )}
                </CardContent>
            </Card>
        </PageShell>
    );
}

export default function NewTransactionPage() {
    return (
        <Suspense
            fallback={
                <PageShell>
                    <Card>
                        <CardContent className="flex h-[500px] w-full items-center justify-center">
                            <Loader2 className="size-6 animate-spin text-muted-foreground" />
                        </CardContent>
                    </Card>
                </PageShell>
            }
        >
            <NewTransactionContent />
        </Suspense>
    );
}
