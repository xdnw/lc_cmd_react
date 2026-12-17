import {
    createContext,
    useEffect,
    useCallback,
    useContext,
    useMemo,
    useRef,
    useState,
    type Dispatch,
    type ReactNode,
    type SetStateAction,
} from "react";

import {
    createDefaultCmdBrowserState,
    type CmdBrowserState,
} from "@/components/cmd/cmdBrowserState";
import { getScopeGeneration, isScopeTransitioning, useScopeGeneration } from "@/lib/sessionScope";
import type { NationActionContext } from "./contextualNationActions";

type CommandModalState = {
    editorId: string;
    path: string;
    initialValues: Record<string, string>;
    browserStateSnapshot: CmdBrowserState | null;
    nationAction?: NationActionContext;
};

type LauncherHistoryEntry =
    | { kind: "browser"; depth: number; browserState: CmdBrowserState }
    | { kind: "command"; depth: number; commandState: CommandModalState };

type OwnedLauncherHistoryEntry = LauncherHistoryEntry & { returnFocus: HTMLElement | null };

type RouteDraft =
    | { kind: "browser"; state: CmdBrowserState }
    | { kind: "command"; path: string; values: Record<string, string | string[]> };

const LAUNCHER_HISTORY_KEY = "__lcCommandLauncher";
const ROUTE_DRAFT_KEY = "__lcCommandRouteDraft";
const DRAFT_LIMIT = 50;

function newDraftId(): string {
    return typeof crypto.randomUUID === "function" ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

// History and navigation state carry only opaque references. Drafts (including
// pasted commands and free-form searches) live in the scope-owned provider.
function remember<T>(entries: Map<string, T>, id: string, value: T): void {
    entries.delete(id);
    entries.set(id, value);
    if (entries.size > DRAFT_LIMIT) {
        const oldest = entries.keys().next().value;
        if (oldest !== undefined) entries.delete(oldest);
    }
}

function readDraftId(state: unknown, key: string): string | undefined {
    if (!state || typeof state !== "object") return undefined;
    const id = (state as Record<string, unknown>)[key];
    return typeof id === "string" ? id : undefined;
}

type CommandLauncherContextValue = {
    browserOpen: boolean;
    browserState: CmdBrowserState;
    commandModalState: CommandModalState | null;
    commandOutput: Record<string, string | string[]>;
    openBrowser: (nextState?: Partial<CmdBrowserState>) => void;
    openCommand: (
        commandPath: string,
        initialValues: Record<string, string>,
        browserStateSnapshot: CmdBrowserState | null,
        nationAction?: NationActionContext,
    ) => void;
    returnToBrowser: () => void;
    dismissModal: () => void;
    closeModal: () => void;
    restoreReturnFocus: (event: Event) => void;
    rememberRouteDraft: (draft: RouteDraft) => Record<string, string>;
    readRouteDraft: (state: unknown) => RouteDraft | undefined;
    setBrowserState: Dispatch<SetStateAction<CmdBrowserState>>;
    setCommandOutput: Dispatch<SetStateAction<Record<string, string | string[]>>>;
};

const CommandLauncherContext = createContext<CommandLauncherContextValue | null>(null);

export function CommandLauncherProvider({ children }: { children: ReactNode }) {
    const [browserState, setBrowserState] = useState<CmdBrowserState>(() => createDefaultCmdBrowserState());
    const [browserOpen, setBrowserOpen] = useState(false);
    const [commandModalState, setCommandModalState] = useState<CommandModalState | null>(null);
    const [commandOutput, setCommandOutput] = useState<Record<string, string | string[]>>({});
    const generation = useScopeGeneration();
    const historyEntries = useRef(new Map<string, OwnedLauncherHistoryEntry>());
    const pendingReturnFocus = useRef<HTMLElement | null>(null);
    const routeDrafts = useRef(new Map<string, RouteDraft>());
    const historyEntryIdRef = useRef<string | null>(null);
    const [renderHistoryId, setRenderHistoryId] = useState<string | null>(null);
    const historyDepthRef = useRef(0);
    const isCurrentScope = useCallback(
        () => generation === getScopeGeneration() && !isScopeTransitioning(),
        [generation],
    );
    const rememberRouteDraft = useCallback((draft: RouteDraft): Record<string, string> => {
        if (!isCurrentScope()) return {};
        const id = newDraftId();
        remember(routeDrafts.current, id, draft);
        return { [ROUTE_DRAFT_KEY]: id };
    }, [isCurrentScope]);
    const readRouteDraft = useCallback((state: unknown): RouteDraft | undefined => {
        // Read-only access belongs to this provider lifetime, not the request
        // epoch. The shell hides during verification; an identity change
        // remounts this provider and discards its maps.
        const id = readDraftId(state, ROUTE_DRAFT_KEY);
        return id ? routeDrafts.current.get(id) : undefined;
    }, []);

    const clearLauncherSession = useCallback(() => {
        historyEntryIdRef.current = null;
        setRenderHistoryId(null);
        historyDepthRef.current = 0;
    }, []);

    const syncClosedState = useCallback(() => {
        setBrowserOpen(false);
        setCommandModalState(null);
        setCommandOutput({});
    }, []);

    const writeLauncherHistory = useCallback((entry: LauncherHistoryEntry, mode: "push" | "replace") => {
        if (typeof window === "undefined" || !isCurrentScope()) return;
        const prior = historyEntryIdRef.current ? historyEntries.current.get(historyEntryIdRef.current) : undefined;
        const active = document.activeElement;
        const returnFocus = prior ? prior.returnFocus : active instanceof HTMLElement && active !== document.body ? active : null;
        pendingReturnFocus.current = null;
        const id = mode === "replace" && historyEntryIdRef.current ? historyEntryIdRef.current : newDraftId();
        historyEntryIdRef.current = id;
        setRenderHistoryId(id);
        historyDepthRef.current = entry.depth;
        remember(historyEntries.current, id, { ...entry, returnFocus });
        const nextState = {
            ...(window.history.state ?? {}),
            [LAUNCHER_HISTORY_KEY]: id,
        };

        if (mode === "push") {
            window.history.pushState(nextState, "", window.location.href);
            return;
        }

        window.history.replaceState(nextState, "", window.location.href);
    }, [isCurrentScope]);

    const openBrowser = useCallback((nextState?: Partial<CmdBrowserState>) => {
        if (!isCurrentScope()) return;
        const resolvedState = createDefaultCmdBrowserState(nextState);
        setCommandModalState(null);
        setBrowserState(resolvedState);
        setBrowserOpen(true);
        if (!browserOpen && commandModalState == null) {
            writeLauncherHistory({
                kind: "browser",
                depth: 1,
                browserState: resolvedState,
            }, "push");
        }
    }, [browserOpen, commandModalState, isCurrentScope, writeLauncherHistory]);

    const openCommand = useCallback((commandPath: string, initialValues: Record<string, string>, browserStateSnapshot: CmdBrowserState | null, nationAction?: NationActionContext) => {
        if (!isCurrentScope()) return;
        const nextCommandState = {
            // Replacing an editor retains the launcher history entry and opener,
            // not the outgoing command's local draft, result or review state.
            editorId: newDraftId(),
            path: commandPath,
            initialValues,
            browserStateSnapshot,
            nationAction,
        };
        setBrowserOpen(false);
        setCommandOutput(initialValues);
        setCommandModalState(nextCommandState);

        if (browserOpen) {
            writeLauncherHistory({
                kind: "command",
                depth: 2,
                commandState: nextCommandState,
            }, "push");
            return;
        }

        if (commandModalState == null) {
            writeLauncherHistory({
                kind: "command",
                depth: 1,
                commandState: nextCommandState,
            }, "push");
        }
    }, [browserOpen, commandModalState, isCurrentScope, writeLauncherHistory]);

    const returnToBrowser = useCallback(() => {
        if (!isCurrentScope() || !commandModalState?.browserStateSnapshot) {
            return;
        }

        setCommandModalState(null);
        setBrowserState(createDefaultCmdBrowserState(commandModalState.browserStateSnapshot));
        setBrowserOpen(true);

        if (typeof window !== "undefined" && historyDepthRef.current > 1) {
            window.history.back();
            return;
        }
    }, [commandModalState, isCurrentScope]);

    const dismissModal = useCallback(() => {
        // Expanding into a page is navigation, not a return to the activity.
        pendingReturnFocus.current = null;
        clearLauncherSession();
        syncClosedState();
    }, [clearLauncherSession, syncClosedState]);

    const finishReturn = useCallback(() => {
        const id = historyEntryIdRef.current;
        if (id) pendingReturnFocus.current = historyEntries.current.get(id)?.returnFocus ?? null;
        clearLauncherSession();
        syncClosedState();
    }, [clearLauncherSession, syncClosedState]);

    // Radix has no DialogTrigger for this programmatic launcher. Use the
    // outgoing entry’s originating control, only after the dialog focus scope
    // releases. Switching editors and expanding into a route must not steal focus.
    const restoreReturnFocus = useCallback((event: Event) => {
        event.preventDefault();
        if (historyEntryIdRef.current) return;
        const target = pendingReturnFocus.current;
        pendingReturnFocus.current = null;
        if (!isCurrentScope() || !target?.isConnected || target.closest("[hidden], [inert], [aria-hidden=true]")) return;
        if (document.activeElement === document.body || document.activeElement === target) {
            target.focus({ preventScroll: true });
        }
    }, [isCurrentScope]);

    const closeModal = useCallback(() => {
        if (isCurrentScope() && typeof window !== "undefined" && historyDepthRef.current > 0) {
            window.history.go(-historyDepthRef.current);
            return;
        }

        finishReturn();
    }, [finishReturn, isCurrentScope]);

    useEffect(() => {
        if (typeof window === "undefined") {
            return;
        }

        const reconcileHistory = (state: unknown) => {
            const id = readDraftId(state, LAUNCHER_HISTORY_KEY);
            const entry = id ? historyEntries.current.get(id) : undefined;
            if (!entry) {
                // Strip obsolete or legacy raw entries. A valid opaque ID from
                // this provider survives a temporary same-authority check.
                if (window.history.state?.[LAUNCHER_HISTORY_KEY] !== undefined) {
                    const nextState = { ...window.history.state };
                    delete nextState[LAUNCHER_HISTORY_KEY];
                    window.history.replaceState(nextState, "", window.location.href);
                }
                finishReturn();
                return;
            }
            if (historyEntryIdRef.current === id) return;
            pendingReturnFocus.current = null;
            historyEntryIdRef.current = id!;
            setRenderHistoryId(id!);
            historyDepthRef.current = entry.depth;

            if (entry.kind === "browser") {
                setCommandModalState(null);
                setBrowserState(createDefaultCmdBrowserState(entry.browserState));
                setBrowserOpen(true);
                return;
            }

            setBrowserOpen(false);
            setCommandOutput(entry.commandState.initialValues);
            setCommandModalState(entry.commandState);
        };

        // Activity can detach this effect while authority is verified.
        // Reconcile any Back/Forward that occurred while hidden without
        // resetting the already-current draft.
        reconcileHistory(window.history.state);
        const handlePopState = (event: PopStateEvent) => reconcileHistory(event.state);

        window.addEventListener("popstate", handlePopState);
        return () => window.removeEventListener("popstate", handlePopState);
    }, [finishReturn]);

    useEffect(() => {
        if (!browserOpen || renderHistoryId === null || renderHistoryId !== historyEntryIdRef.current || historyDepthRef.current !== 1) {
            return;
        }

        writeLauncherHistory({
            kind: "browser",
            depth: 1,
            browserState,
        }, "replace");
    }, [browserOpen, browserState, renderHistoryId, writeLauncherHistory]);

    useEffect(() => {
        const id = renderHistoryId;
        if (!id || id !== historyEntryIdRef.current || !commandModalState || browserOpen) return;
        const entry = historyEntries.current.get(id);
        if (entry?.kind !== "command") return;
        const initialValues = Object.fromEntries(Object.entries(commandOutput).map(([key, output]) =>
            [key, Array.isArray(output) ? output.join(",") : output]));
        remember(historyEntries.current, id, {
            ...entry,
            commandState: { ...commandModalState, initialValues },
        });
    }, [browserOpen, commandModalState, commandOutput, renderHistoryId]);

    const value = useMemo<CommandLauncherContextValue>(() => ({
        browserOpen,
        browserState,
        commandModalState,
        commandOutput,
        openBrowser,
        openCommand,
        returnToBrowser,
        dismissModal,
        closeModal,
        restoreReturnFocus,
        rememberRouteDraft,
        readRouteDraft,
        setBrowserState,
        setCommandOutput,
    }), [
        browserOpen,
        browserState,
        commandModalState,
        commandOutput,
        openBrowser,
        openCommand,
        returnToBrowser,
        dismissModal,
        closeModal,
        restoreReturnFocus,
        rememberRouteDraft,
        readRouteDraft,
    ]);

    return (
        <CommandLauncherContext.Provider value={value}>
            {children}
        </CommandLauncherContext.Provider>
    );
}

export function useCommandLauncher() {
    const context = useContext(CommandLauncherContext);
    if (!context) {
        throw new Error("useCommandLauncher must be used within a CommandLauncherProvider");
    }
    return context;
}

// Standalone command-page tests and embeds do not have a launcher provider.
export function useCommandRouteDraft(state: unknown) {
    return useContext(CommandLauncherContext)?.readRouteDraft(state);
}
