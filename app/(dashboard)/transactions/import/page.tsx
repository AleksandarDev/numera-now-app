'use client';

import { Suspense } from 'react';
import { PageHeader, PageShell } from '@/components/shell/page-shell';
import { ImportWizard } from '@/features/import/components/import-wizard';

export default function ImportTransactionsPage() {
    return (
        <PageShell>
            <PageHeader
                title="Import transactions"
                description="Bring in a bank statement or e-invoices. You review every row before anything is saved."
                back={{ href: '/transactions', label: 'Transactions' }}
            />
            <Suspense>
                <ImportWizard />
            </Suspense>
        </PageShell>
    );
}
