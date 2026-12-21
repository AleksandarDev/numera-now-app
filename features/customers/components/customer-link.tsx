'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { useCustomerHref } from '@/features/customers/hooks/use-customer-href';
import { cn } from '@/lib/utils';

/** A customer's name that opens its page. */
export const CustomerLink = ({
    customerId,
    children,
    className,
    title,
}: {
    customerId: string;
    children: ReactNode;
    className?: string;
    title?: string;
}) => {
    const customerHref = useCustomerHref();

    return (
        <Link
            href={customerHref(customerId)}
            title={title}
            className={cn(
                'rounded-sm underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                className,
            )}
        >
            {children}
        </Link>
    );
};
