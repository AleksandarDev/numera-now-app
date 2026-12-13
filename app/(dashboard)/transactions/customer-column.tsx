'use client';

import { ValidationIndicator } from './validation-indicator';

type CustomerColumnProps = {
    customerName?: string | null;
    payee?: string | null;
};

export const CustomerColumn = ({
    customerName,
    payee,
}: CustomerColumnProps) => {
    const hasPayee = !!payee;
    const hasCustomer = !!customerName;

    // Has customer - all good
    if (hasCustomer) {
        return (
            <p
                className="line-clamp-1 text-sm text-secondary-foreground"
                title={customerName}
            >
                {customerName}
            </p>
        );
    }

    // No payee and no customer
    if (!hasPayee && !hasCustomer) {
        return (
            <div className="flex items-center gap-2">
                <ValidationIndicator
                    message="No customer information. This transaction has no payee or customer data."
                    severity="warning"
                />
                <span>-</span>
            </div>
        );
    }

    // Has payee but no customer link
    if (hasPayee && !hasCustomer) {
        return (
            <div className="flex items-center gap-2">
                <ValidationIndicator
                    message="Customer not linked. This transaction has a payee but no associated customer record."
                    severity="warning"
                />
                <p
                    className="line-clamp-1 text-sm text-secondary-foreground"
                    title={payee}
                >
                    {payee}
                </p>
            </div>
        );
    }
};
