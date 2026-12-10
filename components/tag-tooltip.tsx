import { Divider } from '@signalco/ui-primitives/Divider';
import type {
    NameType,
    Payload,
    ValueType,
} from 'recharts/types/component/DefaultTooltipContent';
import { Amount } from '@/components/amount';

export type TagTooltipProps = {
    active: boolean | undefined;
    payload: readonly Payload<ValueType, NameType>[] | undefined;
};

export const TagTooltip = ({ active, payload }: TagTooltipProps) => {
    if (!active || !payload) return null;

    const name = payload[0].payload.name;
    const value = payload[0].value as number;

    return (
        <div className="overflow-hidden rounded-md border bg-popover text-popover-foreground shadow-md">
            <div className="bg-muted p-2 px-3 text-sm text-muted-foreground">
                {name}
            </div>

            <Divider />

            <div className="space-y-1 p-2 px-3">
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
                        value={value * -1}
                        tone="none"
                        className="text-right text-sm font-medium"
                    />
                </div>
            </div>
        </div>
    );
};
