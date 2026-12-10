import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** Page frame inside the app shell: width, padding and vertical rhythm. */
export function PageShell({
    children,
    className,
    ...props
}: {
    children: ReactNode;
    className?: string;
} & React.HTMLAttributes<HTMLDivElement>) {
    return (
        <div
            {...props}
            className={cn(
                'mx-auto flex w-full max-w-screen-2xl flex-col gap-4 px-3 py-4 sm:px-6 lg:gap-6 lg:px-10 lg:py-8',
                className,
            )}
        >
            {children}
        </div>
    );
}

type PageHeaderProps = {
    title: ReactNode;
    description?: ReactNode;
    /** Shows a back link above the title. */
    back?: { href: string; label: string };
    /** The page's period control, shown before the actions. */
    period?: ReactNode;
    /** Primary and secondary actions for the page. */
    actions?: ReactNode;
    className?: string;
};

export function PageHeader({
    title,
    description,
    back,
    period,
    actions,
    className,
}: PageHeaderProps) {
    return (
        <header
            className={cn(
                'flex flex-col gap-3 md:flex-row md:items-end md:justify-between',
                className,
            )}
        >
            <div className="min-w-0 space-y-1">
                {back && (
                    <Link
                        href={back.href}
                        className="inline-flex items-center gap-1 rounded-sm text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                        <ArrowLeft className="size-4" aria-hidden="true" />
                        {back.label}
                    </Link>
                )}
                <h1 className="truncate text-2xl font-semibold tracking-tight">
                    {title}
                </h1>
                {description && (
                    <div className="text-sm text-muted-foreground">
                        {description}
                    </div>
                )}
            </div>
            {(period || actions) && (
                <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center md:justify-end">
                    {period && (
                        // Outlined controls are transparent; give them a surface on the canvas
                        <div className="rounded-md bg-background">{period}</div>
                    )}
                    {actions}
                </div>
            )}
        </header>
    );
}
