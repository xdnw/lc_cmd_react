import React, { useDeferredValue, useRef, useState, useMemo, KeyboardEventHandler, useEffect, useCallback, useLayoutEffect, memo, useId } from "react";
import { createPortal } from "react-dom";
import { Virtuoso, VirtuosoHandle } from "react-virtuoso";
import { useDialog } from "../layout/DialogContext";
import { Button } from "../ui/button";
import { TypeBreakdown } from "../../utils/Command";
import Loading from "../ui/loading";
import { useSyncedState } from "@/utils/StateUtil";
import { cn } from "@/lib/utils";
import {
    toPlainSelectOptions,
    dedupeByValue,
    resolveInitialSelection,
    resolveOptionMatch,
    resolveOptionForToken,
    resolveSelectionInput,
    serializeSelection,
    summarizeOptions,
    type SelectOption,
    type SelectResolution,
} from "./selectValueUtils";
import { buildPlaceholderTypeOptions } from "./argInputMetadata";
import { COMMAND_POPUP_OPEN_ATTR } from "./commandKeyboard";
import { getSearchListKeyboardAction, getSearchListOptionId, useSearchListActiveNavigation } from "./searchListPrimitives";

// ----------------------------------------------------------------------
// Sub-Components (Extracted to prevent inline JSX functions)
// ----------------------------------------------------------------------

interface SelectedChipProps {
    option: SelectOption;
    onRemove: (option: SelectOption) => void;
}

const SelectedChip = memo(function SelectedChip({ option, onRemove }: SelectedChipProps) {
    const handleRemoveClick = useCallback((e: React.MouseEvent<HTMLButtonElement>) => {
        e.stopPropagation();
        onRemove(option);
    }, [option, onRemove]);

    return (
        <span className="flex max-w-full items-center gap-1 rounded-sm border border-border/60 bg-muted/15 px-1.5 py-0.5 text-[11px]">
            {option.icon && (
                <img src={option.icon} alt="" className="w-3.5 h-3.5 object-contain inline-block" />
            )}
            <span className="truncate">{option.label || option.value}</span>
            <button
                type="button"
                tabIndex={-1}
                aria-label={`Remove ${option.label || option.value}`}
                className="font-bold text-muted-foreground transition-colors hover:text-destructive focus:outline-none"
                onClick={handleRemoveClick}
            >
                &times;
            </button>
        </span>
    );
});

interface DropdownItemProps {
    option: SelectOption;
    index: number;
    isHighlighted: boolean;
    isSelected: boolean;
    optionId: string;
    onToggle: (option: SelectOption) => void;
    onHover: (index: number) => void;
}

const DropdownItem = memo(function DropdownItem({
    option,
    index,
    isHighlighted,
    isSelected,
    optionId,
    onToggle,
    onHover,
}: DropdownItemProps) {
    const handleMouseDown = useCallback((event: React.MouseEvent<HTMLDivElement>) => {
        // Keep the text field focused so portal clicks do not collapse the popup before selection.
        event.preventDefault();
    }, []);

    const handleClick = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
        e.stopPropagation();
        onToggle(option);
    }, [option, onToggle]);

    const handleMouseEnter = useCallback(() => {
        onHover(index);
    }, [index, onHover]);

    return (
        <div
            id={optionId}
            role="option"
            aria-selected={isHighlighted}
            onMouseDown={handleMouseDown}
            onMouseEnter={handleMouseEnter}
            onClick={handleClick}
            className={`
                flex items-center gap-2 px-2.5 py-1.5 cursor-pointer text-[13px] select-none transition-colors
                ${isHighlighted ? 'bg-accent/70' : 'bg-transparent'}
                ${isSelected ? 'bg-primary/8 font-medium text-foreground' : 'text-foreground'}
      `}
        >
            {option.icon && (
                <img src={option.icon} loading="lazy" alt="" className="w-4 h-4 mr-2 object-contain inline-block" />
            )}
            <div className="min-w-0 flex-1">
                <div className="truncate">{option.label || option.value}</div>
                {option.subtext ? (
                    <div className="truncate text-[11px] text-muted-foreground">{option.subtext}</div>
                ) : null}
            </div>
        </div>
    );
});

// ----------------------------------------------------------------------
// Wrapper Components
// ----------------------------------------------------------------------

export function ListComponentBreakdown({ breakdown, argName, isMulti, initialValue, setOutputValue }: {
    breakdown: TypeBreakdown;
    argName: string;
    isMulti: boolean;
    initialValue: string;
    setOutputValue: (name: string, value: string) => void;
}) {
    const labelled = useMemo(() => buildPlaceholderTypeOptions(breakdown), [breakdown]);

    return <ListComponent argName={argName} options={labelled} isMulti={isMulti} initialValue={initialValue} setOutputValue={setOutputValue} />;
}

export function ListComponentOptions({ options, subtext, argName, isMulti, initialValue, setOutputValue }: {
    options: string[];
    subtext?: string[];
    argName: string;
    isMulti: boolean;
    initialValue: string;
    setOutputValue: (name: string, value: string) => void;
}) {
    const labelled = useMemo(() => toPlainSelectOptions(options, subtext), [options, subtext]);

    return <ListComponent argName={argName} options={labelled} isMulti={isMulti} initialValue={initialValue} setOutputValue={setOutputValue} />;
}

type ListComponentProps = {
    argName: string;
    options: SelectOption[];
    isMulti: boolean;
    initialValue: string;
    setOutputValue: (name: string, value: string) => void;
    allowCustomOption?: boolean;
    onSearchValueChange?: (value: string) => void;
    resolvePaste?: (input: string, base: SelectOption[]) => Promise<SelectResolution>;
    searchPlaceholder?: string;
    optionsArePrefiltered?: boolean;
    loadingOptions?: boolean;
    emptyMessage?: string;
};

type SearchIndexEntry = {
    option: SelectOption;
    labelLower: string;
    valueLower: string;
    aliasLower: string[];
    subtextLower: string;
};

const LIST_DROPDOWN_ROW_HEIGHT = 52;
const LIST_DROPDOWN_OVERSCAN = 6;
const LIST_DROPDOWN_PAGE_SIZE = 8;
const MULTI_SELECT_SHORTCUT_LABEL = "Ctrl+A or Cmd+A";
type PopupListInputAction =
    | { type: "open" }
    | { type: "close" }
    | { type: "blur-input" }
    | { type: "move"; nextIndex: number }
    | { type: "commit-highlighted" }
    | { type: "commit-freeform" }
    | { type: "remove-last" }
    | { type: "none" };

function getPopupListInputAction({
    key,
    isOpen,
    itemCount,
    activeIndex,
    inputValue,
    canOpenOnEnter,
    allowBackspaceRemove,
    allowFreeformCommit,
}: {
    key: string;
    isOpen: boolean;
    itemCount: number;
    activeIndex: number;
    inputValue: string;
    canOpenOnEnter: boolean;
    allowBackspaceRemove: boolean;
    allowFreeformCommit: boolean;
}): PopupListInputAction {
    if (key === "Escape") {
        return isOpen ? { type: "close" } : { type: "blur-input" };
    }

    if (key === "Tab") {
        return isOpen ? { type: "close" } : { type: "none" };
    }

    if (!isOpen) {
        if (key === "ArrowDown" || key === "ArrowUp" || (key === "Enter" && canOpenOnEnter)) {
            return { type: "open" };
        }

        return { type: "none" };
    }

    if (key === "Enter" && allowFreeformCommit && itemCount === 0 && inputValue.trim().length > 0) {
        return { type: "commit-freeform" };
    }

    const searchListAction = getSearchListKeyboardAction({
        key,
        itemCount,
        activeIndex,
        hasQuery: inputValue.trim().length > 0,
        pageSize: LIST_DROPDOWN_PAGE_SIZE,
        wrapArrowUp: false,
    });

    if (searchListAction.type === "move") {
        return { type: "move", nextIndex: searchListAction.nextIndex };
    }

    if (searchListAction.type === "activate") {
        return { type: "commit-highlighted" };
    }

    if (key === "Backspace" && allowBackspaceRemove && !inputValue) {
        return { type: "remove-last" };
    }

    return { type: "none" };
}

function isToggleAllShortcut(event: React.KeyboardEvent<HTMLInputElement>, inputValue: string): boolean {
    if (event.defaultPrevented || event.altKey || event.shiftKey) {
        return false;
    }

    if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "a") {
        return false;
    }

    if (inputValue.length > 0) {
        return false;
    }

    return event.currentTarget.selectionStart === event.currentTarget.selectionEnd;
}

function useFilteredOptions({
    options,
    optionsArePrefiltered,
    isOpen,
    inputValue,
}: {
    options: SelectOption[];
    optionsArePrefiltered: boolean;
    isOpen: boolean;
    inputValue: string;
}) {
    const deferredInputValue = useDeferredValue(inputValue);
    const normalizedSearchValue = deferredInputValue.trim().toLowerCase();
    const shouldBuildSearchIndex = !optionsArePrefiltered && isOpen && normalizedSearchValue.length > 0;
    const searchIndex = useMemo<SearchIndexEntry[]>(() => {
        if (!shouldBuildSearchIndex) {
            return [];
        }

        return options.map((option) => ({
            option,
            labelLower: (option.label || option.value).toLowerCase(),
            valueLower: option.value.toLowerCase(),
            aliasLower: (option.aliases ?? []).map((alias) => alias.toLowerCase()),
            subtextLower: option.subtext?.toLowerCase() ?? "",
        }));
    }, [options, shouldBuildSearchIndex]);

    return useMemo(() => {
        if (!isOpen) return [] as SelectOption[];
        if (optionsArePrefiltered) {
            return options;
        }
        if (!normalizedSearchValue) {
            return options;
        }

        const exactMatches: SelectOption[] = [];
        const partialMatches: SelectOption[] = [];

        for (const entry of searchIndex) {
            const { option, labelLower, valueLower, aliasLower, subtextLower } = entry;
            const isMatch = labelLower.includes(normalizedSearchValue)
                || valueLower.includes(normalizedSearchValue)
                || aliasLower.some((alias) => alias.includes(normalizedSearchValue))
                || subtextLower.includes(normalizedSearchValue);

            if (!isMatch) {
                continue;
            }

            if (labelLower === normalizedSearchValue || valueLower === normalizedSearchValue || aliasLower.some((alias) => alias === normalizedSearchValue)) {
                exactMatches.push(option);
            } else {
                partialMatches.push(option);
            }
        }

        return exactMatches.concat(partialMatches);
    }, [isOpen, normalizedSearchValue, options, optionsArePrefiltered, searchIndex]);
}

function DropdownPanel({
    isOpen,
    filteredOptions,
    loadingOptions,
    emptyMessage,
    listboxId,
    anchorRef,
    virtuosoRef,
    panelRef,
    onPopupPointerDown,
    onPopupPointerUp,
    renderItem,
}: {
    isOpen: boolean;
    filteredOptions: SelectOption[];
    loadingOptions: boolean;
    emptyMessage?: string;
    listboxId: string;
    anchorRef: React.RefObject<HTMLElement | null>;
    virtuosoRef: React.RefObject<VirtuosoHandle | null>;
    panelRef: React.RefObject<HTMLDivElement | null>;
    onPopupPointerDown: () => void;
    onPopupPointerUp: () => void;
    renderItem: (index: number, option: SelectOption) => React.ReactNode;
}) {
    const [style, setStyle] = useState<React.CSSProperties>({
        position: "fixed",
        top: -9999,
        left: -9999,
        width: 0,
        maxHeight: 300,
        visibility: "hidden",
        zIndex: 90,
        pointerEvents: "auto",
    });

    const updatePosition = useCallback(() => {
        const anchor = anchorRef.current;
        const panel = panelRef.current;
        if (!anchor || !panel) {
            return;
        }

        const anchorRect = anchor.getBoundingClientRect();
        const panelRect = panel.getBoundingClientRect();
        const viewportPadding = 8;
        const desiredTop = anchorRect.bottom + 4;
        const availableBelow = window.innerHeight - desiredTop - viewportPadding;
        const availableAbove = anchorRect.top - viewportPadding - 4;
        const shouldOpenAbove = availableBelow < 180 && availableAbove > availableBelow;
        // Wrapping chips can consume the space on either side. Do not make
        // the menu overlap the focused field to maintain a minimum height.
        const maxHeight = Math.max(0, Math.min(300, shouldOpenAbove ? availableAbove : availableBelow));
        const measuredHeight = Math.min(panelRect.height || maxHeight, maxHeight);
        const top = shouldOpenAbove
            ? Math.max(viewportPadding, anchorRect.top - measuredHeight - 4)
            : Math.min(desiredTop, window.innerHeight - measuredHeight - viewportPadding);
        const width = Math.max(0, Math.min(Math.max(anchorRect.width, 160), window.innerWidth - 2 * viewportPadding));
        const left = Math.min(
            Math.max(viewportPadding, anchorRect.left),
            Math.max(viewportPadding, window.innerWidth - width - viewportPadding),
        );

        setStyle(previous => previous.visibility === "visible"
            && previous.top === top && previous.left === left
            && previous.width === width && previous.maxHeight === maxHeight
            ? previous
            : { ...previous, top, left, width, maxHeight, visibility: "visible" });
    }, [anchorRef, panelRef]);

    useLayoutEffect(() => {
        if (!isOpen) {
            return;
        }

        updatePosition();

        // The field can grow or shrink as chips wrap, and a filtered or
        // loading list can change panel height while it is open. Neither
        // change necessarily emits window resize/scroll.
        let frame: number | null = null;
        const schedulePosition = () => {
            if (frame != null) return;
            frame = window.requestAnimationFrame(() => {
                frame = null;
                updatePosition();
            });
        };
        const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(schedulePosition);
        if (anchorRef.current) observer?.observe(anchorRef.current);
        if (panelRef.current) observer?.observe(panelRef.current);
        window.addEventListener("resize", schedulePosition);
        window.addEventListener("scroll", schedulePosition, true);
        return () => {
            if (frame != null) window.cancelAnimationFrame(frame);
            observer?.disconnect();
            window.removeEventListener("resize", schedulePosition);
            window.removeEventListener("scroll", schedulePosition, true);
        };
    }, [isOpen, updatePosition, anchorRef, panelRef]);

    const renderedPanelMaxHeight = typeof style.maxHeight === "number" ? style.maxHeight : 300;
    const virtuosoStyle = useMemo(() => ({
        height: `${Math.min(filteredOptions.length * LIST_DROPDOWN_ROW_HEIGHT, renderedPanelMaxHeight)}px`,
    }), [filteredOptions.length, renderedPanelMaxHeight]);

    const computeItemKey = useCallback((_: number, option: SelectOption) => option.value, []);
    const handleWheelCapture = useCallback((event: React.WheelEvent<HTMLDivElement>) => {
        event.stopPropagation();
    }, []);

    if (!isOpen || typeof document === "undefined") {
        return null;
    }

    return createPortal(
        <div
            ref={panelRef}
            id={listboxId}
            role="listbox"
            style={style}
            className="pointer-events-auto overflow-hidden rounded-md border border-border/70 bg-background shadow-lg"
            onPointerDownCapture={onPopupPointerDown}
            onPointerUpCapture={onPopupPointerUp}
            onPointerCancelCapture={onPopupPointerUp}
            onWheelCapture={handleWheelCapture}
        >
            {loadingOptions ? (
                <div className="p-4 flex justify-center"><Loading /></div>
            ) : filteredOptions.length === 0 ? (
                <div className="p-3 text-center text-xs text-muted-foreground">{emptyMessage ?? "No matching options."}</div>
            ) : (
                <Virtuoso
                    ref={virtuosoRef}
                    style={virtuosoStyle}
                    totalCount={filteredOptions.length}
                    data={filteredOptions}
                    computeItemKey={computeItemKey}
                    defaultItemHeight={LIST_DROPDOWN_ROW_HEIGHT}
                    overscan={LIST_DROPDOWN_OVERSCAN}
                    itemContent={renderItem}
                />
            )}
        </div>,
        document.body,
    );
}

function useCloseOnBlur({
    containerRef,
    panelRef,
    popupPointerDownRef,
    setIsOpen,
}: {
    containerRef: React.RefObject<HTMLDivElement | null>;
    panelRef: React.RefObject<HTMLDivElement | null>;
    popupPointerDownRef: React.MutableRefObject<boolean>;
    setIsOpen: (next: boolean) => void;
}) {
    return useCallback((e: React.FocusEvent<HTMLDivElement>) => {
        const nextTarget = e.relatedTarget;
        if (nextTarget instanceof Node) {
            if (containerRef.current?.contains(nextTarget) || panelRef.current?.contains(nextTarget)) {
                return;
            }
        }

        if (popupPointerDownRef.current) {
            return;
        }

        setIsOpen(false);
    }, [containerRef, panelRef, popupPointerDownRef, setIsOpen]);
}

function usePopupListSearchState({
    options,
    optionsArePrefiltered,
    onSearchValueChange,
}: {
    options: SelectOption[];
    optionsArePrefiltered: boolean;
    onSearchValueChange?: (value: string) => void;
}) {
    const [inputValue, setInputValue] = useState("");
    const [isOpen, setIsOpen] = useState(false);
    const filteredOptions = useFilteredOptions({ options, optionsArePrefiltered, isOpen, inputValue });
    const containerRef = useRef<HTMLDivElement>(null);
    const panelRef = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLInputElement>(null);
    const virtuosoRef = useRef<VirtuosoHandle>(null);
    const listboxId = useId();
    const popupPointerDownRef = useRef(false);

    const scrollToOptionIndex = useCallback((index: number, align: "start" | "center" | "end") => {
        virtuosoRef.current?.scrollToIndex({ index, align, behavior: "auto" });
    }, []);

    const {
        activeIndex: highlightedIndex,
        setActiveIndex: setHighlightedIndex,
        moveActiveIndex,
        resetActiveIndex,
    } = useSearchListActiveNavigation({
        itemCount: filteredOptions.length,
        scrollToIndex: scrollToOptionIndex,
    });

    useEffect(() => {
        if (!isOpen) {
            resetActiveIndex();
            return;
        }

        resetActiveIndex("start");
    }, [filteredOptions, isOpen, resetActiveIndex]);

    const handleBlur = useCloseOnBlur({
        containerRef,
        panelRef,
        popupPointerDownRef,
        setIsOpen,
    });

    const markPopupPointerDown = useCallback(() => {
        popupPointerDownRef.current = true;
    }, []);

    const clearPopupPointerDown = useCallback(() => {
        window.setTimeout(() => {
            popupPointerDownRef.current = false;
        }, 0);
    }, []);

    const handleContainerClick = useCallback(() => {
        setIsOpen(true);
        onSearchValueChange?.(inputValue);
        inputRef.current?.focus();
    }, [inputValue, onSearchValueChange]);

    const handleInputChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
        const nextValue = e.target.value;
        setInputValue(nextValue);
        setIsOpen(true);
        onSearchValueChange?.(nextValue);
    }, [onSearchValueChange]);

    const handleInputFocus = useCallback(() => {
        setIsOpen(true);
        onSearchValueChange?.(inputValue);
    }, [inputValue, onSearchValueChange]);

    const handleItemHover = useCallback((index: number) => {
        setHighlightedIndex(index);
    }, [setHighlightedIndex]);

    const clearSearch = useCallback(() => {
        setInputValue("");
    }, []);

    const closePopup = useCallback(() => {
        setIsOpen(false);
        setInputValue("");
    }, []);

    const activeDescendantId = isOpen && filteredOptions[highlightedIndex]
        ? getSearchListOptionId(listboxId, filteredOptions[highlightedIndex].value)
        : undefined;

    return {
        inputValue,
        clearSearch,
        isOpen,
        setIsOpen,
        closePopup,
        filteredOptions,
        highlightedIndex,
        moveHighlightedIndex: moveActiveIndex,
        handleBlur,
        handleContainerClick,
        handleInputChange,
        handleInputFocus,
        handleItemHover,
        containerRef,
        panelRef,
        inputRef,
        virtuosoRef,
        listboxId,
        activeDescendantId,
        markPopupPointerDown,
        clearPopupPointerDown,
    };
}

function usePopupListInputKeyDown({
    isOpen,
    itemCount,
    activeIndex,
    inputValue,
    canOpenOnEnter,
    allowBackspaceRemove,
    allowFreeformCommit,
    onOpen,
    onClose,
    onMove,
    onCommitHighlighted,
    onCommitFreeform,
    onRemoveLast,
    onBlurInput,
}: {
    isOpen: boolean;
    itemCount: number;
    activeIndex: number;
    inputValue: string;
    canOpenOnEnter: boolean;
    allowBackspaceRemove: boolean;
    allowFreeformCommit: boolean;
    onOpen: () => void;
    onClose: () => void;
    onMove: (nextIndex: number) => void;
    onCommitHighlighted: () => void;
    onCommitFreeform: () => void;
    onRemoveLast?: () => void;
    onBlurInput: () => void;
}) {
    return useCallback<KeyboardEventHandler<HTMLInputElement>>((event) => {
        const action = getPopupListInputAction({
            key: event.key,
            isOpen,
            itemCount,
            activeIndex,
            inputValue,
            canOpenOnEnter,
            allowBackspaceRemove,
            allowFreeformCommit,
        });

        switch (action.type) {
            case "open":
                event.preventDefault();
                onOpen();
                return;
            case "close":
                event.preventDefault();
                onClose();
                return;
            case "blur-input":
                event.preventDefault();
                onBlurInput();
                return;
            case "move":
                event.preventDefault();
                onMove(action.nextIndex);
                return;
            case "commit-highlighted":
                event.preventDefault();
                onCommitHighlighted();
                return;
            case "commit-freeform":
                if (!inputValue) {
                    return;
                }
                event.preventDefault();
                onCommitFreeform();
                return;
            case "remove-last":
                onRemoveLast?.();
                return;
            default:
                return;
        }
    }, [activeIndex, allowBackspaceRemove, allowFreeformCommit, canOpenOnEnter, inputValue, isOpen, itemCount, onBlurInput, onClose, onCommitFreeform, onCommitHighlighted, onMove, onOpen, onRemoveLast]);
}

function SingleSelectListComponent({ argName, options, initialValue, setOutputValue, allowCustomOption = false, onSearchValueChange, optionsArePrefiltered = false, loadingOptions = false, emptyMessage, resolvePaste, searchPlaceholder = "Search..." }: Omit<ListComponentProps, "isMulti">) {
    const { showDialog } = useDialog();
    const pasteVersion = useRef(0);
    useLayoutEffect(() => {
        pasteVersion.current++;
        return () => { pasteVersion.current++; };
    }, [argName, initialValue, resolvePaste]);
    const normalizedInitialSelection = useMemo(
        () => resolveInitialSelection(initialValue || '', options, false, allowCustomOption)[0] ?? null,
        [allowCustomOption, initialValue, options],
    );
    const [value, setValue] = useSyncedState<SelectOption | null>(normalizedInitialSelection);
    const {
        inputValue,
        clearSearch,
        isOpen,
        setIsOpen,
        closePopup,
        filteredOptions,
        highlightedIndex,
        moveHighlightedIndex,
        handleBlur,
        handleContainerClick,
        handleInputChange,
        handleInputFocus,
        handleItemHover,
        containerRef,
        panelRef,
        inputRef,
        virtuosoRef,
        listboxId,
        activeDescendantId,
        markPopupPointerDown,
        clearPopupPointerDown,
    } = usePopupListSearchState({ options, optionsArePrefiltered, onSearchValueChange });

    const syncOutput = useCallback((selection: SelectOption | null) => {
        pasteVersion.current++;
        setOutputValue(argName, selection?.value ?? '');
    }, [argName, setOutputValue]);

    useEffect(() => {
        const normalizedValue = normalizedInitialSelection?.value ?? '';
        if ((initialValue || '') !== normalizedValue) {
            syncOutput(normalizedInitialSelection);
        }
    }, [initialValue, normalizedInitialSelection, syncOutput]);

    const allowDeferredFreeformCommit = allowCustomOption && !loadingOptions;

    const selectOption = useCallback((option: SelectOption | undefined, inputString?: string) => {
        const resolvedOption = option ?? (allowCustomOption && inputString?.trim()
            ? resolveOptionForToken(inputString, options)
            : undefined);
        if (!resolvedOption?.value) {
            showDialog("Invalid value", <>The value <kbd className='bg-secondary rounded px-0.5'>{inputString}</kbd> is not a valid option.</>);
            return;
        }

        const nextSelection = value?.value === resolvedOption.value ? null : resolvedOption;
        setValue(nextSelection);
        syncOutput(nextSelection);
        closePopup();
    }, [allowCustomOption, closePopup, options, showDialog, syncOutput, setValue, value?.value]);

    const clearSelection = useCallback((event: React.MouseEvent<HTMLButtonElement>) => {
        event.stopPropagation();
        setValue(null);
        syncOutput(null);
        clearSearch();
        setIsOpen(false);
        inputRef.current?.focus();
    }, [clearSearch, inputRef, setIsOpen, setValue, syncOutput]);

    const handleKeyDown = usePopupListInputKeyDown({
        isOpen,
        itemCount: filteredOptions.length,
        activeIndex: highlightedIndex,
        inputValue,
        canOpenOnEnter: inputValue.trim().length > 0 || value == null,
        allowBackspaceRemove: false,
        allowFreeformCommit: allowDeferredFreeformCommit,
        onOpen: () => setIsOpen(true),
        onClose: closePopup,
        onBlurInput: () => inputRef.current?.blur(),
        onMove: moveHighlightedIndex,
        onCommitHighlighted: () => selectOption(filteredOptions[highlightedIndex], inputValue),
        onCommitFreeform: () => selectOption(undefined, inputValue),
    });

    const handleInputPaste = useCallback((e: React.ClipboardEvent<HTMLInputElement>) => {
        const pastedText = e.clipboardData.getData('text');
        if (!pastedText) return;

        // Deferred lists only hold matches for the last search. Let paste
        // populate the search field so the full shared dataset can resolve it.
        if (optionsArePrefiltered && !allowCustomOption) return;
        if (resolvePaste) {
            e.preventDefault();
            const version = ++pasteVersion.current;
            void resolvePaste(pastedText, []).then(({ selection }) => {
                if (pasteVersion.current !== version) return;
                const option = selection[0];
                if (!option) {
                    showDialog("Choose one option", <>Could not uniquely match: <kbd>{pastedText}</kbd></>);
                    return;
                }
                setValue(option);
                syncOutput(option);
                closePopup();
            }, error => {
                if (pasteVersion.current === version) showDialog("Could not load options", String(error));
            });
            return;
        }

        const match = resolveOptionMatch(pastedText.trim(), options);
        const resolvedOption = match.option ?? (allowCustomOption ? resolveOptionForToken(pastedText, options) : null);
        if (resolvedOption?.value) {
            e.preventDefault();
            setValue(resolvedOption);
            syncOutput(resolvedOption);
            setIsOpen(false);
            inputRef.current?.blur();
            return;
        }

        showDialog(
            "Invalid value",
            <>
                The value <kbd className='bg-secondary rounded px-0.5'>{pastedText.trim()}</kbd> did not match any option.
                <div className="mt-2 text-xs text-muted-foreground">Available options: {summarizeOptions(options)}</div>
            </>,
        );
    }, [allowCustomOption, closePopup, inputRef, options, optionsArePrefiltered, resolvePaste, setIsOpen, setValue, showDialog, syncOutput]);

    const handleInputCopy = useCallback((e: React.ClipboardEvent<HTMLInputElement>) => {
        if (inputRef.current && inputRef.current.selectionStart !== inputRef.current.selectionEnd) {
            return;
        }

        if (value) {
            e.preventDefault();
            e.clipboardData.setData('text/plain', value.label || value.value);
        }
    }, [inputRef, value]);

    const renderItem = useCallback((index: number, option: SelectOption) => (
        <DropdownItem
            option={option}
            index={index}
            isHighlighted={index === highlightedIndex}
            isSelected={value?.value === option.value}
            optionId={getSearchListOptionId(listboxId, option.value)}
            onToggle={selectOption}
            onHover={handleItemHover}
        />
    ), [handleItemHover, highlightedIndex, listboxId, selectOption, value?.value]);

    const placeholderText = value && !inputValue
        ? (value.label || value.value)
        : searchPlaceholder;

    return (
        <div
            className={cn("relative flex flex-col gap-2", isOpen && "z-40")}
            ref={containerRef}
            onBlur={handleBlur}
            {...{ [COMMAND_POPUP_OPEN_ATTR]: isOpen ? "true" : "false" }}
        >
            <div
                className="flex min-h-8 flex-wrap items-center gap-1 rounded-md border border-border/70 bg-background p-1 transition-all focus-within:border-primary/40 focus-within:ring-1 focus-within:ring-primary/20 cursor-text"
                onClick={handleContainerClick}
            >
                <input
                    ref={inputRef}
                    type="text"
                    value={inputValue}
                    onChange={event => { pasteVersion.current++; handleInputChange(event); }}
                    onKeyDown={handleKeyDown}
                    onFocus={handleInputFocus}
                    onPaste={handleInputPaste}
                    onCopy={handleInputCopy}
                    role="combobox"
                    aria-autocomplete="list"
                    aria-expanded={isOpen}
                    aria-haspopup="listbox"
                    aria-controls={listboxId}
                    aria-activedescendant={activeDescendantId}
                    placeholder={placeholderText}
                    className="min-w-24 flex-1 bg-transparent px-1 py-0.5 text-[13px] text-foreground outline-none placeholder:text-muted-foreground"
                />
                {value ? (
                    <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        tabIndex={-1}
                        aria-label="Clear selected option."
                        title="Clear selection"
                        onClick={clearSelection}
                        className="ml-auto h-5 border-l border-border/60 px-1.5 text-[10px]"
                    >
                        Clear
                    </Button>
                ) : null}
            </div>

            <DropdownPanel
                isOpen={isOpen}
                filteredOptions={filteredOptions}
                loadingOptions={loadingOptions}
                emptyMessage={emptyMessage}
                listboxId={listboxId}
                anchorRef={containerRef}
                virtuosoRef={virtuosoRef}
                panelRef={panelRef}
                onPopupPointerDown={markPopupPointerDown}
                onPopupPointerUp={clearPopupPointerDown}
                renderItem={renderItem}
            />
        </div>
    );
}

function MultiSelectListComponent({ argName, options, initialValue, setOutputValue, allowCustomOption = false, onSearchValueChange, optionsArePrefiltered = false, loadingOptions = false, emptyMessage, resolvePaste, searchPlaceholder = "Search..." }: Omit<ListComponentProps, "isMulti">) {
    const { showDialog } = useDialog();
    const pasteVersion = useRef(0);
    useLayoutEffect(() => {
        pasteVersion.current++;
        return () => { pasteVersion.current++; };
    }, [argName, initialValue, resolvePaste]);
    const helperHintId = useId();

    const normalizedInitialSelection = useMemo(() => {
        return resolveInitialSelection(initialValue || '', options, true, allowCustomOption);
    }, [allowCustomOption, initialValue, options]);

    const [value, setValue] = useSyncedState<SelectOption[]>(normalizedInitialSelection);
    const {
        inputValue,
        clearSearch,
        isOpen,
        setIsOpen,
        closePopup,
        filteredOptions,
        highlightedIndex,
        moveHighlightedIndex,
        handleBlur,
        handleContainerClick,
        handleInputChange,
        handleInputFocus,
        handleItemHover,
        containerRef,
        panelRef,
        inputRef,
        virtuosoRef,
        listboxId,
        activeDescendantId,
        markPopupPointerDown,
        clearPopupPointerDown,
    } = usePopupListSearchState({ options, optionsArePrefiltered, onSearchValueChange });

    const selectedValueSet = useMemo(() => new Set(value.map((v) => v.value)), [value]);
    const allOptionsSelected = options.length > 0 && selectedValueSet.size === options.length;

    const syncOutput = useCallback((selection: SelectOption[]) => {
        pasteVersion.current++;
        setOutputValue(argName, serializeSelection(selection, true));
    }, [argName, setOutputValue]);

    useEffect(() => {
        const normalizedValue = serializeSelection(normalizedInitialSelection, true);
        if ((initialValue || '') !== normalizedValue) {
            syncOutput(normalizedInitialSelection);
        }
    }, [initialValue, normalizedInitialSelection, syncOutput]);

    const allowDeferredFreeformCommit = allowCustomOption && !loadingOptions;

    const toggleOption = useCallback((option: SelectOption | undefined, inputString?: string) => {
        const resolvedOption = option ?? (allowCustomOption && inputString?.trim()
            ? resolveOptionForToken(inputString, options)
            : undefined);
        if (!resolvedOption?.value) {
            showDialog("Invalid value", <>The value <kbd className='bg-secondary rounded px-0.5'>{inputString}</kbd> is not a valid option.</>);
            return;
        }

        const isSelected = selectedValueSet.has(resolvedOption.value);
        let nextSelection: SelectOption[];

        if (isSelected) nextSelection = value.filter(v => v.value !== resolvedOption.value);
        else nextSelection = dedupeByValue([...value, resolvedOption]);

        setValue(nextSelection);
        syncOutput(nextSelection);

        clearSearch();
        inputRef.current?.focus();
    }, [allowCustomOption, clearSearch, inputRef, options, value, selectedValueSet, setValue, syncOutput, showDialog]);

    const handlePopupKeyDown = usePopupListInputKeyDown({
        isOpen,
        itemCount: filteredOptions.length,
        activeIndex: highlightedIndex,
        inputValue,
        canOpenOnEnter: inputValue.trim().length > 0 || value.length === 0,
        allowBackspaceRemove: value.length > 0,
        allowFreeformCommit: allowDeferredFreeformCommit,
        onOpen: () => setIsOpen(true),
        onClose: closePopup,
        onBlurInput: () => inputRef.current?.blur(),
        onMove: moveHighlightedIndex,
        onCommitHighlighted: () => toggleOption(filteredOptions[highlightedIndex], inputValue),
        onCommitFreeform: () => toggleOption(undefined, inputValue),
        onRemoveLast: () => {
            if (inputValue || value.length === 0) {
                return;
            }

            const nextSelection = value.slice(0, -1);
            setValue(nextSelection);
            syncOutput(nextSelection);
        },
    });

    const selectAll = useCallback(() => {
        setValue(options);
        syncOutput(options);
    }, [options, setValue, syncOutput]);

    const clearAll = useCallback(() => {
        setValue([]);
        syncOutput([]);
        clearSearch();
    }, [clearSearch, setValue, syncOutput]);

    const toggleAllSelections = useCallback(() => {
        if (allOptionsSelected) {
            clearAll();
            inputRef.current?.focus();
            return;
        }

        selectAll();
        inputRef.current?.focus();
    }, [allOptionsSelected, clearAll, inputRef, selectAll]);

    const handleKeyDown = useCallback<KeyboardEventHandler<HTMLInputElement>>((event) => {
        if (options.length > 0 && isToggleAllShortcut(event, inputValue)) {
            event.preventDefault();
            toggleAllSelections();
            return;
        }

        handlePopupKeyDown(event);
    }, [handlePopupKeyDown, inputValue, options.length, toggleAllSelections]);

    const handleInputPaste = useCallback((e: React.ClipboardEvent<HTMLInputElement>) => {
        const pastedText = e.clipboardData.getData('text');
        if (!pastedText) return;

        const applyResolution = (resolution: SelectResolution) => {
            if (resolution.unmatchedTokens.length > 0) {
                showDialog("Invalid value", <>Could not match: <kbd className='bg-secondary rounded px-0.5'>{resolution.unmatchedTokens.join(", ")}</kbd></>);
            }
            if (serializeSelection(resolution.selection, true) !== serializeSelection(value, true)) {
                setValue(resolution.selection);
                syncOutput(resolution.selection);
                clearSearch();
            }
        };
        if (resolvePaste) {
            e.preventDefault();
            const version = ++pasteVersion.current;
            void resolvePaste(pastedText, value).then(resolution => {
                if (pasteVersion.current === version) applyResolution(resolution);
            }, error => {
                if (pasteVersion.current === version) showDialog("Could not load options", String(error));
            });
            return;
        }
        const resolution = resolveSelectionInput(pastedText, options, true, value, allowCustomOption);
        if (serializeSelection(resolution.selection, true) !== serializeSelection(value, true)) e.preventDefault();
        applyResolution(resolution);
    }, [allowCustomOption, clearSearch, options, resolvePaste, setValue, showDialog, syncOutput, value]);

    const handleInputCopy = useCallback((e: React.ClipboardEvent<HTMLInputElement>) => {
        // If there's text selected in the input, let the default copy behavior happen
        if (inputRef.current && inputRef.current.selectionStart !== inputRef.current.selectionEnd) {
            return;
        }
        
        if (value.length > 0) {
            e.preventDefault();
            // Copy the labels if available, otherwise values
            const textToCopy = value.map(v => v.label || v.value).join(', ');
            e.clipboardData.setData('text/plain', textToCopy);
        }
    }, [inputRef, value]);

    const handleRemoveOption = useCallback((option: SelectOption) => {
        toggleOption(option);
    }, [toggleOption]);

    const helperHint = allOptionsSelected
        ? `${MULTI_SELECT_SHORTCUT_LABEL} clears all selections when search is empty.`
        : `${MULTI_SELECT_SHORTCUT_LABEL} selects every option when search is empty.`;

    // Virtuoso Render Prop
    const renderItem = useCallback((index: number, option: SelectOption) => {
        const isSelected = selectedValueSet.has(option.value);
        const isHighlighted = index === highlightedIndex;

        return (
            <DropdownItem
                option={option}
                index={index}
                isHighlighted={isHighlighted}
                isSelected={isSelected}
                optionId={getSearchListOptionId(listboxId, option.value)}
                onToggle={toggleOption}
                onHover={handleItemHover}
            />
        );
    }, [selectedValueSet, highlightedIndex, listboxId, toggleOption, handleItemHover]);

    return (
        <div
            className={cn("relative flex flex-col gap-2", isOpen && "z-40")}
            ref={containerRef}
            onBlur={handleBlur}
            {...{ [COMMAND_POPUP_OPEN_ATTR]: isOpen ? "true" : "false" }}
        >
            <div
                className="flex min-h-8 flex-wrap items-center gap-1 rounded-md border border-border/70 bg-background p-1 transition-all focus-within:border-primary/40 focus-within:ring-1 focus-within:ring-primary/20 cursor-text"
                onClick={handleContainerClick}
            >
                {value.map((v) => (
                    <SelectedChip
                        key={v.value}
                        option={v}
                        onRemove={handleRemoveOption}
                    />
                ))}

                <input
                    ref={inputRef}
                    type="text"
                    value={inputValue}
                    onChange={event => { pasteVersion.current++; handleInputChange(event); }}
                    onKeyDown={handleKeyDown}
                    onFocus={handleInputFocus}
                    onPaste={handleInputPaste}
                    onCopy={handleInputCopy}
                    role="combobox"
                    aria-autocomplete="list"
                    aria-expanded={isOpen}
                    aria-haspopup="listbox"
                    aria-controls={listboxId}
                    aria-activedescendant={activeDescendantId}
                    aria-describedby={helperHintId}
                    placeholder={searchPlaceholder}
                    className="min-w-24 flex-1 bg-transparent px-1 py-0.5 text-[13px] text-foreground outline-none placeholder:text-muted-foreground"
                />
                <span id={helperHintId} className="sr-only">{helperHint}</span>
                {options.length > 0 && (
                    <div className="ml-auto flex items-center gap-1 border-l border-border/60 pl-1">
                        {value.length < options.length && (
                            <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                tabIndex={-1}
                                aria-label={`Select all options. Shortcut: ${MULTI_SELECT_SHORTCUT_LABEL} when search is empty.`}
                                title={`Select all (${MULTI_SELECT_SHORTCUT_LABEL})`}
                                onClick={selectAll}
                                className="h-5 px-1.5 text-[10px]"
                            >
                                All
                            </Button>
                        )}
                        {value.length > 0 && (
                            <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                tabIndex={-1}
                                aria-label="Clear all selected options."
                                title="Clear all selections"
                                onClick={clearAll}
                                className="h-5 px-1.5 text-[10px]"
                            >
                                Clear
                            </Button>
                        )}
                    </div>
                )}
            </div>

            <DropdownPanel
                isOpen={isOpen}
                filteredOptions={filteredOptions}
                loadingOptions={loadingOptions}
                emptyMessage={emptyMessage}
                listboxId={listboxId}
                anchorRef={containerRef}
                virtuosoRef={virtuosoRef}
                panelRef={panelRef}
                onPopupPointerDown={markPopupPointerDown}
                onPopupPointerUp={clearPopupPointerDown}
                renderItem={renderItem}
            />
        </div>
    );
}

// ----------------------------------------------------------------------
// Main List Component
// ----------------------------------------------------------------------

export default function ListComponent(props: ListComponentProps) {
    if (props.isMulti) {
        return <MultiSelectListComponent {...props} />;
    }

    return <SingleSelectListComponent {...props} />;
}