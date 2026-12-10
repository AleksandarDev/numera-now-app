'use client';

import { useMemo } from 'react';
import {
    Combobox,
    ComboboxChip,
    type ComboboxOption,
    type ComboboxTriggerProps,
} from '@/components/ui/combobox';
import { getTagBadgeColors } from '@/lib/utils';

type TagOption = {
    label: string;
    value: string;
    color?: string | null;
    suggested?: boolean;
};

type TagMultiSelectProps = ComboboxTriggerProps & {
    onChange: (values: string[]) => void;
    onCreate?: (value: string) => void;
    options?: TagOption[];
    value?: string[];
    disabled?: boolean;
    placeholder?: string;
    onMenuOpen?: () => void;
    onMenuClose?: () => void;
};

type TagComboboxOption = ComboboxOption & {
    color?: string | null;
};

export const TagMultiSelect = ({
    value = [],
    onChange,
    onCreate,
    options = [],
    disabled,
    placeholder,
    onMenuOpen,
    onMenuClose,
    ...triggerProps
}: TagMultiSelectProps) => {
    const comboboxOptions = useMemo(() => {
        const hasSuggestions = options.some((option) => option.suggested);
        return options.map<TagComboboxOption>((option) => ({
            value: option.value,
            label: option.label,
            color: option.color,
            group: hasSuggestions
                ? option.suggested
                    ? 'Suggested'
                    : 'Tags'
                : undefined,
        }));
    }, [options]);

    return (
        <Combobox
            {...triggerProps}
            multiple
            options={comboboxOptions}
            value={value}
            onChange={onChange}
            onCreate={onCreate}
            disabled={disabled}
            placeholder={placeholder}
            searchPlaceholder="Search tags..."
            emptyText="No tags found"
            onOpenChange={(open) => (open ? onMenuOpen?.() : onMenuClose?.())}
            renderOption={(option) => (
                <span className="flex min-w-0 items-center gap-2">
                    {option.color && (
                        <span
                            aria-hidden
                            className="size-3 shrink-0 rounded-full"
                            style={{ backgroundColor: option.color }}
                        />
                    )}
                    <span className="truncate">{option.label}</span>
                </span>
            )}
            renderChip={(option, { remove, disabled: chipDisabled }) => {
                const colors = option.color
                    ? getTagBadgeColors(option.color)
                    : null;
                return (
                    <ComboboxChip
                        label={option.label}
                        onRemove={remove}
                        disabled={chipDisabled}
                        style={
                            colors
                                ? {
                                      backgroundColor: colors.backgroundColor,
                                      color: colors.textColor,
                                  }
                                : undefined
                        }
                    />
                );
            }}
        />
    );
};
