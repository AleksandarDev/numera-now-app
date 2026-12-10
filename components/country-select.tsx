'use client';

import {
    Combobox,
    type ComboboxOption,
    type ComboboxTriggerProps,
} from '@/components/ui/combobox';
import {
    type Country,
    countryGroups,
    getCountryByCode,
    getCountryGroup,
} from '@/lib/countries';

type CountrySelectProps = ComboboxTriggerProps & {
    value?: string | null;
    onChange: (value: string) => void;
    disabled?: boolean;
    placeholder?: string;
    className?: string;
};

type CountryComboboxOption = ComboboxOption & { flag: string };

const countryOptions: CountryComboboxOption[] = countryGroups.flatMap((group) =>
    group.countries.map((country) => ({
        value: country.code,
        label: country.name,
        keywords: [country.code],
        group: group.label,
        flag: country.flag,
    })),
);

const groupFlags = new Map(
    countryGroups.map((group) => [group.label, group.flag]),
);

function CountryDisplay({ country }: { country: Country }) {
    const group = getCountryGroup(country.code);
    return (
        <span className="flex items-center gap-2">
            <span>{country.flag}</span>
            <span className="truncate">{country.name}</span>
            {group?.flag && (
                <span className="text-xs opacity-60">{group.flag}</span>
            )}
        </span>
    );
}

export function CountrySelect({
    value,
    onChange,
    disabled,
    placeholder = 'Select country...',
    className,
    ...triggerProps
}: CountrySelectProps) {
    return (
        <Combobox
            {...triggerProps}
            options={countryOptions}
            value={value}
            onChange={onChange}
            disabled={disabled}
            placeholder={placeholder}
            searchPlaceholder="Search countries..."
            emptyText="No countries found."
            className={className}
            renderGroupHeading={(group) => {
                const flag = groupFlags.get(group);
                return (
                    <span className="flex items-center gap-2">
                        {flag && <span>{flag}</span>}
                        <span>{group}</span>
                    </span>
                );
            }}
            renderValue={(option) => {
                const country = getCountryByCode(option.value);
                return country ? (
                    <CountryDisplay country={country} />
                ) : (
                    option.label
                );
            }}
            renderOption={(option) => (
                <span className="flex items-center gap-2">
                    <span>{option.flag}</span>
                    <span className="truncate">{option.label}</span>
                </span>
            )}
        />
    );
}
