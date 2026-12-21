import {
    ArrowDownIcon,
    ArrowUpIcon,
    TrendingUpIcon,
    WalletIcon,
} from 'lucide-react';
import Image from 'next/image';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import {
    formatAsOf,
    type MetricKey,
    type OpenFinancesPayload,
    pageText,
    visibleMetrics,
} from '../open-finances';

const METRIC_ICONS: Record<MetricKey, typeof ArrowUpIcon> = {
    revenue: ArrowUpIcon,
    expenses: ArrowDownIcon,
    profit: TrendingUpIcon,
    balance: WalletIcon,
};

/**
 * The public Open Finances page. Shared by the page itself and the settings
 * preview, so it lays out by its own width (container queries) rather than
 * the window's: the preview shows it at desktop, mobile and embed sizes.
 */
export function OpenFinancesView({
    data,
    titleAs: Title = 'h1',
    className,
}: {
    data: OpenFinancesPayload;
    /** The preview sits under the settings page's own heading. */
    titleAs?: 'h1' | 'h2';
    className?: string;
}) {
    const { title, description } = pageText(data);
    const metrics = visibleMetrics(data);
    const asOf = formatAsOf(data.asOf);

    return (
        <div className={cn('[container-type:inline-size]', className)}>
            <div className="px-4 py-10 [@container(min-width:40rem)]:px-6 [@container(min-width:40rem)]:py-12 [@container(min-width:64rem)]:px-8">
                <div className="mx-auto max-w-4xl space-y-8">
                    <div className="space-y-4 text-center">
                        <Title className="break-words text-3xl font-bold text-foreground [@container(min-width:40rem)]:text-4xl">
                            {title}
                        </Title>
                        {description && (
                            <p className="mx-auto max-w-2xl whitespace-pre-line break-words text-lg text-muted-foreground">
                                {description}
                            </p>
                        )}
                    </div>

                    {metrics.length > 0 ? (
                        <div className="grid grid-cols-1 gap-6 [@container(min-width:40rem)]:grid-cols-2">
                            {metrics.map(({ key, label, period, value }) => {
                                const Icon = METRIC_ICONS[key];
                                return (
                                    <Card key={key} className="bg-card p-6">
                                        <div className="flex items-start justify-between gap-4">
                                            <div className="min-w-0 flex-1 space-y-2">
                                                <div>
                                                    <h3 className="text-sm font-medium uppercase tracking-wide text-muted-foreground">
                                                        {label}
                                                    </h3>
                                                    <p className="text-xs text-muted-foreground">
                                                        {period}
                                                    </p>
                                                </div>
                                                <p className="break-words text-3xl font-bold tabular-nums text-foreground">
                                                    {value || 'N/A'}
                                                </p>
                                            </div>
                                            <Icon
                                                className="size-8 shrink-0 text-muted-foreground"
                                                aria-hidden="true"
                                            />
                                        </div>
                                    </Card>
                                );
                            })}
                        </div>
                    ) : (
                        <Card className="p-8 text-center">
                            <p className="text-muted-foreground">
                                No metrics have been configured for public
                                display.
                            </p>
                        </Card>
                    )}

                    {asOf && (
                        <p className="text-center text-xs italic text-muted-foreground">
                            Calculated from transactions as of{' '}
                            <time dateTime={data.asOf}>{asOf}</time>.
                        </p>
                    )}

                    <a
                        href="https://www.numera.now"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center justify-center gap-2 pt-8 text-xs text-muted-foreground"
                    >
                        <span>Powered by</span>
                        <Image
                            alt="Numera Now"
                            src="/NumeraNowLogomarkDark.svg"
                            className="bg-black object-cover"
                            width={20}
                            height={20}
                        />
                    </a>
                </div>
            </div>
        </div>
    );
}
