'use client';

import { FileType } from 'lucide-react';
import Link from 'next/link';
import { CountrySelect } from '@/components/country-select';
import { SavedIndicator } from '@/components/saved-indicator';
import { ThemeToggle } from '@/components/shell/theme-toggle';
import { buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { useGetSettings } from '@/features/settings/api/use-get-settings';
import { useUpdateSettings } from '@/features/settings/api/use-update-settings';
import { useGetDocumentTypes } from '@/features/transactions/api/use-documents';
import { settingsHref } from '../settings-sections';

// The small settings cards of the Workspace sections, moved as they were from
// the old tabbed settings page.

export function DoubleEntrySettings() {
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

export function TransactionStatusAutomationSettings() {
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

export function DefaultCustomerCountrySettings() {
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

export function AppearanceSettings() {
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

/**
 * Reconciliation can only require documents once document types exist, so
 * until then point to where they're made.
 */
export function DocumentTypesHint() {
    const { data: documentTypes, isLoading } = useGetDocumentTypes();
    if (isLoading || !documentTypes || documentTypes.length > 0) return null;

    return (
        <div className="flex flex-col gap-3 rounded-lg border border-dashed p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
                <FileType
                    className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                    aria-hidden="true"
                />
                <p className="text-sm text-muted-foreground">
                    To require documents before reconciling, first add the
                    document types you use, like invoices or receipts.
                </p>
            </div>
            <Link
                href={settingsHref('documents')}
                className={buttonVariants({
                    variant: 'outline',
                    size: 'sm',
                    className: 'shrink-0',
                })}
            >
                Add document types
            </Link>
        </div>
    );
}
