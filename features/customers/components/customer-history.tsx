'use client';

import { useState } from 'react';
import {
    type CustomerHistoryEvent,
    useGetCustomerHistory,
} from '@/features/audit/api/use-get-customer-history';
import { useRevertCustomerAuditEvent } from '@/features/audit/api/use-revert-customer-audit-event';
import { AuditEventList } from '@/features/audit/components/audit-event-list';
import { useConfirm } from '@/hooks/use-confirm';

/** A customer's audit history, with Revert on the changes that allow it. */
export const CustomerHistory = ({
    customerId,
    disabled,
}: {
    customerId?: string;
    disabled?: boolean;
}) => {
    const [revertingEventId, setRevertingEventId] = useState<string | null>(
        null,
    );
    const historyQuery = useGetCustomerHistory(customerId);
    const revertCustomerAuditEvent = useRevertCustomerAuditEvent();

    const [ConfirmRevertDialog, confirmRevert] = useConfirm(
        'Revert this change?',
        'The customer goes back to how it was before this change. The revert is recorded in its history.',
        { confirmLabel: 'Revert' },
    );

    const onRevertCustomerEvent = async (
        event: CustomerHistoryEvent,
        eventCustomerId: string,
    ) => {
        if (disabled || revertCustomerAuditEvent.isPending) {
            return;
        }

        if (!(await confirmRevert())) {
            return;
        }

        setRevertingEventId(event.id);
        try {
            await revertCustomerAuditEvent.mutateAsync({
                customerId: eventCustomerId,
                auditEventId: event.id,
                reason: 'Reverted from customer history',
            });
        } finally {
            setRevertingEventId(null);
        }
    };

    return (
        <>
            <ConfirmRevertDialog />
            <AuditEventList
                events={historyQuery.data?.events}
                references={historyQuery.data?.references}
                isLoading={historyQuery.isLoading}
                isError={historyQuery.isError}
                emptyMessage="No customer history recorded."
                onRevertCustomerEvent={onRevertCustomerEvent}
                revertingEventId={revertingEventId}
                showRecordLinks={false}
            />
        </>
    );
};
