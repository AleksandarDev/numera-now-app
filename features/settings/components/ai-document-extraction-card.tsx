'use client';

import { SavedIndicator } from '@/components/saved-indicator';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { useGetSettings } from '@/features/settings/api/use-get-settings';
import { useUpdateSettings } from '@/features/settings/api/use-update-settings';
import { useConfirm } from '@/hooks/use-confirm';

/**
 * "Read documents with AI": sends uploaded PDFs and photos to the Claude
 * API to fill in their date, total and issuer. Hidden until the server has
 * an `ANTHROPIC_API_KEY`.
 */
export function AiDocumentExtractionCard() {
    const settingsQuery = useGetSettings();
    const updateSettings = useUpdateSettings();
    const [ConfirmDialog, confirm] = useConfirm(
        'Send documents to Anthropic?',
        'Uploaded PDFs and photos, and any you choose to read later, are sent to Anthropic’s Claude API to read their date, total, issuer and invoice number. Each reading is billed to your Anthropic account, about $0.01–0.03 for a one- or two-page invoice. E-invoices with XML are never sent.',
        { confirmLabel: 'Turn on' },
    );

    if (!settingsQuery.data?.aiDocumentExtractionAvailable) {
        return null;
    }

    const enabled = settingsQuery.data.aiDocumentExtraction === true;

    const handleToggle = async (checked: boolean) => {
        if (checked && !(await confirm())) return;
        updateSettings.mutate({ aiDocumentExtraction: checked });
    };

    return (
        <Card>
            <ConfirmDialog />
            <CardHeader>
                <CardTitle className="flex items-center gap-2">
                    Reading documents
                    <SavedIndicator mutation={updateSettings} />
                </CardTitle>
                <p className="text-sm text-muted-foreground">
                    Fill in each document’s date, total and issuer, so the inbox
                    can suggest the transaction it belongs to.
                </p>
            </CardHeader>
            <CardContent>
                <div className="flex items-center justify-between space-x-2">
                    <div className="flex-1">
                        <Label htmlFor="ai-document-extraction">
                            Read documents with AI
                        </Label>
                        <p className="text-xs text-muted-foreground">
                            Sends uploaded PDFs and photos to Anthropic’s Claude
                            API. E-invoices are read from their XML instead.
                        </p>
                    </div>
                    <Switch
                        id="ai-document-extraction"
                        checked={enabled}
                        onCheckedChange={handleToggle}
                        disabled={
                            settingsQuery.isLoading || updateSettings.isPending
                        }
                    />
                </div>
            </CardContent>
        </Card>
    );
}
