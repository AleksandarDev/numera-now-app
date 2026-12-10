import { FileSearch, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

type EmptyStateProps = {
    title: ReactNode;
    description?: ReactNode;
    icon?: LucideIcon;
    /** A button or link that gets the user unstuck. */
    action?: ReactNode;
    className?: string;
};

/** What a list, table or chart shows when there is nothing in it. */
export function EmptyState({
    title,
    description,
    icon: Icon = FileSearch,
    action,
    className,
}: EmptyStateProps) {
    return (
        <div
            className={cn(
                'flex flex-col items-center justify-center gap-2 px-6 py-10 text-center',
                className,
            )}
        >
            <div className="mb-1 flex size-10 items-center justify-center rounded-full bg-muted">
                <Icon
                    className="size-5 text-muted-foreground"
                    aria-hidden="true"
                />
            </div>
            <p className="text-sm font-medium text-foreground">{title}</p>
            {description && (
                <p className="max-w-sm text-sm text-muted-foreground">
                    {description}
                </p>
            )}
            {action && <div className="mt-2">{action}</div>}
        </div>
    );
}
