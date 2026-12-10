import { Divider } from '@signalco/ui-primitives/Divider';
import { format } from 'date-fns';
import type {
    NameType,
    Payload,
    ValueType,
} from 'recharts/types/component/DefaultTooltipContent';
import { Amount } from '@/components/amount';

export type CustomTooltipProps = {
    active: boolean | undefined;
    payload: readonly Payload<ValueType, NameType>[] | undefined;
};

export const CustomTooltip = ({ active, payload }: CustomTooltipProps) => {
    if (!active || !payload) return null;

    const date = payload[0].payload.date as Date;
    const income = payload[0].value as number;
    const expenses = payload[1].value as number;

    return (
        <div className="overflow-hidden rounded-md border bg-popover text-popover-foreground shadow-md">
            <div className="bg-muted p-2 px-3 text-sm text-muted-foreground">
                {format(date, 'MMM dd, yyyy')}
            </div>

            <Divider />

            <div className="space-y-1 p-2 px-3">
                <div className="flex items-center justify-between gap-x-4">
                    <div className="flex items-center gap-x-2">
                        <div
                            className="size-1.5 rounded-full bg-chart-1"
                            aria-hidden
                        />

                        <p className="text-sm text-muted-foreground">Income</p>
                    </div>

                    <Amount
                        value={income}
                        tone="none"
                        className="text-right text-sm font-medium"
                    />
                </div>

                <div className="flex items-center justify-between gap-x-4">
                    <div className="flex items-center gap-x-2">
                        <div
                            className="size-1.5 rounded-full bg-chart-2"
                            aria-hidden
                        />

                        <p className="text-sm text-muted-foreground">
                            Expenses
                        </p>
                    </div>

                    <Amount
                        value={expenses * -1}
                        tone="none"
                        className="text-right text-sm font-medium"
                    />
                </div>
            </div>
        </div>
    );
};
