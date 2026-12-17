import ArgInput from "./ArgInput";
import { bankDepositArgumentPresentation, bankResourceMapBreakdown } from "./bankResourceArguments";
import { Argument, BaseCommand } from "../../utils/Command";
import {
    forwardRef,
    memo,
    useCallback,
    useEffect,
    useImperativeHandle,
    useId,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
    type CSSProperties,
    type FocusEvent,
    type ReactNode,
} from "react";
import { Virtuoso, type VirtuosoHandle } from "react-virtuoso";

import MarkupRenderer from "../ui/MarkupRenderer";
import { cn } from "@/lib/utils";
import type { CommandInputDisplayMode } from "./field/fieldTypes";
import { isCompactMode } from "./field/fieldTypes";
import ArgFieldShell from "./field/ArgFieldShell";
import { focusPrimaryCommandTarget, getCommandEdgeArrowDirection, shouldAdvanceCommandField } from "./commandKeyboard";
import { parseCommandStringDetailed } from "../../utils/CommandParser";
import type { TypeBreakdown } from "@/utils/Command";
import { normalizeArgInitialValue } from "./argInitialValueNormalization";
import {
    applyCommandFieldStateUpdater,
    commandFieldStatesEqual,
    createCommandFieldState,
    type CommandFieldState,
    type CommandFieldStateUpdater,
} from "./field/commandFieldState";
import { serializeBooleanValue } from "./booleanValueUtils";
import { isEditableTarget } from "./commandLaunchUtils";
import { getPastedText } from "./pasteUtils";
import { Button } from "@/components/ui/button";
import LazyIcon from "@/components/ui/LazyIcon";

export type CommandArgumentInputRenderer = (arg: Argument, value: string, setValue: (value: string) => void) => ReactNode | undefined;

interface CommandProps {
    command: BaseCommand;
    overrideName?: string;
    showTitle?: boolean;
    compactExecution?: boolean;
    visibleOptionalArguments?: readonly string[];
    autoFocusFirstField?: boolean;
    filterArguments: (arg: Argument) => boolean;
    renderArgumentInput?: CommandArgumentInputRenderer;
    initialValues: { [key: string]: string };
    displayMode?: CommandInputDisplayMode;
    forceMountAll?: boolean;
    virtualizationMode?: "auto" | "off";
    setOutput: (key: string, value: string) => void;
    jumpSearchMatches?: readonly string[];
    jumpSearchActiveArg?: string | null;
}

export type CommandArgSearchMatch = {
    matches: string[];
    bestMatch: string | null;
    exactMatch: string | null;
};

export type CommandComponentHandle = {
    focusArg: (argName: string) => boolean;
    searchArgs: (query: string) => CommandArgSearchMatch;
};

type CommandArgEntry = {
    arg: Argument;
    label: string;
    breakdown: TypeBreakdown;
    typeDesc: string;
    examples: readonly string[];
    description: string;
    groupId: number | null;
    groupTitle: string;
    groupDescription: string;
};

type CommandArgGroup = {
    key: string;
    groupId: number | null;
    groupTitle: string;
    groupDescription: string;
    entries: CommandArgEntry[];
};

type CommandRowItem =
    | {
        key: string;
        kind: "group-header";
        groupId: number;
        groupTitle: string;
        groupDescription: string;
    }
    | {
        key: string;
        kind: "arg";
        entry: CommandArgEntry;
    };

type CommandFieldStateMap = Record<string, CommandFieldState>;

const COMMAND_VIRTUALIZE_THRESHOLD = 28;
const COMMAND_INITIAL_PREWARM_ROWS = 10;
const COMMAND_PREWARM_AHEAD_ROWS = 8;
const COMMAND_PREWARM_BEHIND_ROWS = 2;
const COMMAND_VIRTUAL_VIEWPORT = { top: 900, bottom: 1800 };
const COMMAND_VIRTUAL_OVERSCAN = 420;
const argBreakdownCache = new WeakMap<Argument, TypeBreakdown>();
const ARG_CARD_VISIBILITY_STYLE: CSSProperties = {
    contain: "layout style paint",
    contentVisibility: "auto",
    containIntrinsicSize: "168px",
};

function getCachedArgBreakdown(arg: Argument): TypeBreakdown {
    const cached = argBreakdownCache.get(arg);
    if (cached) {
        return cached;
    }

    const breakdown = arg.getTypeBreakdown();
    argBreakdownCache.set(arg, breakdown);
    return breakdown;
}

function buildCommandArgEntry(command: BaseCommand, arg: Argument): CommandArgEntry {
    const bankDeposit = command.getPathString() === "bank deposit";
    const presentation = bankDeposit ? bankDepositArgumentPresentation(arg.name) : undefined;
    const groupId = presentation?.delivery ? 4 : arg.arg.group ?? null;

    return {
        arg,
        label: presentation?.label ?? formatArgumentLabel(arg.name),
        breakdown: bankDeposit ? bankResourceMapBreakdown(getCachedArgBreakdown(arg)) : getCachedArgBreakdown(arg),
        typeDesc: arg.getTypeDesc(),
        examples: arg.getExamples(),
        description: arg.arg.desc ?? "",
        groupId,
        groupTitle: presentation?.delivery ? "Delivery" : groupId == null ? "" : command.command.groups?.[groupId] ?? "",
        groupDescription: presentation?.delivery || groupId == null ? "" : command.command.group_descs?.[groupId] ?? "",
    };
}

function normalizeParsedCommandArgOutput(entry: CommandArgEntry | undefined, value: string): string {
    if (!entry || !value) {
        return value;
    }

    const element = entry.breakdown.element;
    if (element === "Boolean") {
        return serializeBooleanValue(value, { mode: "tri-state" });
    }
    if (element === "boolean") {
        return serializeBooleanValue(value, { mode: "boolean", optional: entry.arg.arg.optional });
    }
    return value;
}

function normalizeCommandInitialValues(
    entries: readonly CommandArgEntry[],
    initialValues: Record<string, string>,
): Record<string, string> {
    const entryByName = new Map(entries.map((entry) => [entry.arg.name, entry]));

    return Object.entries(initialValues).reduce<Record<string, string>>((accumulator, [key, value]) => {
        const entry = entryByName.get(key);
        const normalizedValue = entry
            ? normalizeArgInitialValue(entry.breakdown, value, { isOptional: entry.arg.arg.optional })
            : value;

        if (normalizedValue) {
            accumulator[key] = normalizedValue;
        }

        return accumulator;
    }, {});
}

function normalizeArgSearchText(text: string): string {
    return text.toLowerCase().replace(/[\s_-]+/g, " ").trim();
}

function formatCommandPasteError(command: BaseCommand, parsed: ReturnType<typeof parseCommandStringDetailed>): string {
    const commandPath = `/${command.getPathString()}`;
    if (parsed.errorCode === "unknown-args" && parsed.unknownArgs && parsed.unknownArgs.length > 0) {
        return parsed.unknownArgs.length === 1
            ? `Paste not applied. ${commandPath} does not have an argument named "${parsed.unknownArgs[0]}".`
            : `Paste not applied. ${commandPath} does not have arguments named ${parsed.unknownArgs.map((arg) => `"${arg}"`).join(", ")}.`;
    }

    if (parsed.errorCode === "no-arguments") {
        return `Paste not applied. ${commandPath} was recognized, but no argument values could be read. Use ${commandPath} name:value or paste directly into a field.`;
    }

    return `Paste not applied. ${parsed.error ?? "The pasted command could not be read."}`;
}

function getArgJumpTerms(entry: CommandArgEntry): string[] {
    return [
        entry.arg.name,
        entry.arg.arg.flag ?? "",
    ].map(normalizeArgSearchText).filter(Boolean);
}

function scoreArgSearchEntry(entry: CommandArgEntry, query: string): { score: number; exact: boolean } {
    const terms = getArgJumpTerms(entry);
    let score = -1;
    let exact = false;

    terms.forEach((term) => {
        if (!term) {
            return;
        }

        const words = term.split(/\s+/).filter(Boolean);
        if (term === query) {
            exact = true;
            score = Math.max(score, 1000);
            return;
        }
        if (words.includes(query)) {
            score = Math.max(score, 900);
            return;
        }
        if (term.startsWith(query)) {
            score = Math.max(score, 800);
            return;
        }
        if (words.some((word) => word.startsWith(query))) {
            score = Math.max(score, 700);
            return;
        }
        if (term.includes(query)) {
            score = Math.max(score, 600);
        }
    });

    return { score, exact };
}

function searchCommandArgs(entries: readonly CommandArgEntry[], rawQuery: string): CommandArgSearchMatch {
    const query = normalizeArgSearchText(rawQuery);
    if (!query) {
        return { matches: [], bestMatch: null, exactMatch: null };
    }

    const ranked = entries
        .map((entry) => ({
            argName: entry.arg.name,
            ...scoreArgSearchEntry(entry, query),
        }))
        .filter((entry) => entry.score >= 0)
        .sort((left, right) => right.score - left.score || left.argName.localeCompare(right.argName));

    return {
        matches: ranked.map((entry) => entry.argName),
        bestMatch: ranked[0]?.argName ?? null,
        exactMatch: ranked.find((entry) => entry.exact)?.argName ?? null,
    };
}

function buildGroupedArgs(argsArr: CommandArgEntry[]): CommandArgGroup[] {
    const groupedArgs: CommandArgGroup[] = [];
    let lastGroupId = -1;
    let lastGroup: CommandArgGroup | null = null;

    for (let i = 0; i < argsArr.length; i += 1) {
        const entry = argsArr[i];
        if (entry.groupId == null) {
            groupedArgs.push({
                key: entry.arg.name,
                groupId: null,
                groupTitle: "",
                groupDescription: "",
                entries: [entry],
            });
            continue;
        }

        if (entry.groupId !== lastGroupId || !lastGroup) {
            lastGroup = {
                key: `group-${entry.groupId}-${entry.arg.name}`,
                groupId: entry.groupId,
                groupTitle: entry.groupTitle,
                groupDescription: entry.groupDescription,
                entries: [entry],
            };
            lastGroupId = entry.groupId;
            groupedArgs.push(lastGroup);
            continue;
        }

        lastGroup.entries.push(entry);
    }

    return groupedArgs;
}

function buildVirtualRows(groups: readonly CommandArgGroup[]): CommandRowItem[] {
    const items: CommandRowItem[] = [];

    groups.forEach((group) => {
        if (group.groupId != null) {
            items.push({
                key: `${group.key}-header`,
                kind: "group-header",
                groupId: group.groupId,
                groupTitle: group.groupTitle,
                groupDescription: group.groupDescription,
            });
        }

        group.entries.forEach((entry) => {
            items.push({
                key: `arg-${entry.arg.name}`,
                kind: "arg",
                entry,
            });
        });
    });

    return items;
}

function synchronizeFieldStates(
    currentStates: CommandFieldStateMap,
    entries: readonly CommandArgEntry[],
    initialValues: Record<string, string>,
    reseedFromInitialValues: boolean,
): CommandFieldStateMap {
    return entries.reduce<CommandFieldStateMap>((accumulator, entry) => {
        accumulator[entry.arg.name] = reseedFromInitialValues
            ? createCommandFieldState(initialValues[entry.arg.name] ?? "")
            : currentStates[entry.arg.name] ?? createCommandFieldState(initialValues[entry.arg.name] ?? "");
        return accumulator;
    }, {});
}

function serializeInitialValues(initialValues: Record<string, string>): string {
    return Object.entries(initialValues)
        .sort(([leftKey], [rightKey]) => leftKey.localeCompare(rightKey))
        .map(([key, value]) => `${key}:${value}`)
        .join("|");
}

function findArgContainer(root: ParentNode | null, argName: string): HTMLElement | null {
    if (!root) {
        return null;
    }

    const matches = Array.from(root.querySelectorAll<HTMLElement>("[data-arg-name]"));
    const card = matches.find((element) => element.dataset.argName === argName);
    return card?.querySelector<HTMLElement>("[data-command-argument-input]") ?? card ?? null;
}

function collectPrewarmNames(items: readonly CommandRowItem[], startIndex: number, endIndex: number): Set<string> {
    const nextNames = new Set<string>();
    const safeStart = Math.max(0, startIndex - COMMAND_PREWARM_BEHIND_ROWS);
    const safeEnd = Math.min(items.length - 1, endIndex + COMMAND_PREWARM_AHEAD_ROWS);

    for (let index = safeStart; index <= safeEnd; index += 1) {
        const item = items[index];
        if (item?.kind === "arg") {
            nextNames.add(item.entry.arg.name);
        }
    }

    return nextNames;
}

const CommandGroupHeader = memo(function CommandGroupHeader({
    groupTitle,
    groupDescription,
    compact,
}: {
    groupTitle: string;
    groupDescription: string;
    compact: boolean;
}) {
    return (
        <div className={cn("px-0.5 pt-2", compact && "pt-1.5")}>
            <div className="border-b border-border/50 pb-1">
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                    {groupTitle}
                </p>
                {groupDescription && (
                    <p className="mt-0.5 text-xs text-muted-foreground">
                        {groupDescription}
                    </p>
                )}
            </div>
        </div>
    );
});

function formatArgumentLabel(name: string): string {
    const words = name.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/_/g, " ");
    return words.charAt(0).toUpperCase() + words.slice(1);
}

const CommandArgCard = memo(function CommandArgCard({
    entry,
    displayMode,
    compact,
    compactExecution,
    trackFocusedArg,
    handleFocusCapture,
    fieldState,
    setFieldState,
    setOutput,
    commitOutput,
    renderArgumentInput,
    forceMountAll,
    prewarm,
    autoFocusOnMount,
    onAutoFocusComplete,
    jumpMatched,
    jumpActive,
}: {
    entry: CommandArgEntry;
    displayMode: CommandInputDisplayMode;
    compact: boolean;
    compactExecution: boolean;
    trackFocusedArg: boolean;
    handleFocusCapture: (event: FocusEvent<HTMLDivElement>) => void;
    fieldState: CommandFieldState;
    setFieldState: (updater: CommandFieldStateUpdater) => void;
    setOutput: (key: string, value: string) => void;
    commitOutput: (key: string, value: string) => void;
    renderArgumentInput?: CommandArgumentInputRenderer;
    forceMountAll?: boolean;
    prewarm?: boolean;
    autoFocusOnMount?: boolean;
    onAutoFocusComplete?: () => void;
    jumpMatched?: boolean;
    jumpActive?: boolean;
}) {
    const { arg } = entry;
    const containerRef = useRef<HTMLDivElement | null>(null);
    const inputRef = useRef<HTMLDivElement | null>(null);
    const labelId = useId();
    const helpId = useId();
    const [helpOpen, setHelpOpen] = useState(false);
    const toggleHelp = useCallback(() => setHelpOpen(open => !open), []);
    // Layout only: simple numeric and boolean bindings fit in one aligned row.
    // Selectors, collections, and free text keep the full field width.
    const scalar = compactExecution && entry.breakdown.child == null && /^(?:int|integer|long|double|number|boolean)$/i.test(entry.breakdown.element);
    const hasHelp = Boolean(entry.description || entry.typeDesc || entry.examples.length);

    useLayoutEffect(() => {
        if (!autoFocusOnMount) {
            return;
        }

        if (!focusPrimaryCommandTarget(inputRef.current ?? containerRef.current)) {
            return;
        }

        onAutoFocusComplete?.();
    }, [autoFocusOnMount, onAutoFocusComplete]);

    return (
        <div
            ref={containerRef}
            className={cn(
                "w-full transition-colors",
                compactExecution ? cn("py-0.5 [@media(pointer:coarse)]:[&_input[type=text]]:min-h-9 [@media(pointer:coarse)]:[&_input[type=number]]:min-h-9 [@media(pointer:coarse)]:[&_[role=radio]]:min-h-9 [@media(pointer:coarse)]:[&_[role=radio]]:min-w-11", scalar ? "grid grid-cols-[minmax(0,1fr)_minmax(9rem,1.1fr)] items-start gap-x-3 gap-y-1 sm:max-w-lg" : "space-y-1") : cn("rounded-md border border-border/60 bg-background/55 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]", compact ? "p-px" : "p-0.5"),
                jumpMatched && "border-primary/40 bg-primary/5",
                jumpActive && "ring-2 ring-primary/60 ring-offset-1 ring-offset-background",
            )}
            data-arg-name={arg.name}
            role={compactExecution ? "group" : undefined}
            aria-labelledby={compactExecution ? labelId : undefined}
            onFocusCapture={trackFocusedArg ? handleFocusCapture : undefined}
            style={ARG_CARD_VISIBILITY_STYLE}
        >
            {compactExecution ? (
                <div className="flex min-w-0 items-center gap-1 self-start">
                    <span id={labelId} className="min-w-0 text-sm font-medium leading-snug" title={arg.name}>{entry.label}</span>
                    {hasHelp && <Button type="button" variant="ghost" size="iconSm" className="shrink-0 text-muted-foreground [@media(pointer:coarse)]:size-9"
                        aria-label={`Help for ${entry.label}`} title={`Help for ${entry.label}`}
                        aria-controls={helpId} aria-expanded={helpOpen} onClick={toggleHelp}>
                        <LazyIcon name="CircleHelp" className="size-3.5" />
                    </Button>}
                </div>
            ) : displayMode !== "focus-pane" && (
                <ArgDescComponent
                    entry={entry}
                    includeType={!compact}
                    includeDesc={!compact}
                    includeExamples={false}
                    compact={compact}
                />
            )}
            <ArgFieldShell displayMode={displayMode} className={compactExecution ? "border-0 border-l-0 bg-transparent p-0 shadow-none focus-within:ring-0" : displayMode !== "focus-pane" ? "rounded-t-none" : ""} isOptional={arg.arg.optional}>
                {displayMode === "focus-pane" && (
                    <span className="w-24 shrink-0 truncate text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">{arg.name}</span>
                )}
                <div ref={inputRef} data-command-argument-input="true" className="min-w-0 flex-1">
                    {renderArgumentInput?.(arg, fieldState.displayValue, value => setOutput(arg.name, value)) ?? <ArgInput
                        argName={arg.name}
                        breakdown={entry.breakdown}
                        min={arg.arg.min}
                        max={arg.arg.max}
                        initialValue={fieldState.displayValue}
                        fieldState={fieldState}
                        setFieldState={setFieldState}
                        displayMode={displayMode}
                        forceMountAll={forceMountAll}
                        prewarm={prewarm}
                        isOptional={arg.arg.optional}
                        setOutputValue={setOutput}
                        setCommittedValue={commitOutput}
                    />}
                </div>
            </ArgFieldShell>
            {compactExecution && helpOpen && <div id={helpId} className="col-span-full border-l-2 border-border pl-2 py-1 text-xs text-muted-foreground space-y-1">
                {entry.description && <MarkupRenderer content={entry.description} />}
                {entry.typeDesc && entry.typeDesc !== entry.description && <MarkupRenderer content={entry.typeDesc} />}
                {entry.examples.length > 0 && <p>{entry.examples.join(" · ")}</p>}
                <p><code>{arg.name}</code>{arg.arg.optional ? " · Optional" : ""}</p>
            </div>}
        </div>
    );
});

function FocusInfoBar({ arg }: { arg: Argument | null }) {
    if (!arg) return null;

    return (
        <div className="sticky top-0 z-20 mb-2 rounded-md border border-border/60 bg-background/95 px-2 py-1.5 text-[11px] shadow-sm backdrop-blur" data-testid="focus-info-bar">
            <div className="flex items-center gap-2 leading-none">
                <p className="min-w-0 truncate font-medium text-foreground">{arg.name}</p>
                <span className="truncate text-muted-foreground">{arg.arg.type}</span>
                <span className="text-muted-foreground">•</span>
                {arg.arg.optional ? (
                    <span className="font-medium text-sky-700 dark:text-sky-300">optional</span>
                ) : (
                    <span className="font-medium text-rose-700 dark:text-rose-300">required</span>
                )}
            </div>
            {arg.arg.desc && <div className="mt-1 text-muted-foreground"><MarkupRenderer content={arg.arg.desc} disableLinkTabStops /></div>}
        </div>
    );
}

const CommandComponent = memo(forwardRef<CommandComponentHandle, CommandProps>(function CommandComponent({
    command,
    overrideName,
    showTitle = true,
    compactExecution = false,
    autoFocusFirstField = false,
    filterArguments,
    renderArgumentInput,
    visibleOptionalArguments,
    initialValues,
    setOutput,
    displayMode = "card",
    forceMountAll = false,
    virtualizationMode = "auto",
    jumpSearchMatches = [],
    jumpSearchActiveArg = null,
}: CommandProps, ref) {
    const rootRef = useRef<HTMLDivElement | null>(null);
    const virtuosoRef = useRef<VirtuosoHandle | null>(null);
    const [commandPasteError, setCommandPasteError] = useState<string>("");
    const [focusedArgName, setFocusedArgName] = useState<string | null>(null);
    const [fieldStates, setFieldStates] = useState<CommandFieldStateMap>({});
    const [showAllOptions, setShowAllOptions] = useState(false);
    const [usedOptionalNames, setUsedOptionalNames] = useState<Set<string>>(() => new Set());
    const firstFocusCommandRef = useRef<BaseCommand | null>(null);
    const [prewarmedArgNames, setPrewarmedArgNames] = useState<Set<string>>(() => new Set());
    const [pendingFocusArgName, setPendingFocusArgName] = useState<string | null>(null);
    const previousInitialValuesSignatureRef = useRef<string | null>(null);
    const pointerFocusActiveRef = useRef(false);
    const pendingFocusedArgNameRef = useRef<string | null>(null);
    const pendingFocusedArgTimeoutRef = useRef<number | null>(null);

    // Disclosure never controls normalization, paste handling or draft synchronization.
    const allEntries = useMemo(() => command.getArguments().map((arg) => buildCommandArgEntry(command, arg)), [command]);
    const availableEntries = useMemo(() => allEntries.filter((entry) => filterArguments(entry.arg)), [allEntries, filterArguments]);
    const normalizedInitialValues = useMemo(() => normalizeCommandInitialValues(allEntries, initialValues), [allEntries, initialValues]);
    const hasDraftValue = useCallback((name: string) => {
        const state = fieldStates[name];
        return state ? Boolean(state.displayValue || state.committedValue) : Boolean(normalizedInitialValues[name]);
    }, [fieldStates, normalizedInitialValues]);
    const argEntries = useMemo(() => !compactExecution || showAllOptions || forceMountAll
        ? availableEntries
        : availableEntries.filter(({ arg }) => !arg.arg.optional || visibleOptionalArguments?.includes(arg.name) || hasDraftValue(arg.name) || usedOptionalNames.has(arg.name)),
    [availableEntries, compactExecution, forceMountAll, hasDraftValue, showAllOptions, usedOptionalNames, visibleOptionalArguments]);
    const hiddenEntries = useMemo(() => {
        const visibleNames = new Set(argEntries.map(entry => entry.arg.name));
        return availableEntries.filter(entry => !visibleNames.has(entry.arg.name));
    }, [availableEntries, argEntries]);
    const canHideUnset = compactExecution && argEntries.some(entry => entry.arg.arg.optional && !visibleOptionalArguments?.includes(entry.arg.name) && !hasDraftValue(entry.arg.name));
    const groupedArgs = useMemo(() => buildGroupedArgs(argEntries), [argEntries]);
    const virtualRows = useMemo(() => buildVirtualRows(groupedArgs), [groupedArgs]);
    const initialValuesSignature = useMemo(() => serializeInitialValues(normalizedInitialValues), [normalizedInitialValues]);
    const effectiveDisplayMode = compactExecution ? "card" : displayMode;
    const compact = compactExecution || isCompactMode(displayMode);
    const trackFocusedArg = effectiveDisplayMode === "focus-pane";
    const shouldVirtualize = virtualizationMode !== "off" && !forceMountAll && argEntries.length >= COMMAND_VIRTUALIZE_THRESHOLD;

    const argOrder = useMemo(() => argEntries.map((entry) => entry.arg.name), [argEntries]);
    const argEntryByName = useMemo(() => new Map(allEntries.map((entry) => [entry.arg.name, entry])), [allEntries]);
    const argRowIndexByName = useMemo(() => {
        const nextMap = new Map<string, number>();
        virtualRows.forEach((item, index) => {
            if (item.kind === "arg") {
                nextMap.set(item.entry.arg.name, index);
            }
        });
        return nextMap;
    }, [virtualRows]);

    useEffect(() => {
        const shouldReseedFromInitialValues = previousInitialValuesSignatureRef.current !== initialValuesSignature;
        previousInitialValuesSignatureRef.current = initialValuesSignature;

        setFieldStates((currentStates) => synchronizeFieldStates(
            currentStates,
            allEntries,
            normalizedInitialValues,
            shouldReseedFromInitialValues,
        ));
    }, [allEntries, initialValuesSignature, normalizedInitialValues]);

    useEffect(() => {
        const keys = new Set([...Object.keys(initialValues), ...Object.keys(normalizedInitialValues)]);
        keys.forEach((key) => {
            const normalizedValue = normalizedInitialValues[key] ?? "";
            if ((initialValues[key] ?? "") !== normalizedValue) {
                setOutput(key, normalizedValue);
            }
        });
    }, [initialValues, normalizedInitialValues, setOutput]);

    useEffect(() => {
        setPrewarmedArgNames(new Set(argOrder.slice(0, COMMAND_INITIAL_PREWARM_ROWS)));
    }, [argOrder]);

    const clearPendingFocusedArgTimeout = useCallback(() => {
        if (pendingFocusedArgTimeoutRef.current == null) {
            return;
        }

        window.clearTimeout(pendingFocusedArgTimeoutRef.current);
        pendingFocusedArgTimeoutRef.current = null;
    }, []);

    const flushPendingFocusedArg = useCallback(() => {
        clearPendingFocusedArgTimeout();
        pointerFocusActiveRef.current = false;

        const pendingArgName = pendingFocusedArgNameRef.current;
        pendingFocusedArgNameRef.current = null;
        if (!pendingArgName) {
            return;
        }

        setFocusedArgName((currentArgName) => currentArgName === pendingArgName ? currentArgName : pendingArgName);
    }, [clearPendingFocusedArgTimeout]);

    const schedulePendingFocusedArgFlush = useCallback(() => {
        pointerFocusActiveRef.current = false;
        clearPendingFocusedArgTimeout();

        if (!pendingFocusedArgNameRef.current) {
            return;
        }

        // Pointerup fires before click. Flush on the next task so layout changes
        // cannot move the target out from under the click that is about to land.
        pendingFocusedArgTimeoutRef.current = window.setTimeout(() => {
            pendingFocusedArgTimeoutRef.current = null;
            flushPendingFocusedArg();
        }, 0);
    }, [clearPendingFocusedArgTimeout, flushPendingFocusedArg]);

    const cancelPendingFocusedArg = useCallback(() => {
        pointerFocusActiveRef.current = false;
        pendingFocusedArgNameRef.current = null;
        clearPendingFocusedArgTimeout();
    }, [clearPendingFocusedArgTimeout]);

    useEffect(() => {
        if (trackFocusedArg) {
            return;
        }

        cancelPendingFocusedArg();
        if (focusedArgName != null) {
            setFocusedArgName(null);
        }
    }, [cancelPendingFocusedArg, focusedArgName, trackFocusedArg]);

    useEffect(() => {
        if (!trackFocusedArg) {
            return;
        }

        const handleWindowPointerUp = () => {
            if (!pointerFocusActiveRef.current) {
                return;
            }

            schedulePendingFocusedArgFlush();
        };
        const handleWindowPointerCancel = () => {
            if (!pointerFocusActiveRef.current) {
                return;
            }

            cancelPendingFocusedArg();
        };

        window.addEventListener("pointerup", handleWindowPointerUp);
        window.addEventListener("pointercancel", handleWindowPointerCancel);

        return () => {
            window.removeEventListener("pointerup", handleWindowPointerUp);
            window.removeEventListener("pointercancel", handleWindowPointerCancel);
        };
    }, [cancelPendingFocusedArg, schedulePendingFocusedArgFlush, trackFocusedArg]);

    useEffect(() => {
        return () => {
            cancelPendingFocusedArg();
        };
    }, [cancelPendingFocusedArg]);

    useLayoutEffect(() => {
        if (!autoFocusFirstField || argOrder.length === 0 || (compactExecution && firstFocusCommandRef.current === command)) {
            return;
        }

        const frame = window.requestAnimationFrame(() => {
            firstFocusCommandRef.current = command;
            const firstArgName = argOrder[0];
            const focused = focusPrimaryCommandTarget(findArgContainer(rootRef.current, firstArgName));
            if (focused && trackFocusedArg) {
                setFocusedArgName(firstArgName);
            }
        });

        return () => {
            window.cancelAnimationFrame(frame);
        };
    }, [argOrder, autoFocusFirstField, command, compactExecution, trackFocusedArg]);

    const focusedArg = useMemo(() => {
        if (!trackFocusedArg || !focusedArgName) return null;
        return argEntries.find((entry) => entry.arg.name === focusedArgName)?.arg ?? null;
    }, [argEntries, focusedArgName, trackFocusedArg]);

    const updateFieldState = useCallback((argName: string, updater: CommandFieldStateUpdater) => {
        setFieldStates((currentStates) => {
            const previousState = currentStates[argName] ?? createCommandFieldState(normalizedInitialValues[argName] ?? "");
            const nextState = applyCommandFieldStateUpdater(previousState, updater);
            if (commandFieldStatesEqual(previousState, nextState)) {
                return currentStates;
            }

            return {
                ...currentStates,
                [argName]: nextState,
            };
        });
    }, [normalizedInitialValues]);

    const fieldStateUpdaters = useMemo<Record<string, (updater: CommandFieldStateUpdater) => void>>(() => {
        return argEntries.reduce<Record<string, (updater: CommandFieldStateUpdater) => void>>((accumulator, entry) => {
            accumulator[entry.arg.name] = (updater) => updateFieldState(entry.arg.name, updater);
            return accumulator;
        }, {});
    }, [argEntries, updateFieldState]);

    const markOptionalUsed = useCallback((argName: string) => {
        if (!compactExecution || !argEntryByName.get(argName)?.arg.arg.optional) return;
        setUsedOptionalNames((names) => names.has(argName) ? names : new Set([...names, argName]));
    }, [argEntryByName, compactExecution]);

    const handleFieldOutput = useCallback((argName: string, value: string) => {
        if (value) markOptionalUsed(argName);
        setCommandPasteError("");
        updateFieldState(argName, (previousState) => {
            if (previousState.displayValue === value && previousState.committedValue === value) {
                return previousState;
            }

            return {
                ...previousState,
                displayValue: value,
                committedValue: value,
            };
        });
        setOutput(argName, value);
    }, [markOptionalUsed, setOutput, updateFieldState]);

    const handleFieldCommit = useCallback((argName: string, value: string) => {
        if (value) markOptionalUsed(argName);
        setCommandPasteError("");
        updateFieldState(argName, (previousState) => (
            previousState.committedValue === value
                ? previousState
                : { ...previousState, committedValue: value }
        ));
        setOutput(argName, value);
    }, [markOptionalUsed, setOutput, updateFieldState]);

    const handleFocusCapture = useCallback((event: FocusEvent<HTMLDivElement>) => {
        if (!trackFocusedArg) {
            return;
        }
        const argName = event.currentTarget.dataset.argName;
        if (argName) {
            if (pointerFocusActiveRef.current) {
                pendingFocusedArgNameRef.current = argName;
                return;
            }

            setFocusedArgName((currentArgName) => currentArgName === argName ? currentArgName : argName);
        }
    }, [trackFocusedArg]);

    const handlePointerDownCapture = useCallback(() => {
        if (!trackFocusedArg) {
            return;
        }

        clearPendingFocusedArgTimeout();
        pointerFocusActiveRef.current = true;
        pendingFocusedArgNameRef.current = null;
    }, [clearPendingFocusedArgTimeout, trackFocusedArg]);

    const handlePasteCapture = useCallback((event: React.ClipboardEvent<HTMLDivElement>) => {
        if (event.defaultPrevented || isEditableTarget(event.target)) {
            return;
        }

        const pastedText = getPastedText(event).trim();
        if (!pastedText) {
            return;
        }

        const parsed = parseCommandStringDetailed(command, pastedText);
        if (!parsed.matchedCommandReference) {
            return;
        }

        const parsedValues = parsed.values;
        if (parsedValues) {
            event.preventDefault();
            event.stopPropagation();
            setCommandPasteError("");
            // A complete slash command replaces the editable draft. Argument
            // disclosure is not a filter; intentionally non-editable bindings
            // (filterArguments) are left alone.
            const editableNames = new Set(availableEntries.map(entry => entry.arg.name));
            const fixedArgument = Object.keys(parsedValues).find(key => !editableNames.has(key)
                && normalizeParsedCommandArgOutput(argEntryByName.get(key), parsedValues[key]) !== (fieldStates[key]?.committedValue ?? normalizedInitialValues[key] ?? ""));
            if (fixedArgument) {
                setCommandPasteError(`The pasted command changes ${formatArgumentLabel(fixedArgument)}. Open the full command to edit it.`);
                return;
            }
            const nextValues = availableEntries.map(entry => {
                const key = entry.arg.name;
                const supplied = Object.prototype.hasOwnProperty.call(parsedValues, key);
                const value = supplied ? parsedValues[key] : "";
                return { key, supplied, value, normalized: normalizeParsedCommandArgOutput(entry, value) };
            });
            setFieldStates((currentStates) => {
                const nextStates = { ...currentStates };
                for (const { key, value, normalized } of nextValues) {
                    nextStates[key] = { ...createCommandFieldState(value), committedValue: normalized };
                }
                return nextStates;
            });
            setUsedOptionalNames(new Set(nextValues.filter(({ normalized }) => Boolean(normalized)).map(({ key }) => key)));
            for (const { key, supplied, normalized } of nextValues) {
                if (supplied || fieldStates[key]?.committedValue || normalizedInitialValues[key]) setOutput(key, normalized);
            }
            return;
        }

        if (parsed.error) {
            event.preventDefault();
            event.stopPropagation();
            setCommandPasteError(formatCommandPasteError(command, parsed));
        }
    }, [argEntryByName, availableEntries, command, fieldStates, normalizedInitialValues, setOutput]);

    const handleDismissCommandPasteError = useCallback(() => {
        setCommandPasteError("");
    }, []);

    const tryFocusArg = useCallback((argName: string) => {
        const root = rootRef.current;
        return focusPrimaryCommandTarget(findArgContainer(root, argName));
    }, []);

    const requestFocusArg = useCallback((argName: string) => {
        if (tryFocusArg(argName)) {
            return true;
        }

        const nextRowIndex = argRowIndexByName.get(argName);
        if (nextRowIndex == null) {
            if (!compactExecution || !availableEntries.some((entry) => entry.arg.name === argName)) return false;
            setUsedOptionalNames(names => new Set([...names, argName]));
            setPendingFocusArgName(argName);
            return true;
        }

        setPendingFocusArgName(argName);
        virtuosoRef.current?.scrollToIndex({ index: nextRowIndex, align: "center", behavior: "auto" });
        return true;
    }, [argRowIndexByName, availableEntries, compactExecution, tryFocusArg]);

    const addSingleOption = useCallback(() => {
        if (hiddenEntries.length === 1) requestFocusArg(hiddenEntries[0].arg.name);
    }, [hiddenEntries, requestFocusArg]);
    const chooseOption = useCallback((event: React.ChangeEvent<HTMLSelectElement>) => {
        const value = event.currentTarget.value;
        if (value === "all") setShowAllOptions(true);
        else if (value === "hide") {
            setShowAllOptions(false);
            setUsedOptionalNames(new Set());
        } else if (value.startsWith("arg:")) requestFocusArg(value.slice(4));
    }, [requestFocusArg]);

    useLayoutEffect(() => {
        if (!pendingFocusArgName || !shouldVirtualize) return;
        const index = argRowIndexByName.get(pendingFocusArgName);
        if (index != null) virtuosoRef.current?.scrollToIndex({ index, align: "center", behavior: "auto" });
    }, [argRowIndexByName, pendingFocusArgName, shouldVirtualize]);

    useImperativeHandle(ref, () => ({
        focusArg: (argName: string) => requestFocusArg(argName),
        searchArgs: (query: string) => searchCommandArgs(availableEntries, query),
    }), [availableEntries, requestFocusArg]);

    const handleKeyDown = useCallback((event: React.KeyboardEvent<HTMLDivElement>) => {
        const target = event.target as HTMLElement;
        const currentArgContainer = target.closest<HTMLElement>("[data-arg-name]");
        const currentArgName = currentArgContainer?.dataset.argName;
        if (!currentArgName) {
            return;
        }

        const currentIndex = argOrder.indexOf(currentArgName);
        if (currentIndex === -1) {
            return;
        }

        const edgeArrowDirection = getCommandEdgeArrowDirection(event.nativeEvent);
        if (edgeArrowDirection) {
            const nextIndex = edgeArrowDirection === "previous" ? currentIndex - 1 : currentIndex + 1;
            const nextArgName = argOrder[nextIndex];
            if (!nextArgName) {
                return;
            }

            event.preventDefault();
            requestFocusArg(nextArgName);
            return;
        }

        if (!shouldAdvanceCommandField(event.nativeEvent) || currentIndex >= argOrder.length - 1) {
            return;
        }

        const nextArgName = argOrder[currentIndex + 1];
        event.preventDefault();
        requestFocusArg(nextArgName);
    }, [argOrder, requestFocusArg]);

    const handleRangeChanged = useCallback((range: { startIndex: number; endIndex: number }) => {
        if (!shouldVirtualize) {
            return;
        }

        setPrewarmedArgNames((currentNames) => {
            const nextNames = new Set(currentNames);
            collectPrewarmNames(virtualRows, range.startIndex, range.endIndex).forEach((name) => nextNames.add(name));
            return nextNames.size === currentNames.size ? currentNames : nextNames;
        });
    }, [shouldVirtualize, virtualRows]);

    const handlePendingFocusComplete = useCallback(() => {
        setPendingFocusArgName(null);
    }, []);

    const renderArgRow = useCallback((entry: CommandArgEntry) => {
        const fieldState = fieldStates[entry.arg.name] ?? createCommandFieldState(normalizedInitialValues[entry.arg.name] ?? "");
        const setFieldState = fieldStateUpdaters[entry.arg.name];
        const prewarm = forceMountAll || prewarmedArgNames.has(entry.arg.name);
        const autoFocusOnMount = pendingFocusArgName === entry.arg.name;

        return (
            <CommandArgCard
                key={entry.arg.name}
                entry={entry}
                displayMode={effectiveDisplayMode}
                compact={compact}
                compactExecution={compactExecution}
                trackFocusedArg={trackFocusedArg}
                handleFocusCapture={handleFocusCapture}
                fieldState={fieldState}
                setFieldState={setFieldState}
                setOutput={handleFieldOutput}
                commitOutput={handleFieldCommit}
                renderArgumentInput={renderArgumentInput}
                forceMountAll={forceMountAll}
                prewarm={prewarm}
                autoFocusOnMount={autoFocusOnMount}
                onAutoFocusComplete={autoFocusOnMount ? handlePendingFocusComplete : undefined}
                jumpMatched={jumpSearchMatches.includes(entry.arg.name)}
                jumpActive={jumpSearchActiveArg === entry.arg.name}
            />
        );
    }, [compact, compactExecution, effectiveDisplayMode, fieldStateUpdaters, fieldStates, forceMountAll, handleFieldCommit, handleFieldOutput, handleFocusCapture, handlePendingFocusComplete, jumpSearchActiveArg, jumpSearchMatches, normalizedInitialValues, pendingFocusArgName, prewarmedArgNames, renderArgumentInput, trackFocusedArg]);

    const computeVirtualItemKey = useCallback((_: number, item: CommandRowItem) => item.key, []);

    const renderVirtualRow = useCallback((index: number, item: CommandRowItem) => {
        if (item.kind === "group-header") {
            return (
                <CommandGroupHeader
                    groupTitle={item.groupTitle}
                    groupDescription={item.groupDescription}
                    compact={compact}
                />
            );
        }

        return (
            <div className={cn("px-0.5 py-1", compact && "py-0.5")}>
                {renderArgRow(item.entry)}
            </div>
        );
    }, [compact, renderArgRow]);

    return (
        <div
            ref={rootRef}
            className={cn("space-y-2.5", compact && "space-y-1.5")}
            data-command-root="true"
            onPasteCapture={handlePasteCapture}
            onKeyDown={handleKeyDown}
            onPointerDownCapture={trackFocusedArg ? handlePointerDownCapture : undefined}
        >
            {showTitle && <h2 className={cn("text-sm font-semibold tracking-tight", compact && "text-xs")}>{overrideName ?? command.name}</h2>}
            {effectiveDisplayMode === "focus-pane" && <FocusInfoBar arg={focusedArg} />}
            {commandPasteError && (
                <div
                    role="alert"
                    data-command-paste-error="true"
                    className="rounded-md border border-destructive/35 bg-destructive/6 px-2 py-1.5 text-[11px] text-destructive"
                >
                    <div className="flex items-start justify-between gap-3">
                        <p className="min-w-0 flex-1">{commandPasteError}</p>
                        <button
                            type="button"
                            className="shrink-0 text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                            onClick={handleDismissCommandPasteError}
                        >
                            Dismiss
                        </button>
                    </div>
                </div>
            )}
            {shouldVirtualize ? (
                <Virtuoso
                    ref={virtuosoRef}
                    useWindowScroll
                    data={virtualRows}
                    computeItemKey={computeVirtualItemKey}
                    increaseViewportBy={COMMAND_VIRTUAL_VIEWPORT}
                    overscan={COMMAND_VIRTUAL_OVERSCAN}
                    rangeChanged={handleRangeChanged}
                    itemContent={renderVirtualRow}
                />
            ) : (
                groupedArgs.map((group) => {
                    const groupExists = group.groupId != null;
                    return (
                        <section className={cn("space-y-2 px-0.5", compact && "space-y-1.5")} key={group.key}>
                            {groupExists && (
                                <CommandGroupHeader
                                    groupTitle={group.groupTitle}
                                    groupDescription={group.groupDescription}
                                    compact={compact}
                                />
                            )}
                            <div className={cn("space-y-2", compact && "space-y-1.5")}>
                                {group.entries.map((entry) => renderArgRow(entry))}
                            </div>
                        </section>
                    );
                })
            )}
            {compactExecution && !forceMountAll && (hiddenEntries.length > 0 || canHideUnset) && (
                <div className="flex items-center gap-1 pt-1">
                    {hiddenEntries.length === 1 && !canHideUnset ? (
                        <Button type="button" variant="ghost" size="sm" className="text-muted-foreground [@media(pointer:coarse)]:h-10"
                            onClick={addSingleOption}><LazyIcon name="Plus" />{hiddenEntries[0].label}</Button>
                    ) : (
                        <select aria-label="Optional arguments" value="" onChange={chooseOption}
                            className="max-w-full rounded border border-border bg-background px-2 py-1 text-xs [@media(pointer:coarse)]:h-10">
                            <option value="" disabled>{hiddenEntries.length > 0 ? "Add option…" : "Options…"}</option>
                            {hiddenEntries.map(entry => <option key={entry.arg.name} value={`arg:${entry.arg.name}`}>{entry.label}</option>)}
                            {hiddenEntries.length > 1 && <option value="all">Show all options</option>}
                            {canHideUnset && <option value="hide">Hide unset options</option>}
                        </select>
                    )}
                </div>
            )}
        </div>
    );
}));

export function ArgDescComponent(
    { entry, arg: legacyArg, includeType = false, includeDesc = false, includeExamples = false, compact = false }:
        {
            entry?: CommandArgEntry;
            arg?: Argument;
            includeType?: boolean;
            includeDesc?: boolean;
            includeExamples?: boolean;
            compact?: boolean;
        }) {
    const resolvedEntry = entry ?? (legacyArg ? {
        arg: legacyArg,
        label: formatArgumentLabel(legacyArg.name),
        breakdown: getCachedArgBreakdown(legacyArg),
        typeDesc: legacyArg.getTypeDesc(),
        examples: legacyArg.getExamples(),
        description: legacyArg.arg.desc ?? "",
        groupId: legacyArg.arg.group ?? null,
        groupTitle: "",
        groupDescription: "",
    } satisfies CommandArgEntry : null);

    if (!resolvedEntry) {
        return null;
    }

    const { arg, description, typeDesc, examples } = resolvedEntry;
    const optionalBadge = arg.arg.optional
        ? <span className="inline-flex font-medium text-sky-700 dark:text-sky-300">optional</span>
        : <span className="inline-flex font-medium text-rose-700 dark:text-rose-300">required</span>;

    const hasDescriptionContent = includeDesc && (Boolean(description) || Boolean(typeDesc));
    const hasExamplesContent = includeExamples && examples.length > 0;

    return (
        <div className={cn("rounded-t-md border border-border/80 border-b-0 bg-muted/55 px-2 py-1 text-xs", compact ? "w-full" : "inline-block max-w-full me-1")} style={{ marginBottom: "-1px" }}>
            <div className="flex items-center gap-2">
                <div className="min-w-0 flex-1 truncate font-medium text-foreground">{arg.name}</div>
                {includeType && <div className="truncate text-[10px] uppercase tracking-widest text-muted-foreground">{arg.arg.type}</div>}
                {optionalBadge}
            </div>
            {(hasDescriptionContent || hasExamplesContent) && (
                <div className="mt-1.5 space-y-1.5">
                    {hasDescriptionContent && (
                        <div className="grid gap-x-3 gap-y-1 border-t border-border/50 pt-1.5 text-[11px] sm:grid-cols-[auto_1fr]">
                            {description && <span className="font-medium text-muted-foreground">Info</span>}
                            {description && <div className="min-w-0 text-muted-foreground"><MarkupRenderer content={description} disableLinkTabStops /></div>}
                            {typeDesc && <span className="font-medium text-muted-foreground">Type</span>}
                            {typeDesc && <div className="min-w-0 text-muted-foreground"><MarkupRenderer content={typeDesc} disableLinkTabStops /></div>}
                        </div>
                    )}
                    {hasExamplesContent && (
                        <div className="flex flex-wrap items-center gap-1 pt-1 text-[11px]">
                            <span className="font-medium text-muted-foreground">Examples</span>
                            {examples.map((example) => (
                                <kbd key={example} className="rounded-sm border border-border bg-background px-1 py-0.5 font-mono text-[10px] text-muted-foreground">{example}</kbd>
                            ))}
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}

export default CommandComponent;
