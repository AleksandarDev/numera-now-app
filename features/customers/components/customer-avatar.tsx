import Image from 'next/image';
import { cn } from '@/lib/utils';

type CustomerAvatarProps = {
    customer: {
        name: string;
        friendlyName?: string | null;
        avatarImage?: string | null;
    };
    size?: 'sm' | 'lg';
};

const sizes = {
    sm: { pixels: 24, box: 'size-6 text-xs' },
    lg: { pixels: 40, box: 'size-10 text-lg' },
} as const;

/** The customer's favicon, or the first letter of its name. */
export const CustomerAvatar = ({
    customer,
    size = 'sm',
}: CustomerAvatarProps) => {
    const displayName = customer.friendlyName || customer.name;
    const initial = displayName.trim().charAt(0).toUpperCase() || '?';
    const { pixels, box } = sizes[size];

    if (customer.avatarImage) {
        return (
            <Image
                src={customer.avatarImage}
                alt={`${displayName} favicon`}
                width={pixels}
                height={pixels}
                className={cn(
                    'shrink-0 rounded-sm border bg-background object-contain',
                    box,
                    size === 'lg' && 'rounded-md p-1',
                )}
                unoptimized
            />
        );
    }

    return (
        <span
            aria-hidden="true"
            className={cn(
                'flex shrink-0 items-center justify-center rounded-sm border bg-muted font-medium text-muted-foreground',
                box,
                size === 'lg' && 'rounded-md',
            )}
        >
            {initial}
        </span>
    );
};
