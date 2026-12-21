import { ExternalLink } from 'lucide-react';
import { cn } from '@/lib/utils';

const formatWebsiteLabel = (website: string) => {
    try {
        const url = new URL(website);
        return `${url.hostname}${url.pathname === '/' ? '' : url.pathname}`;
    } catch {
        return website;
    }
};

/** The customer's website as a short label that opens in a new tab. */
export const CustomerWebsiteLink = ({
    website,
    className,
}: {
    website: string;
    className?: string;
}) => (
    <a
        href={website}
        target="_blank"
        rel="noreferrer"
        className={cn(
            'inline-flex max-w-48 items-center gap-1 truncate text-sm text-info hover:underline',
            className,
        )}
    >
        <span className="truncate">{formatWebsiteLabel(website)}</span>
        <ExternalLink aria-hidden="true" className="size-3 shrink-0" />
    </a>
);
