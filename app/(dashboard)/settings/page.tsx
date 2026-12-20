'use client';

import type { ColumnFiltersState } from '@tanstack/react-table';
import { Loader2, Plus, Trash2 } from 'lucide-react';
import { parseAsString, useQueryState } from 'nuqs';
import { Suspense, useState } from 'react';
import { ApiKeysSettingsCard } from '@/components/api-keys-settings-card';
import { BankIntegrationCard } from '@/components/bank-integration-card';
import { CountrySelect } from '@/components/country-select';
import { DataTable } from '@/components/data-table';
import { DataTableSearch } from '@/components/data-table-search';
import { DocumentTypesSettingsCard } from '@/components/document-types-settings-card';
import { OpenFinancesSettingsCard } from '@/components/open-finances-settings-card';
import { ReconciliationSettingsCard } from '@/components/reconciliation-settings-card';
import { SavedIndicator } from '@/components/saved-indicator';
import { PageHeader, PageShell } from '@/components/shell/page-shell';
import { ThemeToggle } from '@/components/shell/theme-toggle';
import { StripeIntegrationCard } from '@/components/stripe-integration-card';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { AccountingPeriodsSettingsCard } from '@/features/accounting-periods/components/accounting-periods-settings-card';
import { YearClosingWizard } from '@/features/accounting-periods/components/year-closing-wizard';
import { AuditSettingsSection } from '@/features/audit/components/audit-settings-section';
import { useGetSettings } from '@/features/settings/api/use-get-settings';
import { useUpdateSettings } from '@/features/settings/api/use-update-settings';
import { useBulkDeleteTags } from '@/features/tags/api/use-bulk-delete-tags';
import { useGetTags } from '@/features/tags/api/use-get-tags';
import { useNewTag } from '@/features/tags/hooks/use-new-tag';
import { useOpenTag } from '@/features/tags/hooks/use-open-tag';
import { useConfirm } from '@/hooks/use-confirm';
import { tagColumns } from './tag-columns';

const settingsSectionValues = [
    'general',
    'accounting',
    'automation',
    'integrations',
    'documents',
    'audit',
] as const;

type SettingsSection = (typeof settingsSectionValues)[number];

const settingsSections: Array<{
    value: SettingsSection;
    label: string;
}> = [
    { value: 'general', label: 'General' },
    { value: 'accounting', label: 'Accounting' },
    { value: 'automation', label: 'Automation' },
    { value: 'integrations', label: 'Integrations' },
    { value: 'documents', label: 'Documents' },
    { value: 'audit', label: 'Audit' },
];

const getSettingsSection = (value: string): SettingsSection =>
    settingsSectionValues.includes(value as SettingsSection)
        ? (value as SettingsSection)
        : 'general';

function DoubleEntrySettings() {
    const settingsQuery = useGetSettings();
    const updateSettings = useUpdateSettings();

    const isLoading = settingsQuery.isLoading;
    const doubleEntryMode = settingsQuery.data?.doubleEntryMode ?? false;

    const handleToggle = (checked: boolean) => {
        updateSettings.mutate({ doubleEntryMode: checked });
    };

    return (
        <Card>
            <CardHeader>
                <CardTitle className="flex items-center gap-2">
                    Accounting Mode
                    <SavedIndicator mutation={updateSettings} />
                </CardTitle>
                <p className="text-sm text-muted-foreground">
                    Configure how transactions are recorded in your system
                </p>
            </CardHeader>
            <CardContent className="space-y-4">
                <div className="flex items-center justify-between space-x-2">
                    <div className="flex-1">
                        <Label htmlFor="double-entry-mode">
                            Double-Entry Bookkeeping
                        </Label>
                        <p className="text-xs text-muted-foreground">
                            When enabled, all transactions must have both credit
                            and debit accounts
                        </p>
                    </div>
                    <Switch
                        id="double-entry-mode"
                        checked={doubleEntryMode}
                        onCheckedChange={handleToggle}
                        disabled={isLoading || updateSettings.isPending}
                    />
                </div>
            </CardContent>
        </Card>
    );
}

function TransactionStatusAutomationSettings() {
    const settingsQuery = useGetSettings();
    const updateSettings = useUpdateSettings();

    const isLoading = settingsQuery.isLoading;
    const autoDraftToPending = settingsQuery.data?.autoDraftToPending ?? false;

    const handleToggle = (checked: boolean) => {
        updateSettings.mutate({ autoDraftToPending: checked });
    };

    return (
        <Card>
            <CardHeader>
                <CardTitle className="flex items-center gap-2">
                    Transaction Status
                    <SavedIndicator mutation={updateSettings} />
                </CardTitle>
                <p className="text-sm text-muted-foreground">
                    Configure automatic status changes
                </p>
            </CardHeader>
            <CardContent className="space-y-4">
                <div className="flex items-center justify-between space-x-2">
                    <div className="flex-1">
                        <Label htmlFor="auto-draft-to-pending">
                            Auto Draft &gt; Pending
                        </Label>
                        <p className="text-xs text-muted-foreground">
                            When enabled, a draft transaction will automatically
                            move to Pending once required fields are filled and
                            validation passes.
                        </p>
                    </div>
                    <Switch
                        id="auto-draft-to-pending"
                        checked={autoDraftToPending}
                        onCheckedChange={handleToggle}
                        disabled={isLoading || updateSettings.isPending}
                    />
                </div>
            </CardContent>
        </Card>
    );
}

function DefaultCustomerCountrySettings() {
    const settingsQuery = useGetSettings();
    const updateSettings = useUpdateSettings();

    const isLoading = settingsQuery.isLoading;
    const defaultCustomerCountry =
        settingsQuery.data?.defaultCustomerCountry ?? null;

    const handleChange = (value: string) => {
        updateSettings.mutate({ defaultCustomerCountry: value || null });
    };

    return (
        <Card>
            <CardHeader>
                <CardTitle className="flex items-center gap-2">
                    Default Customer Country
                    <SavedIndicator mutation={updateSettings} />
                </CardTitle>
                <p className="text-sm text-muted-foreground">
                    Set the default country for new customers
                </p>
            </CardHeader>
            <CardContent className="space-y-4">
                <div className="flex items-center justify-between space-x-2">
                    <div className="flex-1">
                        <Label htmlFor="default-customer-country">
                            Country
                        </Label>
                        <p
                            id="default-customer-country-hint"
                            className="text-xs text-muted-foreground"
                        >
                            New customers will be assigned this country by
                            default
                        </p>
                    </div>
                    <CountrySelect
                        id="default-customer-country"
                        aria-describedby="default-customer-country-hint"
                        value={defaultCustomerCountry}
                        onChange={handleChange}
                        disabled={isLoading || updateSettings.isPending}
                        className="w-[250px]"
                    />
                </div>
            </CardContent>
        </Card>
    );
}

function AppearanceSettings() {
    return (
        <Card>
            <CardHeader>
                <CardTitle>Appearance</CardTitle>
                <p className="text-sm text-muted-foreground">
                    Choose how Numera looks on this device
                </p>
            </CardHeader>
            <CardContent>
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                        <p className="text-sm font-medium">Theme</p>
                        <p className="text-xs text-muted-foreground">
                            System follows your device&apos;s light or dark
                            setting
                        </p>
                    </div>
                    <ThemeToggle showLabels />
                </div>
            </CardContent>
        </Card>
    );
}

function TagsSection() {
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
        <Card>
            <CardHeader className="gap-y-2 lg:flex-row lg:items-center lg:justify-between">
                <CardTitle>Tags</CardTitle>
                <Button variant="secondary" onClick={newTag.onOpen} size="sm">
                    <Plus className="size-4 mr-2" />
                    Add new
                </Button>
            </CardHeader>
            <CardContent>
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
                                        { ids: selected.map((tag) => tag.id) },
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
    );
}

function SettingsSections() {
    const [sectionParam, setSectionParam] = useQueryState(
        'section',
        parseAsString.withDefault('general'),
    );
    const selectedSection = getSettingsSection(sectionParam);

    const handleSectionChange = (value: string | null) => {
        if (!value) return;
        const nextSection = getSettingsSection(value);
        void setSectionParam(nextSection === 'general' ? null : nextSection);
    };

    return (
        <Tabs
            value={selectedSection}
            onValueChange={handleSectionChange}
            className="space-y-4"
        >
            <TabsList className="grid h-auto w-full grid-cols-2 gap-1 p-1 sm:grid-cols-3 lg:inline-flex lg:w-auto">
                {settingsSections.map((section) => (
                    <TabsTrigger
                        key={section.value}
                        value={section.value}
                        className="w-full lg:w-auto"
                    >
                        {section.label}
                    </TabsTrigger>
                ))}
            </TabsList>

            <TabsContent value="general" className="mt-0 space-y-4">
                <AppearanceSettings />
                <DefaultCustomerCountrySettings />
                <TagsSection />
            </TabsContent>
            <TabsContent value="accounting" className="mt-0 space-y-4">
                <DoubleEntrySettings />
                <AccountingPeriodsSettingsCard />
            </TabsContent>
            <TabsContent value="automation" className="mt-0 space-y-4">
                <TransactionStatusAutomationSettings />
                <ReconciliationSettingsCard />
            </TabsContent>
            <TabsContent value="integrations" className="mt-0 space-y-4">
                <ApiKeysSettingsCard />
                <StripeIntegrationCard />
                <BankIntegrationCard />
                <OpenFinancesSettingsCard />
            </TabsContent>
            <TabsContent value="documents" className="mt-0 space-y-4">
                <DocumentTypesSettingsCard />
            </TabsContent>
            <TabsContent value="audit" className="mt-0">
                <AuditSettingsSection />
            </TabsContent>
        </Tabs>
    );
}

export default function SettingsPage() {
    return (
        <PageShell>
            <PageHeader title="Settings" />
            <Suspense
                fallback={
                    <div className="flex h-[500px] w-full items-center justify-center">
                        <Loader2 className="size-6 animate-spin text-muted-foreground" />
                    </div>
                }
            >
                <SettingsSections />
            </Suspense>
            <YearClosingWizard />
        </PageShell>
    );
}
