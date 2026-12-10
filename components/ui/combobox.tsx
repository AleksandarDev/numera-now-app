'use client';

import {
    defaultRangeExtractor,
    type Range,
    useVirtualizer,
} from '@tanstack/react-virtual';
import { Check, ChevronDown, Plus, X } from 'lucide-react';
import {
    type CSSProperties,
    Fragment,
    type KeyboardEvent,
    type ReactNode,
    type Ref,
    useCallback,
    useEffect,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
} from 'react';

import {
    Command,
    CommandGroup,
    CommandInput,
    CommandItem,
    CommandList,
} from '@/components/ui/command';
import {
    Popover,
    PopoverAnchor,
    PopoverContent,
    PopoverTrigger,
} from '@/components/ui/popover';
import { cn } from '@/lib/utils';

export type ComboboxOption = {
    /** Unique value reported through `onChange`. */
    value: string;
    /** Text shown by default and matched by the built-in filter. */
    label: string;
    /** Extra strings the built-in filter matches (codes, alternative names). */
    keywords?: ReadonlyArray<string | null | undefined>;
    /** Options sharing a group are listed under one heading, in first-seen order. */
    group?: string;
    disabled?: boolean;
};

/**
 * Attributes forwarded to the trigger button, so the combobox works inside
 * react-hook-form's `FormControl` (which injects `id`, `aria-*` and `ref`).
 */
export type ComboboxTriggerProps = {
    id?: string;
    ref?: Ref<HTMLButtonElement>;
    'aria-label'?: string;
    'aria-labelledby'?: string;
    'aria-describedby'?: string;
    'aria-invalid'?: boolean | 'true' | 'false';
};

/** A button pinned below the list, for actions such as "Create new customer". */
export type ComboboxAction = {
    key: string;
    label: ReactNode;
    icon?: ReactNode;
    /** Called with the current search text after the popover closes. */
    onSelect: (search: string) => void;
};

type ComboboxCommonProps<TOption extends ComboboxOption> =
    ComboboxTriggerProps & {
        options: readonly TOption[];
        placeholder?: string;
        searchPlaceholder?: string;
        emptyText?: ReactNode;
        loading?: boolean;
        disabled?: boolean;
        /** Classes for the trigger. */
        className?: string;
        /** Classes for the popover content (width, min-width). */
        contentClassName?: string;
        onOpenChange?: (open: boolean) => void;
        /** Called whenever the search text changes; it resets to '' each time the list opens. */
        onSearchChange?: (search: string) => void;
        /**
         * Set to false when `options` are already filtered for the current
         * search (server-driven search through `onSearchChange`).
         */
        shouldFilter?: boolean;
        /** Shows a "Create …" item when the search matches no option label exactly. */
        onCreate?: (search: string) => unknown;
        createLabel?: (search: string) => ReactNode;
        renderOption?: (
            option: TOption,
            state: { selected: boolean },
        ) => ReactNode;
        renderGroupHeading?: (group: string) => ReactNode;
        actions?: readonly ComboboxAction[];
        /** Render only the visible rows. Use for lists that can grow to hundreds of options. */
        virtualized?: boolean;
        /** Estimated option row height in pixels, used by the virtualizer. */
        estimateOptionSize?: number;
    };

export type ComboboxSingleProps<TOption extends ComboboxOption> =
    ComboboxCommonProps<TOption> & {
        multiple?: false;
        value: string | null | undefined;
        onChange: (value: string) => void;
        renderValue?: (option: TOption) => ReactNode;
        renderChip?: never;
    };

export type ComboboxMultipleProps<TOption extends ComboboxOption> =
    ComboboxCommonProps<TOption> & {
        multiple: true;
        value: readonly string[];
        onChange: (value: string[]) => void;
        renderValue?: never;
        renderChip?: (
            option: TOption,
            helpers: { remove: () => void; disabled: boolean },
        ) => ReactNode;
    };

export type ComboboxProps<TOption extends ComboboxOption = ComboboxOption> =
    | ComboboxSingleProps<TOption>
    | ComboboxMultipleProps<TOption>;

type Row<TOption> =
    | { kind: 'heading'; key: string; group: string }
    | { kind: 'option'; key: string; option: TOption }
    | { kind: 'create'; key: string; search: string };

const CREATE_VALUE = '__combobox-create__';
const HEADING_SIZE = 28;

const triggerClassName =
    'flex h-10 w-full items-center justify-between gap-2 rounded-md border border-input bg-background px-3 py-2 text-left text-sm ring-offset-background focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 aria-[invalid=true]:border-destructive';

const matchesSearch = (option: ComboboxOption, normalizedSearch: string) =>
    option.label.toLowerCase().includes(normalizedSearch) ||
    (option.keywords?.some((keyword) =>
        keyword?.toLowerCase().includes(normalizedSearch),
    ) ??
        false);

const rowValue = (row: Row<unknown>) => {
    if (row.kind === 'option') {
        return (row.option as ComboboxOption).value;
    }
    return row.kind === 'create' ? CREATE_VALUE : '';
};

const isNavigable = (row: Row<ComboboxOption>) =>
    row.kind === 'create' || (row.kind === 'option' && !row.option.disabled);

/** Flattens the visible options into headings, options and the create row. */
function buildRows<TOption extends ComboboxOption>(
    options: readonly TOption[],
    search: string,
    shouldFilter: boolean,
    allowCreate: boolean,
): Row<TOption>[] {
    const trimmedSearch = search.trim();
    const normalizedSearch = trimmedSearch.toLowerCase();
    const visibleOptions =
        shouldFilter && normalizedSearch
            ? options.filter((option) =>
                  matchesSearch(option, normalizedSearch),
              )
            : options;

    const groups = new Map<string, TOption[]>();
    for (const option of visibleOptions) {
        const group = option.group ?? '';
        const groupOptions = groups.get(group);
        if (groupOptions) {
            groupOptions.push(option);
        } else {
            groups.set(group, [option]);
        }
    }

    const rows: Row<TOption>[] = [];
    for (const [group, groupOptions] of groups) {
        if (group) {
            rows.push({ kind: 'heading', key: `group:${group}`, group });
        }
        for (const option of groupOptions) {
            rows.push({
                kind: 'option',
                key: `option:${option.value}`,
                option,
            });
        }
    }

    const canCreate =
        allowCreate &&
        normalizedSearch.length > 0 &&
        !options.some(
            (option) => option.label.trim().toLowerCase() === normalizedSearch,
        );
    if (canCreate) {
        rows.push({ kind: 'create', key: CREATE_VALUE, search: trimmedSearch });
    }

    return rows;
}

export function Combobox<TOption extends ComboboxOption>(
    props: ComboboxProps<TOption>,
) {
    const {
        options,
        placeholder = 'Select...',
        searchPlaceholder = 'Search...',
        emptyText = 'No results found.',
        loading = false,
        disabled = false,
        className,
        contentClassName,
        onOpenChange,
        onSearchChange,
        shouldFilter = true,
        onCreate,
        createLabel,
        renderOption,
        renderGroupHeading,
        actions,
        virtualized = false,
        estimateOptionSize = 36,
        id,
        ref,
        'aria-label': ariaLabel,
        'aria-labelledby': ariaLabelledBy,
        'aria-describedby': ariaDescribedBy,
        'aria-invalid': ariaInvalid,
    } = props;

    const [open, setOpen] = useState(false);
    const [search, setSearch] = useState('');
    // The highlighted (keyboard/pointer) item, as a cmdk item value.
    const [activeValue, setActiveValue] = useState('');
    // State rather than a ref: the virtualizer must reset when the list
    // unmounts after the close animation, and attach when it mounts again.
    const [listElement, setListElement] = useState<HTMLDivElement | null>(null);
    const inputRef = useRef<HTMLInputElement>(null);
    const pendingInitialScroll = useRef(false);

    const selectedValues = useMemo<readonly string[]>(() => {
        if (props.multiple) return props.value;
        return props.value ? [props.value] : [];
    }, [props.multiple, props.value]);
    const selectedSet = useMemo(
        () => new Set(selectedValues),
        [selectedValues],
    );

    const optionsByValue = useMemo(
        () => new Map(options.map((option) => [option.value, option])),
        [options],
    );
    const selectedOptions = useMemo(
        () =>
            selectedValues
                .map((value) => optionsByValue.get(value))
                .filter((option): option is TOption => !!option),
        [optionsByValue, selectedValues],
    );

    const trimmedSearch = search.trim();

    const allowCreate = !!onCreate;
    const rows = useMemo(
        () => buildRows(options, search, shouldFilter, allowCreate),
        [options, search, shouldFilter, allowCreate],
    );

    const activeIndex = useMemo(
        () =>
            activeValue
                ? rows.findIndex(
                      (row) =>
                          row.kind !== 'heading' &&
                          rowValue(row) === activeValue,
                  )
                : -1,
        [rows, activeValue],
    );
    const firstNavigableIndex = useMemo(
        () => rows.findIndex(isNavigable),
        [rows],
    );

    // Keep the first navigable row and the highlighted row mounted while
    // virtualized: cmdk falls back to the first mounted item when the
    // highlighted one unmounts, and Enter selects the mounted highlighted item.
    const rangeExtractor = useCallback(
        (range: Range) => {
            const indexes = new Set(defaultRangeExtractor(range));
            if (firstNavigableIndex >= 0) indexes.add(firstNavigableIndex);
            if (activeIndex >= 0) indexes.add(activeIndex);
            return [...indexes].sort((a, b) => a - b);
        },
        [firstNavigableIndex, activeIndex],
    );

    const virtualizer = useVirtualizer({
        count: virtualized ? rows.length : 0,
        getScrollElement: () => listElement,
        estimateSize: (index) =>
            rows[index]?.kind === 'heading' ? HEADING_SIZE : estimateOptionSize,
        getItemKey: (index) => rows[index]?.key ?? index,
        overscan: 8,
        paddingStart: 4,
        paddingEnd: 4,
        initialRect: { width: 0, height: 300 },
        rangeExtractor,
        enabled: virtualized && listElement !== null,
    });

    // Bring the selected option into view when the list opens.
    useEffect(() => {
        if (!open || !listElement || !pendingInitialScroll.current) return;
        const frame = requestAnimationFrame(() => {
            pendingInitialScroll.current = false;
            if (activeIndex < 0) return;
            if (virtualized) {
                virtualizer.scrollToIndex(activeIndex, { align: 'center' });
                return;
            }
            const item = listElement.querySelector(
                '[cmdk-item][data-selected="true"]',
            );
            if (!item) return;
            // Scroll the list only; scrollIntoView could also scroll the page
            // while the popover is still being positioned.
            const listRect = listElement.getBoundingClientRect();
            const itemRect = item.getBoundingClientRect();
            listElement.scrollTop +=
                itemRect.top -
                listRect.top -
                (listRect.height - itemRect.height) / 2;
        });
        return () => cancelAnimationFrame(frame);
    }, [open, listElement, activeIndex, virtualized, virtualizer]);

    // cmdk updates aria-activedescendant only for highlight changes it makes
    // itself. Mirror the ones made through `value` (opening on the selected
    // option, virtualized keyboard navigation) so screen readers follow them.
    // Items set their data-value in their own layout effects, which run first.
    useLayoutEffect(() => {
        if (!open || !listElement) return;
        const item = activeValue
            ? listElement.querySelector(
                  `[cmdk-item][data-value="${CSS.escape(activeValue)}"]`,
              )
            : null;
        for (const element of [inputRef.current, listElement]) {
            if (!element) continue;
            if (item?.id) {
                element.setAttribute('aria-activedescendant', item.id);
            } else {
                element.removeAttribute('aria-activedescendant');
            }
        }
    }, [open, listElement, activeValue]);

    const updateSearch = (nextSearch: string) => {
        setSearch(nextSearch);
        onSearchChange?.(nextSearch);
    };

    // Highlight the first match ourselves when the search changes. Left to
    // cmdk, it would first scroll the previously highlighted item into view
    // (the highlight is controlled), leaving the list scrolled away from the
    // first match.
    const changeSearch = (nextSearch: string) => {
        updateSearch(nextSearch);
        const firstRow = buildRows(
            options,
            nextSearch,
            shouldFilter,
            allowCreate,
        ).find(isNavigable);
        setActiveValue(firstRow ? rowValue(firstRow) : '');
        if (virtualized) {
            virtualizer.scrollToOffset(0);
        } else if (listElement) {
            listElement.scrollTop = 0;
        }
    };

    const handleOpenChange = (nextOpen: boolean, initialSearch = '') => {
        if (nextOpen === open) return;
        setOpen(nextOpen);
        if (nextOpen) {
            pendingInitialScroll.current = true;
            if (initialSearch) {
                changeSearch(initialSearch);
            } else {
                setActiveValue(props.multiple ? '' : (props.value ?? ''));
                // Reset on open rather than on close, so the list keeps its
                // content while the popover animates out.
                if (search) updateSearch('');
            }
        }
        onOpenChange?.(nextOpen);
    };

    const handleSelectOption = (optionValue: string) => {
        if (props.multiple) {
            props.onChange(
                props.value.includes(optionValue)
                    ? props.value.filter((value) => value !== optionValue)
                    : [...props.value, optionValue],
            );
            if (search) changeSearch('');
            return;
        }
        if (optionValue !== props.value) {
            props.onChange(optionValue);
        }
        handleOpenChange(false);
    };

    const handleCreate = (name: string) => {
        if (props.multiple) {
            changeSearch('');
        } else {
            handleOpenChange(false);
        }
        onCreate?.(name);
    };

    const removeValue = (optionValue: string) => {
        if (!props.multiple) return;
        props.onChange(props.value.filter((value) => value !== optionValue));
    };

    const handleTriggerKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
        if (open || disabled) return;
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            handleOpenChange(true);
            return;
        }
        // Typing on the focused trigger opens the list and starts searching.
        const isPrintable =
            event.key.length === 1 &&
            event.key !== ' ' &&
            !event.ctrlKey &&
            !event.metaKey &&
            !event.altKey;
        if (isPrintable) {
            event.preventDefault();
            handleOpenChange(true, event.key);
        }
    };

    const findNavigable = (from: number, direction: 1 | -1) => {
        for (
            let index = from + direction;
            index >= 0 && index < rows.length;
            index += direction
        ) {
            const row = rows[index];
            if (row && isNavigable(row)) return index;
        }
        return -1;
    };

    const handleCommandKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
        if (event.nativeEvent.isComposing) return;

        if (
            props.multiple &&
            event.key === 'Backspace' &&
            search === '' &&
            props.value.length > 0
        ) {
            event.preventDefault();
            props.onChange(props.value.slice(0, -1));
            return;
        }

        // cmdk moves between mounted items only; while virtualized, move
        // across all rows and scroll the target into view instead.
        if (!virtualized) return;
        const next =
            event.key === 'ArrowDown' ||
            (event.ctrlKey && (event.key === 'n' || event.key === 'j'));
        const previous =
            event.key === 'ArrowUp' ||
            (event.ctrlKey && (event.key === 'p' || event.key === 'k'));
        const lastNavigable = findNavigable(rows.length, -1);

        let target: number;
        if (event.key === 'Home' || (previous && event.metaKey)) {
            target = firstNavigableIndex;
        } else if (event.key === 'End' || (next && event.metaKey)) {
            target = lastNavigable;
        } else if (next) {
            target = findNavigable(activeIndex, 1);
        } else if (previous) {
            target = findNavigable(activeIndex, -1);
        } else {
            return;
        }

        event.preventDefault();
        const targetRow = rows[target];
        if (!targetRow) return;
        setActiveValue(rowValue(targetRow));
        virtualizer.scrollToIndex(target, { align: 'auto' });
    };

    const renderOptionItem = (option: TOption) => {
        const selected = selectedSet.has(option.value);
        return (
            <CommandItem
                key={option.value}
                value={option.value}
                disabled={option.disabled}
                aria-checked={props.multiple ? selected : undefined}
                onSelect={() => handleSelectOption(option.value)}
            >
                <div className="min-w-0 flex-1">
                    {renderOption ? (
                        renderOption(option, { selected })
                    ) : (
                        <span className="block truncate">{option.label}</span>
                    )}
                </div>
                <Check
                    aria-hidden
                    className={cn(
                        'ml-auto text-foreground',
                        selected ? 'opacity-100' : 'opacity-0',
                    )}
                />
            </CommandItem>
        );
    };

    const renderCreateItem = (name: string) => (
        <CommandItem
            key={CREATE_VALUE}
            value={CREATE_VALUE}
            onSelect={() => handleCreate(name)}
        >
            <Plus aria-hidden />
            <span className="truncate">
                {createLabel ? createLabel(name) : `Create "${name}"`}
            </span>
        </CommandItem>
    );

    const renderGroupLabel = (group: string) =>
        renderGroupHeading ? renderGroupHeading(group) : group;

    const renderRows = () => {
        if (virtualized) {
            return (
                <div
                    className="relative mx-1"
                    style={{ height: virtualizer.getTotalSize() }}
                >
                    {virtualizer.getVirtualItems().map((virtualRow) => {
                        const row = rows[virtualRow.index];
                        if (!row) return null;
                        return (
                            <div
                                key={virtualRow.key}
                                data-index={virtualRow.index}
                                ref={virtualizer.measureElement}
                                className="absolute left-0 top-0 w-full"
                                style={{
                                    transform: `translateY(${virtualRow.start}px)`,
                                }}
                            >
                                {row.kind === 'heading' ? (
                                    <div
                                        role="presentation"
                                        className="px-2 py-1.5 text-xs font-medium text-muted-foreground"
                                    >
                                        {renderGroupLabel(row.group)}
                                    </div>
                                ) : row.kind === 'option' ? (
                                    renderOptionItem(row.option)
                                ) : (
                                    renderCreateItem(row.search)
                                )}
                            </div>
                        );
                    })}
                </div>
            );
        }

        const groups: Array<{ group: string; options: TOption[] }> = [];
        let createRow: Extract<Row<TOption>, { kind: 'create' }> | undefined;
        for (const row of rows) {
            if (row.kind === 'heading') {
                groups.push({ group: row.group, options: [] });
            } else if (row.kind === 'option') {
                const last = groups.at(-1);
                if (last && (row.option.group ?? '') === last.group) {
                    last.options.push(row.option);
                } else {
                    groups.push({ group: '', options: [row.option] });
                }
            } else {
                createRow = row;
            }
        }

        return (
            <>
                {groups.map(({ group, options: groupOptions }) => (
                    <CommandGroup
                        key={group || '__ungrouped__'}
                        heading={group ? renderGroupLabel(group) : undefined}
                    >
                        {groupOptions.map(renderOptionItem)}
                    </CommandGroup>
                ))}
                {createRow && (
                    <CommandGroup>
                        {renderCreateItem(createRow.search)}
                    </CommandGroup>
                )}
            </>
        );
    };

    const triggerAria = {
        id,
        ref,
        role: 'combobox' as const,
        'aria-expanded': open,
        'aria-haspopup': 'listbox' as const,
        'aria-label': ariaLabel,
        'aria-labelledby': ariaLabelledBy,
        'aria-describedby': ariaDescribedBy,
        'aria-invalid': ariaInvalid,
    };

    const trigger = props.multiple ? (
        <PopoverAnchor asChild>
            <div
                data-disabled={disabled ? '' : undefined}
                className={cn(
                    'flex min-h-10 w-full flex-wrap items-center gap-1 rounded-md border border-input bg-background px-2 py-1 text-sm ring-offset-background focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2 data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50',
                    ariaInvalid === true || ariaInvalid === 'true'
                        ? 'border-destructive'
                        : undefined,
                    className,
                )}
            >
                {selectedOptions.map((option) => {
                    const remove = () => removeValue(option.value);
                    return (
                        <Fragment key={option.value}>
                            {props.renderChip ? (
                                props.renderChip(option, { remove, disabled })
                            ) : (
                                <ComboboxChip
                                    label={option.label}
                                    onRemove={remove}
                                    disabled={disabled}
                                />
                            )}
                        </Fragment>
                    );
                })}
                <PopoverTrigger asChild>
                    <button
                        type="button"
                        {...triggerAria}
                        disabled={disabled}
                        onKeyDown={handleTriggerKeyDown}
                        className="flex h-8 min-w-24 flex-1 items-center justify-between gap-2 rounded-sm px-1 text-left text-muted-foreground outline-none disabled:cursor-not-allowed"
                    >
                        <span className="truncate">
                            {selectedOptions.length === 0 ? placeholder : null}
                        </span>
                        <ChevronDown
                            aria-hidden
                            className="size-4 shrink-0 opacity-50"
                        />
                    </button>
                </PopoverTrigger>
            </div>
        </PopoverAnchor>
    ) : (
        <PopoverTrigger asChild>
            <button
                type="button"
                {...triggerAria}
                disabled={disabled}
                onKeyDown={handleTriggerKeyDown}
                className={cn(triggerClassName, className)}
            >
                <div
                    className={cn(
                        'min-w-0 flex-1 truncate',
                        !selectedOptions[0] && 'text-muted-foreground',
                    )}
                >
                    {selectedOptions[0]
                        ? props.renderValue
                            ? props.renderValue(selectedOptions[0])
                            : selectedOptions[0].label
                        : placeholder}
                </div>
                <ChevronDown
                    aria-hidden
                    className="size-4 shrink-0 opacity-50"
                />
            </button>
        </PopoverTrigger>
    );

    const hasRows = rows.length > 0;

    return (
        <Popover open={open} onOpenChange={handleOpenChange} modal>
            {trigger}
            <PopoverContent
                align="start"
                className={cn(
                    'w-[var(--radix-popover-trigger-width)] min-w-56 p-0',
                    contentClassName,
                )}
                onOpenAutoFocus={(event) => {
                    event.preventDefault();
                    const input = inputRef.current;
                    if (!input) return;
                    input.focus();
                    // Keep the caret after text typed on the trigger.
                    input.setSelectionRange(
                        input.value.length,
                        input.value.length,
                    );
                }}
            >
                <Command
                    shouldFilter={false}
                    value={activeValue}
                    onValueChange={setActiveValue}
                    onKeyDown={handleCommandKeyDown}
                    label={ariaLabel ?? placeholder}
                >
                    <CommandInput
                        ref={inputRef}
                        value={search}
                        onValueChange={changeSearch}
                        placeholder={searchPlaceholder}
                    />
                    <CommandList
                        ref={setListElement}
                        label={ariaLabel ?? placeholder}
                    >
                        {hasRows ? (
                            renderRows()
                        ) : (
                            <div className="py-6 text-center text-sm text-muted-foreground">
                                {loading ? 'Loading...' : emptyText}
                            </div>
                        )}
                    </CommandList>
                </Command>
                {/* Outside <Command>, whose Enter handling would select the
                    highlighted option instead of activating the button. */}
                {actions && actions.length > 0 && (
                    <div className="border-t p-1">
                        {actions.map((action) => (
                            <button
                                key={action.key}
                                type="button"
                                onClick={() => {
                                    const currentSearch = trimmedSearch;
                                    handleOpenChange(false);
                                    action.onSelect(currentSearch);
                                }}
                                className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm outline-none hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent focus-visible:text-accent-foreground [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground"
                            >
                                {action.icon}
                                {action.label}
                            </button>
                        ))}
                    </div>
                )}
            </PopoverContent>
        </Popover>
    );
}

export type ComboboxChipProps = {
    label: ReactNode;
    onRemove?: () => void;
    disabled?: boolean;
    removeLabel?: string;
    className?: string;
    style?: CSSProperties;
};

/** A selected value in a multi-select combobox, with a remove button. */
export function ComboboxChip({
    label,
    onRemove,
    disabled,
    removeLabel,
    className,
    style,
}: ComboboxChipProps) {
    return (
        <span
            className={cn(
                'inline-flex max-w-full items-center gap-0.5 rounded-full bg-muted py-0.5 pl-2 pr-0.5 text-xs font-medium text-foreground',
                !onRemove && 'pr-2',
                className,
            )}
            style={style}
        >
            <span className="truncate">{label}</span>
            {onRemove && (
                <button
                    type="button"
                    onClick={onRemove}
                    disabled={disabled}
                    aria-label={
                        removeLabel ??
                        (typeof label === 'string'
                            ? `Remove ${label}`
                            : 'Remove')
                    }
                    className="inline-flex size-4 shrink-0 items-center justify-center rounded-full opacity-70 hover:bg-foreground/10 hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none"
                >
                    <X aria-hidden className="size-3" />
                </button>
            )}
        </span>
    );
}
