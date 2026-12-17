import React, { useCallback, useMemo, useRef } from 'react';
import CommandComponent from '../../components/cmd/CommandComponent'; // Import CommandComponent
import { normalizeArgInitialValue } from '@/components/cmd/argInitialValueNormalization';
import { CommandEditorActions } from '@/components/cmd/CommandStringPreview';
import { CommandQueryRegistryProvider } from '@/components/cmd/CommandQueryRegistry';
import { getCommandSubmitShortcutLabel } from '@/components/cmd/commandKeyboard';
import {
    useCommandExecution,
} from '@/components/cmd/useCommandExecution';
import { useCommandArgumentJump } from '@/components/cmd/useCommandArgumentJump';
import { useCommandShellKeyboard } from '@/components/cmd/useCommandShellKeyboard';
import { CommandStoreType } from '@/utils/StateUtil.ts';
import { CM, AnyCommandPath, getTypeBreakdown } from '@/utils/Command.ts';
import { useLocation, useParams } from "react-router-dom";
import { Button } from "../../components/ui/button";
import LazyIcon from "@/components/ui/LazyIcon";
import { useDialog } from "../../components/layout/DialogContext";
import { useCommandRouteDraft } from "@/components/cmd/CommandLauncherContext";
import { createCommandStoreWithDef } from "../../utils/StateUtil";
import { COMMANDS } from '@/lib/commands';
import { formatCommandString } from '@/utils/CommandParser';
import { useStoreWithEqualityFn } from 'zustand/traditional';
import { deepEqual } from '@/lib/utils';
import BulkTransferForm from '@/components/cmd/BulkTransferForm';
import { isBulkTransfer } from '@/components/cmd/bulkTransferSheet';
import { isGrowthCompanionCommand } from '@/components/cmd/growthCostModel';
import GrowthCommandAction from '@/components/cmd/GrowthCommandAction';
import AppliedCommandResult, { type AppliedCommandInput } from '@/components/cmd/AppliedCommandResult';
import { getScopeGeneration } from '@/lib/sessionScope';



export default function CommandPage() {
    const { command } = useParams();
    const location = useLocation();
    const queryParams = useMemo(() => new URLSearchParams(location.search), [location.search]);
    const forceMountAll = queryParams.get("mount") === "all" || queryParams.get("forceMount") === "all" || queryParams.get("forceMountAll") === "1";
    const benchMode = queryParams.get("bench") === "1";
    const cmdObj = useMemo(() => {
        if (command === "test") {
            return CM.buildTest();
        }

        return CM.get(command?.split(" ") as AnyCommandPath);
    }, [command]);
    const pathJoined = useMemo(() => cmdObj?.path.join(" ") ?? "", [cmdObj]);
    const shellActionsRef = useRef<HTMLDivElement | null>(null);
    const submitButtonRef = useRef<HTMLButtonElement | null>(null);
    const neutralCommitRef = useRef<((query: string) => void) | null>(null);

    const routeDraft = useCommandRouteDraft(location.state);
    const initialValues = useMemo<Record<string, string>>(() => {
        // An arbitrary URL cannot bind arguments to the server/account they
        // were reviewed in. Only a current-scope handoff can seed a draft.
        if (routeDraft?.kind !== "command" || routeDraft.path !== pathJoined) return {};
        return Object.fromEntries(Object.entries(routeDraft.values).map(([key, value]) => [
            key, Array.isArray(value) ? value.join(",") : value,
        ]));
    }, [pathJoined, routeDraft]);
    const discardedUrlArgs = location.state?.discardedCommandArgs === true || [...queryParams.keys()].some(key => !["bench", "mount", "forceMount", "forceMountAll"].includes(key));
    const unavailableDraft = Boolean(location.state?.__lcCommandRouteDraft) && routeDraft?.kind !== "command";
    const commandArgs = useMemo(() => cmdObj?.getArguments() ?? [], [cmdObj]);
    const normalizedInitialValues = useMemo(() => {
        const argsByNameLower = new Map(commandArgs.map((arg) => [arg.name.toLowerCase(), arg]));

        return Object.entries(initialValues).reduce<Record<string, string>>((accumulator, [key, value]) => {
            const arg = argsByNameLower.get(key.toLowerCase());
            const canonicalKey = arg ? arg.name : key;
            const normalizedValue = arg
                ? normalizeArgInitialValue(arg.getTypeBreakdown(), value, { isOptional: arg.arg.optional })
                : value;

            if (normalizedValue) {
                accumulator[canonicalKey] = normalizedValue;
            }

            return accumulator;
        }, {});
    }, [commandArgs, initialValues]);
    const commandStore = useMemo(() => createCommandStoreWithDef(normalizedInitialValues), [normalizedInitialValues]);
    const setOutput = commandStore.getState().setOutput;
    const queryBreakdowns = useMemo(() => {
        const uniqueTypes = new Set(commandArgs.map((arg) => arg.arg.type));
        return Array.from(uniqueTypes, (type) => getTypeBreakdown(CM, type));
    }, [commandArgs]);

    React.useEffect(() => {
        if (!benchMode) {
            return;
        }

        const benchStart = performance.now();
        const longTasks: Array<{ name: string; duration: number; startTime: number }> = [];
        const publishBench = () => {
            (window as Window & { __lcCommandBench?: unknown }).__lcCommandBench = {
                command: pathJoined,
                forceMountAll,
                displayMode: "compact",
                elapsedMs: performance.now() - benchStart,
                inputCount: document.querySelectorAll("input, textarea, [role='textbox']").length,
                buttonCount: document.querySelectorAll("button").length,
                scrollHeight: document.documentElement.scrollHeight,
                longTasks: [...longTasks],
                refresh: publishBench,
            };
        };
        const perfObserver = typeof PerformanceObserver !== "undefined"
            ? new PerformanceObserver((list) => {
                list.getEntries().forEach((entry) => {
                    longTasks.push({
                        name: entry.name,
                        duration: entry.duration,
                        startTime: entry.startTime,
                    });
                });
                publishBench();
            })
            : null;

        try {
            perfObserver?.observe({ entryTypes: ["longtask"] });
        } catch {
            // Long task observers are not always available in every environment.
        }

        const rafOne = window.requestAnimationFrame(() => {
            const rafTwo = window.requestAnimationFrame(() => {
                publishBench();
            });
            (window as Window & { __lcCommandBenchRafTwo?: number }).__lcCommandBenchRafTwo = rafTwo;
        });

        return () => {
            perfObserver?.disconnect();
            window.cancelAnimationFrame(rafOne);
            const rafTwo = (window as Window & { __lcCommandBenchRafTwo?: number }).__lcCommandBenchRafTwo;
            if (rafTwo != null) {
                window.cancelAnimationFrame(rafTwo);
            }
            publishBench();
        };
    }, [benchMode, forceMountAll, pathJoined]);

    const alwaysTrue = useCallback(() => true, []);
    const submitShortcutLabel = useMemo(() => getCommandSubmitShortcutLabel(), []);

    const focusShellChrome = useCallback(() => {
        const target = shellActionsRef.current?.querySelector<HTMLElement>("button:not([disabled]), a[href]");
        (target ?? submitButtonRef.current)?.focus();
    }, []);

    const {
        rootRef: shellRef,
        escapeHint: shellEscapeHint,
        neutralQuery,
        clearEscapeState,
        handleBlurCapture,
        handleMouseDownCapture,
        handleKeyDownCapture,
    } = useCommandShellKeyboard({
        onSubmit: () => {
            const button = submitButtonRef.current;
            const draft = button?.closest("[data-command-draft]");
            if (!draft || getComputedStyle(draft).display !== "none") button?.click();
        },
        onRequestBack: focusShellChrome,
        backHint: 'Press Esc again to move to page controls',
        onNeutralCommit: (query) => {
            neutralCommitRef.current?.(query);
        },
    });

    const jumpState = useCommandArgumentJump({
        neutralQuery,
        clearShellState: clearEscapeState,
    });

    React.useEffect(() => {
        neutralCommitRef.current = jumpState.commitJump;
    }, [jumpState.commitJump]);

    if (!cmdObj) {
        return <div>No command found</div>;
    }

    if (isBulkTransfer(pathJoined)) return <div className="mx-auto max-w-5xl space-y-3 p-3 sm:p-4">
        <h1 className="text-xl font-semibold">Bulk transfer</h1>
        {(discardedUrlArgs || unavailableDraft) && <p role="status" className="text-sm text-muted-foreground">Previous command arguments were not loaded. Review the current sheet.</p>}
        <BulkTransferForm key={location.key} initialValues={normalizedInitialValues} />
    </div>;

    return (
        <div
            ref={shellRef}
            className="mx-auto max-w-5xl space-y-3 p-3 sm:p-4"
            tabIndex={-1}
            onMouseDownCapture={handleMouseDownCapture}
            onBlurCapture={handleBlurCapture}
            onKeyDownCapture={handleKeyDownCapture}
        >
            <div ref={shellActionsRef} className="flex items-center justify-between gap-2">
                <div className="min-w-0"><h1 className="text-xl font-semibold sm:text-2xl">/{pathJoined}</h1><p className="mt-1 text-sm text-muted-foreground">{cmdObj.getDescShort()}</p></div>
            </div>
            {(discardedUrlArgs || unavailableDraft) && (
                <p role="status" className="mb-2 text-sm text-muted-foreground">Previous command arguments were not loaded. Review the inputs for the current account and server.</p>
            )}
            <OutputValuesDisplay key={location.key} name={pathJoined} store={commandStore} submitShortcutLabel={submitShortcutLabel} escapeHint={jumpState.jumpHint ?? shellEscapeHint} buttonRef={submitButtonRef}>
                <CommandQueryRegistryProvider breakdowns={queryBreakdowns}>
                    <CommandComponent key={cmdObj.name} command={cmdObj} filterArguments={alwaysTrue} initialValues={normalizedInitialValues}
                        compactExecution
                        showTitle={false}
                        forceMountAll={forceMountAll}
                        setOutput={setOutput}
                        ref={jumpState.commandRef}
                        jumpSearchMatches={jumpState.jumpMatches}
                        jumpSearchActiveArg={jumpState.jumpActiveArgName}
                    />
                </CommandQueryRegistryProvider>
            </OutputValuesDisplay>
        </div>
    );
}

export function OutputValuesDisplay({
    name,
    store,
    submitShortcutLabel,
    escapeHint,
    buttonRef,
    children,
}: {
    name: string,
    store: CommandStoreType,
    submitShortcutLabel: string,
    escapeHint?: string | null,
    buttonRef?: React.RefObject<HTMLButtonElement | null>,
    children?: React.ReactNode,
}) {
    const output = useStoreWithEqualityFn(store, (state) => state.output, deepEqual);
    const deferredOutput = React.useDeferredValue(output);
    const { showDialog } = useDialog();

    const [followOnPending, setFollowOnPending] = React.useState(false);
    const [followOnStarted, setFollowOnStarted] = React.useState(false);
    const [applied, setApplied] = React.useState<AppliedCommandInput>();
    const followOnPendingRef = React.useRef(false);
    const updateFollowOnPending = useCallback((pending: boolean) => {
        if (pending) setFollowOnStarted(true);
        followOnPendingRef.current = pending;
        setFollowOnPending(pending);
    }, []);
    const recordSubmission = useCallback(() => {
        setApplied({ command: name, generation: getScopeGeneration(), values: { ...output } });
        setFollowOnStarted(false);
    }, [name, output]);
    const { run, clear, isPending, messages, latestResult, runId, generation } = useCommandExecution({ command: name, values: output, onStart: recordSubmission });
    const busy = isPending || followOnPending;
    React.useEffect(() => updateFollowOnPending(false), [generation, updateFollowOnPending]);

    const runCommandCallback = useCallback(() => {
        if (!isPending && !followOnPendingRef.current) run();
    }, [isPending, run]);

    const clearOutput = useCallback(() => {
        if (!isPending && !followOnPendingRef.current) clear();
    }, [isPending, clear]);

    const commandString = useMemo(() => formatCommandString(name, deferredOutput), [name, deferredOutput]);

    const getText = useCallback(() => {
        return formatCommandString(name, store.getState().output);
    }, [name, store]);
    const hasResult = messages.length > 0 || latestResult != null;
    const previousResult = hasResult && applied !== undefined && !deepEqual(output, applied.values);
    const pendingReview = latestResult?.status === "action" && !followOnStarted;
    const staleReview = previousResult && pendingReview;
    const actionLabel = staleReview ? "Run again" : "Run";

    return (
        <div className="relative space-y-3" data-command-form-content>
            <div className="space-y-3" data-command-draft>
                {children}
                <CommandEditorActions text={commandString} getText={getText} shortcutLabel={submitShortcutLabel} hint={escapeHint}>
                    <Button ref={buttonRef} variant={pendingReview && !previousResult ? "outline" : "default"}
                        className="shrink-0 [@media(pointer:coarse)]:h-10"
                        title={`${actionLabel} (${submitShortcutLabel})`} aria-label={`${actionLabel} (${submitShortcutLabel})`}
                        aria-keyshortcuts={submitShortcutLabel.includes("Cmd") ? "Meta+Enter" : "Control+Enter"}
                        onClick={runCommandCallback} disabled={busy}>{actionLabel}</Button>
                    {isGrowthCompanionCommand(name) && <GrowthCommandAction command={name} values={output} disabled={busy} />}
                </CommandEditorActions>
            </div>
            {(isPending || hasResult) && (
                <section aria-label="Command result" data-command-result>
                    <div className="flex items-center justify-between gap-2 border-b pb-1">
                        <h2 className="text-sm font-medium">{staleReview ? "Previous review" : previousResult ? "Previous result" : "Result"}</h2>
                        {hasResult && <Button variant="ghost" size="iconSm" className="text-muted-foreground [@media(pointer:coarse)]:size-10" onClick={clearOutput} disabled={busy} aria-label="Clear result" title="Clear result"><LazyIcon name="X" /></Button>}
                    </div>
                    {staleReview && <p className="py-1 text-xs text-muted-foreground">Inputs changed. Run again.</p>}
                    <AppliedCommandResult key={runId} command={name} applied={applied}
                        draftChanged={previousResult} followOnStarted={followOnStarted}
                        jsonArr={messages} pending={isPending} result={latestResult} generation={generation}
                        showDialog={showDialog} onPendingChange={updateFollowOnPending} commandsDisabled={staleReview} />
                </section>
            )}
        </div>
    );
}
