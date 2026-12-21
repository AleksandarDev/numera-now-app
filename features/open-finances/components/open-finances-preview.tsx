'use client';

import { MonitorIcon, SmartphoneIcon, SquareCodeIcon } from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';
import { useGetOpenFinancesPreview } from '../api/use-get-open-finances-preview';
import {
    applyOpenFinancesDraft,
    type OpenFinancesDraft,
    PREVIEW_FRAMES,
    type PreviewFrame,
    previewZoom,
} from '../open-finances';
import { OpenFinancesView } from './open-finances-view';

const FRAME_ICONS: Record<PreviewFrame, typeof MonitorIcon> = {
    desktop: MonitorIcon,
    mobile: SmartphoneIcon,
    embed: SquareCodeIcon,
};

function isPreviewFrame(value: unknown): value is PreviewFrame {
    return typeof value === 'string' && value in PREVIEW_FRAMES;
}

/** The width an element has, kept up to date as the layout changes. */
function useWidth<T extends HTMLElement>() {
    const ref = useRef<T>(null);
    const [width, setWidth] = useState(0);

    useEffect(() => {
        const element = ref.current;
        if (!element) return;
        const observer = new ResizeObserver(([entry]) => {
            if (entry) setWidth(entry.contentRect.width);
        });
        observer.observe(element);
        return () => observer.disconnect();
    }, []);

    return [ref, width] as const;
}

/**
 * One screen size. Desktop and mobile render at their real width, scaled
 * down to fit; the embed fills the width, like the iframe in the embed code.
 * Each screen has a fixed height and scrolls, like the real thing.
 */
function PreviewScreen({
    frame,
    publicUrl,
    children,
}: {
    frame: PreviewFrame;
    publicUrl: string;
    children: ReactNode;
}) {
    const [ref, available] = useWidth<HTMLDivElement>();
    const { width, height } = PREVIEW_FRAMES[frame];
    const zoom = previewZoom(available, width);

    return (
        <div
            ref={ref}
            className={cn(
                'w-full overflow-hidden',
                available === 0 && 'invisible',
            )}
        >
            {frame === 'desktop' && (
                <div className="flex items-center gap-2 rounded-t-lg border border-b-0 bg-muted px-3 py-1.5">
                    <div className="flex gap-1" aria-hidden="true">
                        <span className="size-2 rounded-full bg-muted-foreground/30" />
                        <span className="size-2 rounded-full bg-muted-foreground/30" />
                        <span className="size-2 rounded-full bg-muted-foreground/30" />
                    </div>
                    <span className="min-w-0 flex-1 truncate rounded bg-background px-2 py-0.5 text-center text-xs text-muted-foreground">
                        {publicUrl.replace(/^https?:\/\//, '')}
                    </span>
                </div>
            )}
            <div
                className={cn(
                    'overflow-y-auto overflow-x-hidden border bg-background',
                    frame === 'desktop' && 'rounded-b-lg',
                    frame === 'mobile' && 'mx-auto rounded-[1.75rem] border-4',
                    frame === 'embed' && 'rounded-lg',
                )}
                style={{ width: width ?? '100%', height, zoom }}
            >
                {children}
            </div>
        </div>
    );
}

/**
 * The public page as it will look, with the settings form's unsaved edits
 * applied, at desktop, mobile and embed sizes.
 */
export function OpenFinancesPreview({
    draft,
    isEnabled,
    publicUrl,
    className,
}: {
    draft: OpenFinancesDraft;
    isEnabled: boolean;
    publicUrl: string;
    className?: string;
}) {
    const preview = useGetOpenFinancesPreview();
    const [frame, setFrame] = useState<PreviewFrame>('desktop');
    const data = preview.data
        ? applyOpenFinancesDraft(preview.data, draft)
        : null;

    return (
        <Card className={className}>
            <Tabs
                value={frame}
                onValueChange={(value) => {
                    if (isPreviewFrame(value)) setFrame(value);
                }}
            >
                <CardHeader className="gap-3 space-y-0">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <CardTitle className="flex items-center gap-2">
                            Preview
                            {isEnabled ? (
                                <Badge variant="positive">Public</Badge>
                            ) : (
                                <Badge variant="neutral">Not public</Badge>
                            )}
                        </CardTitle>
                        <TabsList aria-label="Preview size" className="h-9">
                            {(
                                Object.keys(PREVIEW_FRAMES) as PreviewFrame[]
                            ).map((key) => {
                                const Icon = FRAME_ICONS[key];
                                return (
                                    <TabsTrigger
                                        key={key}
                                        value={key}
                                        className="gap-1.5 px-2.5 py-1 text-xs"
                                    >
                                        <Icon
                                            className="size-3.5"
                                            aria-hidden="true"
                                        />
                                        {PREVIEW_FRAMES[key].label}
                                    </TabsTrigger>
                                );
                            })}
                        </TabsList>
                    </div>
                    <p className="text-sm text-muted-foreground">
                        Changes show here as you make them.
                        {!isEnabled &&
                            ' Visitors see nothing until you turn the page on.'}
                    </p>
                </CardHeader>
                <CardContent>
                    {data ? (
                        (Object.keys(PREVIEW_FRAMES) as PreviewFrame[]).map(
                            (key) => (
                                <TabsContent
                                    key={key}
                                    value={key}
                                    className="mt-0"
                                >
                                    <PreviewScreen
                                        frame={key}
                                        publicUrl={publicUrl}
                                    >
                                        <OpenFinancesView
                                            data={data}
                                            titleAs="h2"
                                        />
                                    </PreviewScreen>
                                </TabsContent>
                            ),
                        )
                    ) : preview.isError ? (
                        <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed p-8 text-center">
                            <p className="text-sm text-muted-foreground">
                                The preview couldn&apos;t load.
                            </p>
                            <Button
                                variant="outline"
                                size="sm"
                                onClick={() => preview.refetch()}
                            >
                                Try again
                            </Button>
                        </div>
                    ) : (
                        <Skeleton className="h-80 w-full" />
                    )}
                </CardContent>
            </Tabs>
        </Card>
    );
}
