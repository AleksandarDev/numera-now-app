'use client';

import { useAuth } from '@clerk/nextjs';
import { Check, Copy, ExternalLink, Info, Loader2, Share2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { SavedIndicator } from '@/components/saved-indicator';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { useGetOpenFinancesSettings } from '@/features/open-finances/api/use-get-open-finances-settings';
import { useUpdateOpenFinancesSettings } from '@/features/open-finances/api/use-update-open-finances-settings';
import { OpenFinancesPreview } from '@/features/open-finances/components/open-finances-preview';
import {
    type MetricKey,
    PREVIEW_FRAMES,
    parseExposedMetrics,
    toggleExposedMetric,
} from '@/features/open-finances/open-finances';
import { useConfirm } from '@/hooks/use-confirm';

// Title and description are edited locally and saved when the field loses
// focus, instead of sending a request (and a toast) on every keystroke.
// The draft is dropped once the server returns the saved value, and the
// preview shows it while it's typed.
function useBlurSavedText(serverValue: string, save: (value: string) => void) {
    const [draft, setDraft] = useState<string | null>(null);

    useEffect(() => {
        if (draft !== null && draft === serverValue) setDraft(null);
    }, [draft, serverValue]);

    return {
        value: draft ?? serverValue,
        onChange: (
            e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
        ) => setDraft(e.target.value),
        onBlur: () => {
            if (draft !== null && draft !== serverValue) save(draft);
        },
    };
}

type TextField = ReturnType<typeof useBlurSavedText>;

function PageInformationFields({
    title,
    description,
}: {
    title: TextField;
    description: TextField;
}) {
    return (
        <div className="space-y-2">
            <Input
                placeholder="e.g., Our Financial Transparency"
                aria-label="Page title"
                {...title}
            />
            <Textarea
                placeholder="Optional description for your transparency page"
                aria-label="Page description"
                rows={3}
                {...description}
            />
        </div>
    );
}

export function OpenFinancesSettingsCard() {
    const { userId } = useAuth();
    const { data: settings, isLoading } = useGetOpenFinancesSettings();
    const updateSettings = useUpdateOpenFinancesSettings();

    const [copied, setCopied] = useState(false);
    const [ConfirmPublishDialog, confirmPublish] = useConfirm(
        'Make your finances public?',
        'Anyone with the link will be able to see the metrics you choose to share.',
        { confirmLabel: 'Make public' },
    );

    // A switch shows its new state while it saves, and goes back if the
    // save fails (TanStack Query's optimistic update through `variables`).
    const pending = updateSettings.isPending
        ? updateSettings.variables
        : undefined;
    const exposedMetrics = parseExposedMetrics(
        pending?.exposedMetrics ?? settings?.exposedMetrics,
    );
    const isEnabled = pending?.isEnabled ?? settings?.isEnabled ?? false;
    const allowEmbedding =
        pending?.allowEmbedding ?? settings?.allowEmbedding ?? true;

    const title = useBlurSavedText(settings?.pageTitle ?? '', (value) =>
        updateSettings.mutate({ pageTitle: value }),
    );
    const description = useBlurSavedText(
        settings?.pageDescription ?? '',
        (value) => updateSettings.mutate({ pageDescription: value }),
    );

    const handleToggleEnabled = async (checked: boolean) => {
        if (checked && !(await confirmPublish())) return;
        updateSettings.mutate({ isEnabled: checked });
    };

    const handleToggleEmbedding = (checked: boolean) => {
        updateSettings.mutate({ allowEmbedding: checked });
    };

    const handleToggleMetric = (metric: MetricKey) => {
        updateSettings.mutate({
            exposedMetrics: JSON.stringify(
                toggleExposedMetric(exposedMetrics, metric),
            ),
        });
    };

    const embedUrl = userId
        ? `${typeof window !== 'undefined' ? window.location.origin : ''}/open-finances/${userId}`
        : '';
    const embedCode = embedUrl
        ? `<iframe src="${embedUrl}" width="100%" height="${PREVIEW_FRAMES.embed.height}" frameborder="0" style="border: 1px solid #e5e7eb; border-radius: 8px;"></iframe>`
        : '';

    const copyToClipboard = (text: string) => {
        navigator.clipboard.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
    };

    if (isLoading) {
        return (
            <Card>
                <CardHeader>
                    <CardTitle>Open Finances</CardTitle>
                    <p className="text-sm text-muted-foreground">Loading...</p>
                </CardHeader>
                <CardContent>
                    <div className="flex items-center justify-center py-8">
                        <Loader2 className="size-6 animate-spin text-muted-foreground" />
                    </div>
                </CardContent>
            </Card>
        );
    }

    return (
        // The preview sits beside the form only from `xl`: with the app and
        // settings sidebars open, the section is about 450px wide at `lg`.
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2 xl:items-start">
            <Card>
                <ConfirmPublishDialog />
                <CardHeader>
                    <CardTitle className="flex items-center gap-2">
                        Open Finances
                        <SavedIndicator mutation={updateSettings} />
                    </CardTitle>
                    <p className="text-sm text-muted-foreground">
                        Share selected financial data publicly with
                        transparency. Control what information is visible and
                        how it's displayed.
                    </p>
                </CardHeader>
                <CardContent className="space-y-6">
                    {/* Enable/Disable */}
                    <div className="flex items-center justify-between space-x-2">
                        <div className="flex-1">
                            <Label htmlFor="open-finances-enabled">
                                Enable Open Finances
                            </Label>
                            <p className="text-xs text-muted-foreground">
                                Make your financial transparency page publicly
                                accessible
                            </p>
                        </div>
                        <Switch
                            id="open-finances-enabled"
                            checked={isEnabled}
                            onCheckedChange={handleToggleEnabled}
                            disabled={updateSettings.isPending}
                        />
                    </div>

                    {/* Instructions - Always visible */}
                    {!isEnabled && (
                        <div className="rounded-lg border border-info/30 bg-info-soft p-4 space-y-2">
                            <div className="flex items-start gap-2">
                                <Info className="size-5 text-info mt-0.5 flex-shrink-0" />
                                <div className="space-y-2">
                                    <p className="text-sm font-medium text-info">
                                        How to Share Your Financial Transparency
                                    </p>
                                    <ol className="text-xs text-foreground space-y-1 list-decimal list-inside">
                                        <li>
                                            Set the title and choose the metrics
                                            to share below
                                        </li>
                                        <li>
                                            Check the preview; values are
                                            calculated from your transactions
                                        </li>
                                        <li>
                                            Enable Open Finances using the
                                            toggle above
                                        </li>
                                        <li>
                                            Copy the public URL to share
                                            directly, or use the embed code to
                                            add it to your website
                                        </li>
                                    </ol>
                                    <p className="text-xs text-muted-foreground mt-2">
                                        Your public page will be available at:{' '}
                                        <code className="bg-info/10 px-1 py-0.5 rounded text-foreground">
                                            {embedUrl ||
                                                '/open-finances/[your-user-id]'}
                                        </code>
                                    </p>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* Page Information */}
                    <div className="space-y-3">
                        <Label>Page Information</Label>
                        <PageInformationFields
                            title={title}
                            description={description}
                        />
                    </div>

                    {/* Metrics Configuration */}
                    <div className="space-y-3">
                        <Label>Exposed Metrics</Label>
                        <p className="text-xs text-muted-foreground">
                            Select which financial metrics to share publicly.
                            Values are automatically calculated from your
                            transactions.
                        </p>

                        {/* Revenue */}
                        <div className="rounded-lg border p-3">
                            <div className="flex items-center justify-between">
                                <div className="flex-1">
                                    <Label htmlFor="metric-revenue">
                                        Revenue
                                    </Label>
                                    <p className="text-xs text-muted-foreground">
                                        Total income from your transactions
                                    </p>
                                </div>
                                <Switch
                                    id="metric-revenue"
                                    checked={
                                        exposedMetrics.revenue?.enabled ?? false
                                    }
                                    onCheckedChange={() =>
                                        handleToggleMetric('revenue')
                                    }
                                    disabled={updateSettings.isPending}
                                />
                            </div>
                        </div>

                        {/* Expenses */}
                        <div className="rounded-lg border p-3">
                            <div className="flex items-center justify-between">
                                <div className="flex-1">
                                    <Label htmlFor="metric-expenses">
                                        Expenses
                                    </Label>
                                    <p className="text-xs text-muted-foreground">
                                        Total expenses from your transactions
                                    </p>
                                </div>
                                <Switch
                                    id="metric-expenses"
                                    checked={
                                        exposedMetrics.expenses?.enabled ??
                                        false
                                    }
                                    onCheckedChange={() =>
                                        handleToggleMetric('expenses')
                                    }
                                    disabled={updateSettings.isPending}
                                />
                            </div>
                        </div>

                        {/* Profit */}
                        <div className="rounded-lg border p-3">
                            <div className="flex items-center justify-between">
                                <div className="flex-1">
                                    <Label htmlFor="metric-profit">
                                        Profit
                                    </Label>
                                    <p className="text-xs text-muted-foreground">
                                        Net profit (revenue - expenses)
                                    </p>
                                </div>
                                <Switch
                                    id="metric-profit"
                                    checked={
                                        exposedMetrics.profit?.enabled ?? false
                                    }
                                    onCheckedChange={() =>
                                        handleToggleMetric('profit')
                                    }
                                    disabled={updateSettings.isPending}
                                />
                            </div>
                        </div>

                        {/* Balance */}
                        <div className="rounded-lg border p-3">
                            <div className="flex items-center justify-between">
                                <div className="flex-1">
                                    <Label htmlFor="metric-balance">
                                        Balance
                                    </Label>
                                    <p className="text-xs text-muted-foreground">
                                        Current account balance (assets -
                                        liabilities)
                                    </p>
                                </div>
                                <Switch
                                    id="metric-balance"
                                    checked={
                                        exposedMetrics.balance?.enabled ?? false
                                    }
                                    onCheckedChange={() =>
                                        handleToggleMetric('balance')
                                    }
                                    disabled={updateSettings.isPending}
                                />
                            </div>
                        </div>
                    </div>

                    {/* Embedding Options */}
                    <div className="flex items-center justify-between space-x-2">
                        <div className="flex-1">
                            <Label htmlFor="allow-embedding">
                                Allow Embedding
                            </Label>
                            <p className="text-xs text-muted-foreground">
                                Enable this page to be embedded in iframes
                            </p>
                        </div>
                        <Switch
                            id="allow-embedding"
                            checked={allowEmbedding}
                            onCheckedChange={handleToggleEmbedding}
                            disabled={updateSettings.isPending}
                        />
                    </div>

                    {/* Sharing & Embedding Section - More Prominent */}
                    {isEnabled && (
                        <div className="rounded-lg border-2 border-positive/30 bg-positive-soft p-4 space-y-4">
                            <div className="flex items-center gap-2">
                                <Share2 className="size-5 text-positive" />
                                <h3 className="font-semibold text-positive">
                                    Share Your Transparency Page
                                </h3>
                            </div>

                            <div className="space-y-3">
                                {/* Public URL */}
                                <div>
                                    <Label className="text-foreground">
                                        Public URL
                                    </Label>
                                    <p className="text-xs text-muted-foreground mb-2">
                                        Share this link directly with your
                                        stakeholders or on social media
                                    </p>
                                    <div className="flex gap-2">
                                        <Input
                                            value={embedUrl}
                                            readOnly
                                            className="flex-1 bg-background"
                                        />
                                        <Button
                                            variant="outline"
                                            className="h-10 w-10 p-0"
                                            onClick={() =>
                                                copyToClipboard(embedUrl)
                                            }
                                            title="Copy URL"
                                        >
                                            {copied ? (
                                                <Check className="size-4" />
                                            ) : (
                                                <Copy className="size-4" />
                                            )}
                                        </Button>
                                        <a
                                            href={embedUrl}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="inline-flex items-center justify-center h-10 w-10 p-0 rounded-md border border-input bg-background hover:bg-accent hover:text-accent-foreground"
                                            title="Open in new tab"
                                        >
                                            <ExternalLink className="size-4" />
                                        </a>
                                    </div>
                                </div>

                                {/* Embed Code */}
                                {allowEmbedding && (
                                    <div>
                                        <Label className="text-foreground">
                                            Embed Code
                                        </Label>
                                        <p className="text-xs text-muted-foreground mb-2">
                                            Copy this code to embed the
                                            transparency page on your website
                                        </p>
                                        <div className="flex gap-2">
                                            <Textarea
                                                value={embedCode}
                                                readOnly
                                                className="flex-1 font-mono text-xs bg-background"
                                                rows={3}
                                            />
                                            <Button
                                                variant="outline"
                                                className="h-10 w-10 p-0"
                                                onClick={() =>
                                                    copyToClipboard(embedCode)
                                                }
                                                title="Copy embed code"
                                            >
                                                {copied ? (
                                                    <Check className="size-4" />
                                                ) : (
                                                    <Copy className="size-4" />
                                                )}
                                            </Button>
                                        </div>
                                    </div>
                                )}

                                {/* Usage Instructions */}
                                <div className="text-xs text-foreground bg-positive/10 p-3 rounded-md">
                                    <p className="font-medium mb-1">
                                        💡 Quick Guide:
                                    </p>
                                    <ul className="space-y-1 list-disc list-inside">
                                        <li>
                                            Use the URL to link from your
                                            website or share on social media
                                        </li>
                                        {allowEmbedding && (
                                            <li>
                                                Use the embed code to display
                                                the page directly on your
                                                website
                                            </li>
                                        )}
                                        <li>
                                            Metrics are calculated automatically
                                            from your real transaction data
                                        </li>
                                        <li>
                                            Only enabled metrics are visible to
                                            the public
                                        </li>
                                    </ul>
                                </div>
                            </div>
                        </div>
                    )}
                </CardContent>
            </Card>
            <OpenFinancesPreview
                className="xl:sticky xl:top-8"
                isEnabled={isEnabled}
                publicUrl={embedUrl}
                draft={{
                    pageTitle: title.value,
                    pageDescription: description.value,
                    metrics: exposedMetrics,
                }}
            />
        </div>
    );
}
