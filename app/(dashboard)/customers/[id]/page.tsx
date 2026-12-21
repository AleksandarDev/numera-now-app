'use client';

import { Building2, Pencil, TriangleAlert, UserX } from 'lucide-react';
import Link from 'next/link';
import { parseAsStringLiteral, useQueryState } from 'nuqs';
import { use } from 'react';
import { CardSkeleton } from '@/components/card-skeleton';
import { DateFilter } from '@/components/date-filter';
import { EmptyState } from '@/components/empty-state';
import { PageHeader, PageShell } from '@/components/shell/page-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useGetCustomer } from '@/features/customers/api/use-get-customer';
import { CustomerAvatar } from '@/features/customers/components/customer-avatar';
import { CustomerHistory } from '@/features/customers/components/customer-history';
import { CustomerIbansManager } from '@/features/customers/components/customer-ibans-manager';
import { CustomerWebsiteLink } from '@/features/customers/components/customer-website-link';
import { useOpenCustomer } from '@/features/customers/hooks/use-open-customer';
import { getCountryByCode } from '@/lib/countries';
import { CustomerDocuments } from './customer-documents';
import { CustomerKpis } from './customer-kpis';
import { CustomerTransactions } from './customer-transactions';

const TABS = ['transactions', 'documents', 'bank-accounts', 'history'] as const;
type Tab = (typeof TABS)[number];

const isTab = (value: unknown): value is Tab => TABS.includes(value as Tab);

const BACK = { href: '/customers', label: 'Customers' };

type Props = {
    params: Promise<{
        id: string;
    }>;
};

export default function CustomerPage({ params }: Props) {
    const { id } = use(params);
    const customerQuery = useGetCustomer(id);
    const { onOpen } = useOpenCustomer();
    const [tab, setTab] = useQueryState(
        'tab',
        parseAsStringLiteral(TABS).withDefault('transactions'),
    );

    if (customerQuery.isLoading) {
        return (
            <PageShell>
                <CardSkeleton rows={6} />
            </PageShell>
        );
    }

    if (customerQuery.isError) {
        return (
            <PageShell>
                <PageHeader back={BACK} title="Customer" />
                <Card>
                    <EmptyState
                        icon={TriangleAlert}
                        title="Couldn’t load this customer"
                        description="Check your connection and try again."
                        action={
                            <Button
                                variant="outline"
                                size="sm"
                                onClick={() => customerQuery.refetch()}
                            >
                                Try again
                            </Button>
                        }
                    />
                </Card>
            </PageShell>
        );
    }

    const customer = customerQuery.data;

    if (!customer) {
        return (
            <PageShell>
                <PageHeader back={BACK} title="Customer not found" />
                <Card>
                    <EmptyState
                        icon={UserX}
                        title="This customer doesn’t exist"
                        description="It may have been deleted, or the link is wrong."
                        action={
                            <Button
                                variant="outline"
                                size="sm"
                                render={<Link href="/customers" />}
                            >
                                Back to customers
                            </Button>
                        }
                    />
                </Card>
            </PageShell>
        );
    }

    const displayName = customer.friendlyName || customer.name;
    const country = customer.country
        ? getCountryByCode(customer.country)
        : undefined;
    const details = [
        customer.friendlyName && customer.friendlyName !== customer.name ? (
            <span key="name">{customer.name}</span>
        ) : null,
        customer.vatNumber ? (
            <span key="vat">VAT {customer.vatNumber}</span>
        ) : null,
        customer.country ? (
            <span key="country">
                {country ? `${country.flag} ${country.name}` : customer.country}
            </span>
        ) : null,
        customer.website ? (
            <CustomerWebsiteLink key="website" website={customer.website} />
        ) : null,
    ].filter(Boolean);

    return (
        <PageShell>
            <PageHeader
                back={BACK}
                title={
                    <span className="flex min-w-0 items-center gap-3">
                        <CustomerAvatar customer={customer} size="lg" />
                        <span className="truncate">{displayName}</span>
                    </span>
                }
                description={
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                        {details}
                        {customer.isOwnFirm && (
                            <Badge variant="secondary">
                                <Building2
                                    aria-hidden="true"
                                    className="mr-1 size-3"
                                />
                                Own firm
                            </Badge>
                        )}
                        {!customer.isComplete && (
                            <Badge variant="destructive">
                                <TriangleAlert
                                    aria-hidden="true"
                                    className="mr-1 size-3"
                                />
                                Incomplete
                            </Badge>
                        )}
                    </div>
                }
                period={<DateFilter />}
                actions={
                    <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => onOpen(customer.id)}
                    >
                        <Pencil aria-hidden="true" className="mr-2 size-4" />
                        Edit
                    </Button>
                }
            />

            <CustomerKpis customerId={customer.id} />

            <Tabs
                value={tab}
                onValueChange={(value) => {
                    if (isTab(value)) void setTab(value);
                }}
            >
                {/* Scrolls sideways on phones, without a scrollbar under the tabs. */}
                <div className="-mx-3 overflow-x-auto px-3 [scrollbar-width:none] sm:mx-0 sm:px-0 [&::-webkit-scrollbar]:hidden">
                    <TabsList aria-label="Customer sections">
                        <TabsTrigger value="transactions">
                            Transactions
                        </TabsTrigger>
                        <TabsTrigger value="documents">Documents</TabsTrigger>
                        <TabsTrigger value="bank-accounts">
                            Bank accounts
                        </TabsTrigger>
                        <TabsTrigger value="history">History</TabsTrigger>
                    </TabsList>
                </div>
                <Card className="mt-3">
                    <CardContent className="pt-2">
                        <TabsContent value="transactions" className="mt-0">
                            <CustomerTransactions customerId={customer.id} />
                        </TabsContent>
                        <TabsContent value="documents" className="mt-0">
                            <CustomerDocuments customerId={customer.id} />
                        </TabsContent>
                        <TabsContent value="bank-accounts" className="mt-0">
                            <div className="max-w-xl pt-4">
                                <CustomerIbansManager
                                    customerId={customer.id}
                                />
                            </div>
                        </TabsContent>
                        <TabsContent value="history" className="mt-0">
                            <div className="max-w-2xl pt-4">
                                <CustomerHistory customerId={customer.id} />
                            </div>
                        </TabsContent>
                    </CardContent>
                </Card>
            </Tabs>
        </PageShell>
    );
}
