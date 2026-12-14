'use client';

import { AlertTriangle, FileText } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import {
    Tooltip,
    TooltipContent,
    TooltipTrigger,
} from '@/components/ui/tooltip';
import { useOpenTransaction } from '@/features/transactions/hooks/use-open-transaction';
import {
    describeDocumentAction,
    describeDocumentProgress,
    getDocumentRequirement,
} from '@/lib/document-requirements';
import { cn } from '@/lib/utils';

type DocumentsColumnProps = {
    documentCount: number;
    requiredDocumentTypes: number;
    attachedRequiredTypes: number;
    status: string;
    transactionId: string;
    minRequiredDocuments?: number;
    readOnly?: boolean;
};

export const DocumentsColumn = ({
    documentCount,
    requiredDocumentTypes,
    attachedRequiredTypes,
    status,
    transactionId,
    minRequiredDocuments = 0,
    readOnly = false,
}: DocumentsColumnProps) => {
    const { onOpen } = useOpenTransaction();
    const requirement = getDocumentRequirement({
        requiredTypes: requiredDocumentTypes,
        minRequired: minRequiredDocuments,
        attachedTypes: attachedRequiredTypes,
    });
    const showWarning = status !== 'draft' && !requirement.met;
    const isReconciled = status === 'reconciled';

    if (documentCount === 0 && !showWarning) {
        return <span className="text-muted-foreground text-sm">—</span>;
    }

    const handleClick = () => {
        if (readOnly) return;
        onOpen(transactionId, 'documents');
    };

    const isInteractive = !readOnly;

    return (
        <Tooltip>
            <TooltipTrigger
                render={<div className="flex items-center gap-1.5" />}
            >
                <Badge
                    variant="outline"
                    className={cn(
                        'gap-1 px-2 py-0.5 text-xs font-normal',
                        isInteractive &&
                            'cursor-pointer hover:bg-accent transition-colors',
                        showWarning &&
                            'border-warning/30 bg-warning-soft text-warning hover:bg-warning-soft/80',
                        isReconciled &&
                            requirement.met &&
                            'border-positive/30 bg-positive-soft text-positive hover:bg-positive-soft/80',
                    )}
                    data-row-interactive={isInteractive ? 'true' : undefined}
                    onClick={isInteractive ? handleClick : undefined}
                >
                    <FileText className="h-3 w-3" />
                    {documentCount}
                </Badge>
                {showWarning && (
                    <AlertTriangle
                        className="size-4 text-warning"
                        data-row-interactive={
                            isInteractive ? 'true' : undefined
                        }
                    />
                )}
            </TooltipTrigger>
            <TooltipContent className="max-w-xs">
                <div className="space-y-1">
                    <p className="font-medium">
                        {documentCount} document
                        {documentCount !== 1 ? 's' : ''} attached
                    </p>
                    {requirement.applies && (
                        <p
                            className={cn(
                                'text-xs',
                                showWarning ? 'text-warning' : 'text-positive',
                            )}
                        >
                            {describeDocumentProgress(requirement)}
                        </p>
                    )}
                    {showWarning && (
                        <p className="text-xs text-warning">
                            {describeDocumentAction(requirement)} before
                            reconciling.
                        </p>
                    )}
                    {!readOnly && (
                        <p className="text-xs text-muted-foreground mt-2">
                            Click to view/manage documents
                        </p>
                    )}
                </div>
            </TooltipContent>
        </Tooltip>
    );
};
