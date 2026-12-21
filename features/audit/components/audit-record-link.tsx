'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import type { ReactNode } from 'react';
import { preservedQuery } from '@/components/shell/nav-routing';
import { useCustomerHref } from '@/features/customers/hooks/use-customer-href';
import { useOpenTransaction } from '@/features/transactions/hooks/use-open-transaction';
import type { AuditRecordLink as AuditRecordLinkTarget } from '@/lib/audit-format';

const linkClassName =
    'rounded-sm font-medium underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

/**
 * A record's name in an audit sentence, linked to the record: a transaction
 * opens its sheet, a customer or account its page, a document the documents
 * page. Without a link it's plain text.
 */
export const AuditRecordLink = ({
    link,
    children,
}: {
    link: AuditRecordLinkTarget | null;
    children: ReactNode;
}) => {
    const { onOpen } = useOpenTransaction();
    const customerHref = useCustomerHref();
    const searchParams = useSearchParams();

    if (!link) {
        return <span className="font-medium">{children}</span>;
    }

    if (link.kind === 'transaction') {
        return (
            <button
                type="button"
                className={linkClassName}
                onClick={() => onOpen(link.id)}
            >
                {children}
            </button>
        );
    }

    const query = new URLSearchParams(preservedQuery(searchParams)).toString();
    const suffix = query ? `?${query}` : '';
    const href =
        link.kind === 'customer'
            ? customerHref(link.id)
            : link.kind === 'account'
              ? `/accounts/${encodeURIComponent(link.id)}${suffix}`
              : `/documents${suffix}`;

    return (
        <Link href={href} className={linkClassName}>
            {children}
        </Link>
    );
};
