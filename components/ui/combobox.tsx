'use client';

import { createVirtualizer } from '@ui-sdk/core';
import * as ComboboxPrimitive from '@ui-sdk/react/combobox';
import { matchRanges } from '@ui-sdk/react/text-match';
import { Check, ChevronDown, Plus, SearchIcon, X } from 'lucide-react';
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
    useSyncExternalStore,
} from 'react';

import { usePopupContainer } from '@/components/ui/popup-container';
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
    | { kind: 'option'; key: string; option: TOption; itemIndex: number };

type ListModel<TOption> = {
    /** Visible options by group, groups in first-seen order ('' is ungrouped). */
    sections: Array<{ group: string; options: TOption[] }>;
    /** The same, flattened into headings and options, for the virtualizer. */
    rows: Row<TOption>[];
    /** The visible options as UI SDK list data, in row order. */
    items: ComboboxPrimitive.ListItem<string>[];
    rowIndexByValue: Map<string, number>;
    firstEnabled: string | null;
    lastEnabled: string | null;
};

const HEADING_SIZE = 28;
// The list's `p-1`: the space above the first virtual row.
const LIST_PADDING = 4;

const triggerClassName =
    'flex h-10 w-full items-center justify-between gap-2 rounded-md border border-input bg-background px-3 py-2 text-left text-sm ring-offset-background focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 aria-[invalid=true]:border-destructive';

const itemClassName =
    "relative flex cursor-default select-none items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-none data-[disabled]:pointer-events-none data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground data-[disabled]:opacity-50 [&_svg:not([class*='size-'])]:size-4 [&_svg:not([class*='text-'])]:text-muted-foreground [&_svg]:pointer-events-none [&_svg]:shrink-0";

const headingClassName =
    'px-2 py-1.5 text-xs font-medium text-muted-foreground';

// UI SDK's own "contains" filter: case- and accent-insensitive.
const textMatches = (text: string, search: string) =>
    matchRanges(text, search, 'contains').length > 0;

const matchesSearch = (option: ComboboxOption, search: string) =>
    textMatches(option.label, search) ||
    (option.keywords?.some(
        (keyword) => !!keyword && textMatches(keyword, search),
    ) ??
        false);

const isPrintableKey = (event: KeyboardEvent) =>
    event.key.length === 1 &&
    event.key !== ' ' &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.altKey;

/** Filters the options and arranges them under their group headings. */
function buildListModel<TOption extends ComboboxOption>(
    options: readonly TOption[],
    search: string,
    shouldFilter: boolean,
): ListModel<TOption> {
    const trimmedSearch = search.trim();
    const visibleOptions =
        shouldFilter && trimmedSearch
            ? options.filter((option) => matchesSearch(option, trimmedSearch))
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

    const model: ListModel<TOption> = {
        sections: [],
        rows: [],
        items: [],
        rowIndexByValue: new Map(),
        firstEnabled: null,
        lastEnabled: null,
    };
    for (const [group, groupOptions] of groups) {
        model.sections.push({ group, options: groupOptions });
        if (group) {
            model.rows.push({ kind: 'heading', key: `group:${group}`, group });
        }
        for (const option of groupOptions) {
            model.rowIndexByValue.set(option.value, model.rows.length);
            model.rows.push({
                kind: 'option',
                key: `option:${option.value}`,
                option,
                itemIndex: model.items.length,
            });
            model.items.push({
                value: option.value,
                label: option.label,
                keywords: option.keywords?.filter(
                    (keyword): keyword is string => !!keyword,
                ),
                disabled: option.disabled,
            });
            if (!option.disabled) {
                model.firstEnabled ??= option.value;
                model.lastEnabled = option.value;
            }
        }
    }
    return model;
}

/**
 * A select with a search field, built on UI SDK's Combobox. The trigger is a
 * button showing the value (or chips, with `multiple`); the search field sits
 * at the top of the popup, which renders in the top layer.
 */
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

    const popupContainer = usePopupContainer();
    const [controller] = useState(() =>
        ComboboxPrimitive.createComboboxController<string, boolean>(),
    );

    const [open, setOpen] = useState(false);
    const [search, setSearch] = useState('');
    // The popup is positioned against the trigger (single) or the chips box
    // (multiple), as the search input lives inside the popup.
    const [anchor, setAnchor] = useState<HTMLElement | null>(null);
    const [createShown, setCreateShown] = useState(false);

    // Mirrors read inside UI SDK callbacks, which can run twice in one tick.
    const openRef = useRef(false);
    const searchRef = useRef('');
    const triggerRef = useRef<HTMLButtonElement | null>(null);
    const contentRef = useRef<HTMLDivElement | null>(null);
    const inputRef = useRef<HTMLInputElement | null>(null);
    const listRef = useRef<HTMLDivElement | null>(null);
    const highlightedRef = useRef<string | null>(null);
    // Set while typing on the trigger opens the list with that text.
    const typedOpenRef = useRef(false);
    const typingRef = useRef(false);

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
    const itemToLabel = useCallback(
        (value: string) => optionsByValue.get(value)?.label ?? value,
        [optionsByValue],
    );

    const rootValue = useMemo(
        () => (props.multiple ? [...props.value] : (props.value ?? null)),
        [props.multiple, props.value],
    );

    const listModel = useMemo(
        () => buildListModel(options, search, shouldFilter),
        [options, search, shouldFilter],
    );

    // Virtualization: UI SDK knows every visible option through `items`, so
    // keyboard navigation reaches rows that aren't rendered; `onHighlight`
    // scrolls them into view. The virtualizer reads the latest rows from here.
    const latest = useRef({
        model: listModel,
        virtualized,
        estimateOptionSize,
    });
    // Set during render too, so this render's rows and row refs (which
    // measure under a row's key) read the current rows, not the last ones.
    latest.current = { model: listModel, virtualized, estimateOptionSize };
    const [virtualizer] = useState(() =>
        createVirtualizer({
            count: () =>
                latest.current.virtualized
                    ? latest.current.model.rows.length
                    : 0,
            estimate: (index) =>
                latest.current.model.rows[index]?.kind === 'heading'
                    ? HEADING_SIZE
                    : latest.current.estimateOptionSize,
            key: (index) =>
                latest.current.model.rows[index]?.key ?? String(index),
            overscan: 8,
            scrollMargin: LIST_PADDING,
            // Keep the highlighted row rendered, for aria-activedescendant.
            keep: () => {
                const value = highlightedRef.current;
                const row =
                    value === null
                        ? undefined
                        : latest.current.model.rowIndexByValue.get(value);
                return row === undefined ? [] : [row];
            },
        }),
    );
    const virtualRows = useSyncExternalStore(
        virtualizer.subscribe,
        virtualizer.items,
        virtualizer.items,
    );
    // Rows changed without a scroll: lay them out again.
    useLayoutEffect(() => {
        latest.current = { model: listModel, virtualized, estimateOptionSize };
        virtualizer.refresh();
    }, [listModel, virtualized, estimateOptionSize, virtualizer]);

    const measureRefs = useRef(
        new Map<number, (el: HTMLDivElement | null) => () => void>(),
    );
    const measureRow = (index: number) => {
        let measure = measureRefs.current.get(index);
        if (!measure) {
            measure = (el) => virtualizer.measure(index, el);
            measureRefs.current.set(index, measure);
        }
        return measure;
    };

    const setTriggerRef = useCallback(
        (el: HTMLButtonElement | null) => {
            triggerRef.current = el;
            if (el && !props.multiple) setAnchor(el);
            if (typeof ref === 'function') {
                ref(el);
            } else if (ref) {
                ref.current = el;
            }
        },
        [ref, props.multiple],
    );

    const setListRef = useCallback(
        (el: HTMLDivElement | null) => {
            listRef.current = el;
            const disconnect =
                el && virtualized ? virtualizer.connect(el) : undefined;
            return () => {
                disconnect?.();
                listRef.current = null;
            };
        },
        [virtualized, virtualizer],
    );

    const setCreateRef = useCallback((el: HTMLDivElement | null) => {
        setCreateShown(!!el);
    }, []);

    // Once the list opens: focus the search field (UI SDK leaves focus where
    // it is when the input is inside the popup), then bring the highlighted
    // option, the selected one unless a search is typed, to the middle.
    useEffect(() => {
        if (!open) return;
        const focusInput = () => {
            const input = inputRef.current;
            if (!input?.isConnected) return false;
            if (document.activeElement !== input) {
                input.focus({ preventScroll: true });
                // Keep the caret after text typed on the trigger.
                input.setSelectionRange(input.value.length, input.value.length);
            }
            return document.activeElement === input;
        };
        focusInput();
        const frame = requestAnimationFrame(() => {
            // A pointer open also moves focus onto the highlighted option
            // right after; take it back so the caret is in the search field.
            const active = document.activeElement;
            if (
                active !== inputRef.current &&
                (!active ||
                    active === document.body ||
                    contentRef.current?.contains(active))
            ) {
                focusInput();
            }
            const list = listRef.current;
            const highlighted = controller.getHighlighted();
            if (!list || highlighted === null) return;
            if (latest.current.virtualized) {
                const row =
                    latest.current.model.rowIndexByValue.get(highlighted);
                if (row !== undefined) {
                    virtualizer.scrollToIndex(row, { align: 'center' });
                }
                return;
            }
            const item = list.querySelector(
                '[role="option"][data-highlighted]',
            );
            if (!item) return;
            // Scroll the list only; scrollIntoView could also scroll the page.
            const listRect = list.getBoundingClientRect();
            const itemRect = item.getBoundingClientRect();
            list.scrollTop +=
                itemRect.top -
                listRect.top -
                (listRect.height - itemRect.height) / 2;
        });
        return () => cancelAnimationFrame(frame);
    }, [open, controller, virtualizer]);

    const changeSearch = (nextSearch: string) => {
        if (nextSearch === searchRef.current) return;
        searchRef.current = nextSearch;
        setSearch(nextSearch);
        onSearchChange?.(nextSearch);
        // The first match gets the highlight; start the list from the top.
        if (listRef.current) listRef.current.scrollTop = 0;
    };

    const restoreFocus = () => {
        const active = document.activeElement;
        const lost =
            !active ||
            active === document.body ||
            !!contentRef.current?.contains(active);
        if (lost) triggerRef.current?.focus({ preventScroll: true });
    };

    const handleOpenChange = (
        nextOpen: boolean,
        reason?: ComboboxPrimitive.ComboboxOpenChangeReason,
    ) => {
        if (nextOpen === openRef.current) return;
        openRef.current = nextOpen;
        setOpen(nextOpen);
        if (nextOpen) {
            // Reset on open rather than on close, so the list keeps its
            // content while the popup fades out.
            if (!typedOpenRef.current) changeSearch('');
        } else if (reason !== 'focus-out') {
            // The combobox never returns focus itself; the trigger takes it
            // back from the search field, as Radix's popover did.
            queueMicrotask(restoreFocus);
        }
        onOpenChange?.(nextOpen);
    };

    // Both return whether the change is taken; the root cancels the rest,
    // as UI SDK asks of a controlled value it doesn't follow.
    const handleQueryChange = (
        query: string,
        reason: ComboboxPrimitive.ComboboxQueryChangeReason,
    ) => {
        // Typing, plus the clear after a toggle or create with `multiple`.
        // Refused: UI SDK writing the chosen label back on choice or close,
        // which would show up as a search on the next open.
        const accept =
            reason === 'input-change' ||
            reason === 'clear-press' ||
            (reason === 'imperative' && typingRef.current) ||
            (reason === 'item-press' && !!props.multiple);
        if (accept) changeSearch(query);
        return accept;
    };

    const handleValueChange = (
        nextValue: string | string[] | null,
        reason: ComboboxPrimitive.ComboboxValueChangeReason,
    ) => {
        // Only choices the user made; resets, restores and clears are refused.
        if (props.multiple) {
            if (
                !Array.isArray(nextValue) ||
                (reason !== 'item-press' && reason !== 'remove-press')
            ) {
                return false;
            }
            props.onChange(nextValue);
            return true;
        }
        if (typeof nextValue !== 'string' || reason !== 'item-press') {
            return false;
        }
        if (nextValue !== props.value) props.onChange(nextValue);
        return true;
    };

    const removeValue = (optionValue: string) => {
        if (!props.multiple) return;
        props.onChange(props.value.filter((value) => value !== optionValue));
    };

    const handleTriggerKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
        // Arrow keys open the list through UI SDK's trigger.
        if (openRef.current || disabled || !isPrintableKey(event)) return;
        // Typing on the focused trigger opens the list and starts searching.
        event.preventDefault();
        typedOpenRef.current = true;
        controller.setOpen(true);
        typedOpenRef.current = false;
        if (!openRef.current) return;
        // Through the controller, so UI SDK treats it as typed text (the
        // create row shows for it).
        typingRef.current = true;
        try {
            controller.setQuery(event.key);
        } finally {
            typingRef.current = false;
        }
    };

    const actionsRef = useRef<HTMLDivElement | null>(null);

    const handleInputKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
        if (event.nativeEvent.isComposing) return;
        const modified = event.altKey || event.ctrlKey || event.metaKey;
        if ((event.key === 'Home' || event.key === 'End') && !modified) {
            if (event.shiftKey) return;
            const target =
                event.key === 'Home'
                    ? listModel.firstEnabled
                    : listModel.lastEnabled;
            if (target !== null && controller.highlight(target)) {
                event.preventDefault();
            }
            return;
        }
        if (event.key !== 'Tab' || modified) return;
        const firstAction = actionsRef.current?.querySelector('button');
        if (firstAction && !event.shiftKey) {
            // Tab reaches the footer actions, as before.
            event.preventDefault();
            firstAction.focus();
            return;
        }
        // Leave like a native field: from the trigger, so the browser moves
        // focus on to the field after (or before) it. UI SDK closes the list.
        triggerRef.current?.focus({ preventScroll: true });
    };

    // Tab moves between the footer actions; Shift+Tab from the first goes
    // back to the search field, Tab from the last leaves like the input does.
    const handleActionKeyDown = (
        event: KeyboardEvent<HTMLButtonElement>,
        index: number,
        count: number,
    ) => {
        if (
            event.key !== 'Tab' ||
            event.altKey ||
            event.ctrlKey ||
            event.metaKey
        ) {
            return;
        }
        if (event.shiftKey && index === 0) {
            event.preventDefault();
            inputRef.current?.focus({ preventScroll: true });
        } else if (!event.shiftKey && index === count - 1) {
            triggerRef.current?.focus({ preventScroll: true });
            controller.close({ reason: 'focus-out' });
        }
    };

    const handleHighlight = (
        value: string | null,
        details: ComboboxPrimitive.ListHighlightDetails,
    ) => {
        highlightedRef.current = value;
        if (!virtualized) return;
        // Render the row (it's in `keep` now), then scroll to it, unless the
        // pointer moved the highlight onto a row it can already see.
        virtualizer.refresh();
        const row =
            value === null
                ? undefined
                : latest.current.model.rowIndexByValue.get(value);
        if (row !== undefined && !(details.event instanceof MouseEvent)) {
            virtualizer.scrollToIndex(row);
        }
    };

    const renderGroupLabel = (group: string) =>
        renderGroupHeading ? renderGroupHeading(group) : group;

    const renderOptionItem = (option: TOption, index?: number) => {
        const selected = selectedSet.has(option.value);
        return (
            <ComboboxPrimitive.ComboboxItem
                key={option.value}
                value={option.value}
                label={option.label}
                disabled={option.disabled}
                index={index}
                className={itemClassName}
            >
                <div className="min-w-0 flex-1">
                    {renderOption ? (
                        renderOption(option, { selected })
                    ) : (
                        <span className="block truncate">{option.label}</span>
                    )}
                </div>
                <ComboboxPrimitive.ComboboxItemIndicator
                    keepMounted
                    className="ml-auto flex shrink-0 opacity-0 data-[selected]:opacity-100"
                >
                    <Check aria-hidden className="size-4 text-foreground" />
                </ComboboxPrimitive.ComboboxItemIndicator>
            </ComboboxPrimitive.ComboboxItem>
        );
    };

    const renderRows = () => {
        if (virtualized) {
            if (listModel.rows.length === 0) return null;
            return (
                <div
                    data-slot="combobox-virtual-rows"
                    className="relative"
                    style={{ height: virtualizer.size() }}
                >
                    {virtualRows.map((virtualRow) => {
                        const row = listModel.rows[virtualRow.index];
                        if (!row) return null;
                        return (
                            <div
                                key={row.key}
                                ref={measureRow(virtualRow.index)}
                                className="absolute left-0 top-0 w-full"
                                style={{
                                    transform: `translateY(${virtualRow.start}px)`,
                                }}
                            >
                                {row.kind === 'heading' ? (
                                    <div
                                        role="presentation"
                                        className={headingClassName}
                                    >
                                        {renderGroupLabel(row.group)}
                                    </div>
                                ) : (
                                    renderOptionItem(row.option, row.itemIndex)
                                )}
                            </div>
                        );
                    })}
                </div>
            );
        }

        return listModel.sections.map(({ group, options: groupOptions }) =>
            group ? (
                <ComboboxPrimitive.ComboboxGroup key={`group:${group}`}>
                    <ComboboxPrimitive.ComboboxGroupLabel
                        className={headingClassName}
                    >
                        {renderGroupLabel(group)}
                    </ComboboxPrimitive.ComboboxGroupLabel>
                    {groupOptions.map((option) => renderOptionItem(option))}
                </ComboboxPrimitive.ComboboxGroup>
            ) : (
                <Fragment key="group:">
                    {groupOptions.map((option) => renderOptionItem(option))}
                </Fragment>
            ),
        );
    };

    const triggerAria = {
        id,
        ref: setTriggerRef,
        'aria-haspopup': 'listbox' as const,
        'aria-label': ariaLabel,
        'aria-labelledby': ariaLabelledBy,
        'aria-describedby': ariaDescribedBy,
        'aria-invalid': ariaInvalid,
        onKeyDown: handleTriggerKeyDown,
        // UI SDK prevents the press's default, so a click never focuses the
        // trigger, and closing would return focus to whatever had it before.
        // Focus it here, as a native button press would.
        onPointerDown: (event: React.PointerEvent<HTMLButtonElement>) => {
            if (event.button === 0 && !disabled) {
                event.currentTarget.focus({ preventScroll: true });
            }
        },
    };

    const trigger = props.multiple ? (
        <div
            ref={setAnchor}
            data-slot="combobox-field"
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
            <ComboboxPrimitive.ComboboxTrigger
                {...triggerAria}
                className="flex h-8 min-w-24 flex-1 items-center justify-between gap-2 rounded-sm px-1 text-left text-muted-foreground outline-none disabled:cursor-not-allowed"
            >
                <span className="truncate">
                    {selectedOptions.length === 0 ? placeholder : null}
                </span>
                <ChevronDown
                    aria-hidden
                    className="size-4 shrink-0 opacity-50"
                />
            </ComboboxPrimitive.ComboboxTrigger>
        </div>
    ) : (
        <ComboboxPrimitive.ComboboxTrigger
            {...triggerAria}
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
            <ChevronDown aria-hidden className="size-4 shrink-0 opacity-50" />
        </ComboboxPrimitive.ComboboxTrigger>
    );

    return (
        <ComboboxPrimitive.Combobox<string, boolean>
            controller={controller}
            container={popupContainer}
            multiple={!!props.multiple}
            value={rootValue}
            onValueChange={(nextValue, details) => {
                if (!handleValueChange(nextValue, details.reason)) {
                    details.cancel();
                }
            }}
            query={search}
            onQueryChange={(query, details) => {
                if (!handleQueryChange(query, details.reason)) {
                    details.cancel();
                }
            }}
            open={open}
            onOpenChange={(nextOpen, details) =>
                handleOpenChange(nextOpen, details.reason)
            }
            items={listModel.items}
            filter={false}
            itemToLabel={itemToLabel}
            autoHighlight="always"
            loop={false}
            onHighlight={handleHighlight}
            status={loading ? 'loading' : 'idle'}
            modal="pointer"
            disabled={disabled}
        >
            {trigger}
            <ComboboxPrimitive.ComboboxContent
                ref={contentRef}
                anchor={anchor}
                align="start"
                sideOffset={4}
                className={cn(
                    'flex max-h-[var(--available-height)] w-[var(--anchor-width)] min-w-56 flex-col overflow-hidden rounded-md border bg-popover p-0 text-popover-foreground shadow-md outline-none transition-opacity duration-150 data-[ending-style]:opacity-0 data-[starting-style]:opacity-0 motion-reduce:transition-none',
                    contentClassName,
                )}
            >
                <div
                    data-slot="combobox-search"
                    className="flex h-10 shrink-0 items-center gap-2 border-b px-3"
                >
                    <SearchIcon
                        aria-hidden
                        className="size-4 shrink-0 opacity-50"
                    />
                    <ComboboxPrimitive.ComboboxInput
                        autoFocus
                        ref={inputRef}
                        placeholder={searchPlaceholder}
                        aria-label={ariaLabel ?? placeholder}
                        onKeyDown={handleInputKeyDown}
                        className="flex h-10 w-full rounded-md bg-transparent py-3 text-sm outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50"
                    />
                </div>
                <ComboboxPrimitive.ComboboxEmpty className="py-6 text-center text-sm text-muted-foreground empty:p-0">
                    {(state) =>
                        state.empty && !createShown
                            ? loading
                                ? 'Loading...'
                                : emptyText
                            : null
                    }
                </ComboboxPrimitive.ComboboxEmpty>
                <ComboboxPrimitive.ComboboxList
                    ref={setListRef}
                    className="max-h-[300px] min-h-0 scroll-py-1 overflow-y-auto overflow-x-hidden p-1 empty:p-0"
                >
                    {renderRows()}
                    {onCreate && (
                        <ComboboxPrimitive.ComboboxCreate
                            ref={setCreateRef}
                            onCreate={(name) => {
                                // Not returned: a Promise would keep the list
                                // open until it settles.
                                onCreate(name);
                            }}
                            className={itemClassName}
                        >
                            {(state) => (
                                <>
                                    <Plus aria-hidden />
                                    <span className="truncate">
                                        {createLabel
                                            ? createLabel(state.query)
                                            : `Create "${state.query}"`}
                                    </span>
                                </>
                            )}
                        </ComboboxPrimitive.ComboboxCreate>
                    )}
                </ComboboxPrimitive.ComboboxList>
                {actions && actions.length > 0 && (
                    // Outside the list: Enter activates the focused button.
                    <div
                        ref={actionsRef}
                        data-slot="combobox-actions"
                        className="shrink-0 border-t p-1"
                    >
                        {actions.map((action, index) => (
                            <button
                                key={action.key}
                                type="button"
                                onKeyDown={(event) =>
                                    handleActionKeyDown(
                                        event,
                                        index,
                                        actions.length,
                                    )
                                }
                                onClick={() => {
                                    const currentSearch =
                                        searchRef.current.trim();
                                    controller.close();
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
            </ComboboxPrimitive.ComboboxContent>
        </ComboboxPrimitive.Combobox>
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
