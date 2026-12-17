import React, { useCallback, useEffect, useMemo, useRef, useState, type Ref } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/button";
import Loading from "@/components/ui/loading";
import { cn } from "@/lib/utils";
import { COMMANDS } from "@/lib/commands";
import { useDialog } from "@/components/layout/DialogContext";
import {
    RenderResponse,
    useCommandExecution,
    shouldReadback,
    type CommandActionResult,
} from "@/components/cmd/useCommandExecution";
import { useScopeGeneration } from "@/lib/sessionScope";
import { isGrowthCompanionCommand } from "./growthCostModel";
import GrowthCommandAction from "./GrowthCommandAction";
import { personalPreferenceReview } from "./personalPreferenceReview";
import type { AnyCommandPath, CommandArguments } from "@/utils/Command";

import { formatCommandString } from "@/utils/CommandParser";
import AppliedCommandResult, { type AppliedCommandInput } from "./AppliedCommandResult";

export type { CommandActionResult } from "@/components/cmd/useCommandExecution";

type CommandActionArgs<P extends AnyCommandPath> = Partial<CommandArguments<typeof COMMANDS.commands, P>>;

export type CommandActionButtonProps<P extends AnyCommandPath> = {
    command: P;
    args: CommandActionArgs<P>;
    label?: string;
    confirmLabel?: string;
    readbackAllResults?: boolean;
    /** Editor-only shortcut hint; the visible action stays concise. */
    shortcutLabel?: string;
    classes?: string;
    disabled?: boolean;
    /** A local review may be cancelled before its disabled state commits. */
    canSubmit?: () => boolean;
    showResultDialog?: boolean;
    /** An existing form owns the response area; never open a second dialog over it. */
    inlineResultTarget?: HTMLElement | null;
    presentResult?: (result: CommandActionResult) => void;
    onStart?: () => void;
    onReadback?: (result: CommandActionResult) => void;
    onPendingChange?: (pending: boolean) => void;
    onError?: (result: CommandActionResult) => void;
    onComplete?: (result?: CommandActionResult) => void;
    /** Opt-in result-first form: a server-issued decision finished, even if unconfirmed. */
    onDecisionComplete?: (result: CommandActionResult, reviewedValues: Record<string, string | string[]>) => void;
    buttonRef?: Ref<HTMLButtonElement>;
    renderDecisionBody?: React.ComponentProps<typeof RenderResponse>["renderDecisionBody"];
    reviewBlock?: (result: CommandActionResult, values: Record<string, string | string[]>) => string | undefined;
}

function toRunCommandValues<P extends AnyCommandPath>(
    args: CommandActionArgs<P>,
): Record<string, string | string[]> {
    const values: Record<string, string | string[]> = {};
    const entries = Object.entries(args) as Array<[string, string | undefined]>;

    for (const [key, value] of entries) {
        if (value != null) {
            values[key] = value;
        }
    }

    return values;
}

export default function CommandActionButton<P extends AnyCommandPath>({
    command,
    args,
    label = "Run",
    confirmLabel,
    readbackAllResults = false,
    shortcutLabel,
    classes,
    disabled,
    canSubmit,
    showResultDialog = true,
    inlineResultTarget,
    presentResult,
    onStart,
    onReadback,
    onPendingChange,
    onError,
    onComplete,
    onDecisionComplete,
    buttonRef,
    reviewBlock,
    renderDecisionBody,
}: CommandActionButtonProps<P>) {
    const { showDialog } = useDialog();

    const commandName = useMemo(() => command.join(" "), [command]);
    const values = useMemo(() => toRunCommandValues(args), [args]);
    const preferenceReview = personalPreferenceReview(commandName, values);
    const effectiveConfirmLabel = preferenceReview?.confirm ?? confirmLabel;

    const generation = useScopeGeneration();
    const [followOnPending, setFollowOnPending] = useState(false);
    const followOnPendingRef = useRef(false);
    const updateFollowOnPending = useCallback((pending: boolean) => {
        followOnPendingRef.current = pending;
        setFollowOnPending(pending);
        onPendingChange?.(pending);
    }, [onPendingChange]);
    const previousGeneration = useRef(generation);
    useEffect(() => {
        if (previousGeneration.current === generation) return;
        previousGeneration.current = generation;
        updateFollowOnPending(false);
    }, [generation, updateFollowOnPending]);
    const inForm = Boolean(inlineResultTarget);
    const currentArgs = useMemo(() => JSON.stringify([generation, commandName, Object.entries(values).sort(([a], [b]) => a.localeCompare(b))]), [generation, commandName, values]);
    const [reviewedArgs, setReviewedArgs] = useState<string>();
    const locallyReviewed = reviewedArgs === currentArgs;
    const [issuedArgs, setIssuedArgs] = useState<string>();
    const cancelLocalReview = useCallback(() => setReviewedArgs(undefined), []);
    const [applied, setApplied] = useState<AppliedCommandInput>();
    const [followOnStarted, setFollowOnStarted] = useState(false);
    const responseRef = useRef<HTMLDivElement>(null);
    const deliverResult = useCallback((result: CommandActionResult) => {
        presentResult?.(result);
        if (shouldReadback(result) || readbackAllResults) onReadback?.(result);
        if (result.status === "error" || result.status === "unknown") onError?.(result);
    }, [onReadback, onError, presentResult, readbackAllResults]);

    const { run, isPending, messages, latestResult, runId } = useCommandExecution({
        command: commandName,
        values,
        onStart: () => {
            setIssuedArgs(currentArgs);
            setApplied({ command: commandName, generation, values: { ...values } });
            setFollowOnStarted(false);
            onPendingChange?.(true);
            onStart?.();
        },
        onComplete: result => {
            onPendingChange?.(false);
            if (!inForm && (result.status === "action" || (!presentResult && (showResultDialog || result.status === "unknown" || Boolean(result.interruption))))) {
                showDialog(result.status === "action" ? "Review" : result.status === "error" ? "Command error" : result.status === "unknown" ? "Outcome unconfirmed" : "Command result",
                    <div className="max-h-[70vh] overflow-auto">
                        <RenderResponse jsonArr={result.messages} result={result} generation={generation}
                            showDialog={showDialog} onComplete={deliverResult} onPendingChange={updateFollowOnPending} renderDecisionBody={renderDecisionBody} />
                    </div>, { openInNewTab: true });
            }
            deliverResult(result);
            onComplete?.(result);
        },
    });

    const onClick = useCallback(() => {
        if (disabled || followOnPendingRef.current || (canSubmit && !canSubmit())) {
            return;
        }

        if (effectiveConfirmLabel && !locallyReviewed) {
            setReviewedArgs(currentArgs);
            return;
        }
        setReviewedArgs(undefined);
        run();
    }, [disabled, run, canSubmit, effectiveConfirmLabel, locallyReviewed, currentArgs]);

    // A form presents streaming output and choices directly below the draft.
    // Other callers keep the established dialog/custom result seam.
    const renderInline = inForm
        ? isPending || messages.length > 0 || latestResult !== undefined
        : latestResult !== undefined && latestResult.status !== "action" &&
          (presentResult ? latestResult.status === "error" || latestResult.status === "unknown"
              : !showResultDialog && latestResult.status !== "unknown" && !latestResult.interruption);
    const deliverDecisionResult = (result: CommandActionResult) => {
        deliverResult(result);
        if (applied && result.status !== "action") onDecisionComplete?.(result, applied.values);
    };
    const draftChanged = inForm && issuedArgs !== undefined && issuedArgs !== currentArgs;
    const pendingReview = inForm && latestResult?.status === "action" && !followOnStarted;
    const staleReview = draftChanged && pendingReview;
    const awaitingReview = pendingReview && !draftChanged;
    const blockedReview = awaitingReview && latestResult ? reviewBlock?.(latestResult, values) : undefined;
    const handleInlinePending = useCallback((next: boolean) => {
        if (next) setFollowOnStarted(true);
        updateFollowOnPending(next);
    }, [updateFollowOnPending]);
    useEffect(() => {
        if (inForm && renderInline) responseRef.current?.scrollIntoView?.({ block: "start" });
    }, [inForm, renderInline, runId, latestResult, followOnPending]);

    const separatePreferenceReview = Boolean(preferenceReview && locallyReviewed);
    const actionLabel = effectiveConfirmLabel && locallyReviewed && !separatePreferenceReview ? effectiveConfirmLabel : pendingReview ? "Run again" : preferenceReview ? "Review" : label;
    const response = renderInline ? (
        <div key={runId} ref={responseRef} className={inForm ? "min-w-0 border-t border-border/60 pt-2" : "min-w-0"}>
            {draftChanged && <p className="mb-2 text-xs text-muted-foreground">
                {staleReview ? "Inputs changed. Run again." : "Previous inputs"}
            </p>}
            {blockedReview && <p role="alert" className="mb-2 text-sm text-amber-600 dark:text-amber-400">{blockedReview}</p>}
            {inForm ? (
                <AppliedCommandResult command={commandName} applied={applied} draftChanged={draftChanged}
                    followOnStarted={followOnStarted} hosted
                    jsonArr={messages} result={latestResult} pending={isPending} generation={generation}
                    showDialog={showDialog} onComplete={deliverDecisionResult} onPendingChange={handleInlinePending}
                    reviewedCommand={onDecisionComplete && applied ? formatCommandString(commandName, applied.values) : undefined} commandsDisabled={staleReview || Boolean(blockedReview) || Boolean(disabled && pendingReview)} renderDecisionBody={renderDecisionBody} />
            ) : (
                <RenderResponse jsonArr={messages} result={latestResult} pending={isPending} generation={generation}
                    showDialog={showDialog} onComplete={deliverResult} onPendingChange={handleInlinePending}
                    commandsDisabled={staleReview || Boolean(blockedReview) || Boolean(disabled && pendingReview)} renderDecisionBody={renderDecisionBody} />
            )}
        </div>
    ) : null;

    return (
        <>
            <Button
                ref={buttonRef}
                variant={awaitingReview || followOnPending ? "outline" : "default"}
                size="sm"
                className={cn("relative", classes)}
                type="button"
                title={shortcutLabel ? `${actionLabel} (${shortcutLabel})` : undefined}
                aria-keyshortcuts={shortcutLabel ? (shortcutLabel.includes("Cmd") ? "Meta+Enter" : "Control+Enter") : undefined}
                disabled={disabled || isPending || followOnPending || separatePreferenceReview}
                onClick={onClick}
            >
                <span className="flex items-center justify-center w-full">
                    <span className={isPending ? "invisible" : "visible"}>{actionLabel}</span>
                    {isPending && (
                        <span className="absolute inset-0 flex items-center justify-center">
                            <Loading size={3} variant="ripple" />
                        </span>
                    )}
                </span>
            </Button>
            {separatePreferenceReview && preferenceReview ? <div className="basis-full rounded-md border border-border bg-muted/30 p-2 space-y-1.5">
                <p role="alert" className="text-sm">{preferenceReview.message}</p>
                <div className="flex flex-wrap justify-end gap-1">
                    <Button type="button" size="sm" variant="ghost" onClick={cancelLocalReview}>Cancel</Button>
                    <Button type="button" size="sm" disabled={disabled || isPending || followOnPending} variant={preferenceReview.confirm === "Opt out and delete records" ? "destructive" : "default"} onClick={onClick}>{preferenceReview.confirm}</Button>
                </div>
            </div> : effectiveConfirmLabel && locallyReviewed && !isPending && <Button type="button" size="sm" variant="ghost" onClick={cancelLocalReview}>Cancel</Button>}
            {inForm && isGrowthCompanionCommand(commandName) && <GrowthCommandAction command={commandName} values={values} disabled={isPending || followOnPending} />}
            {inlineResultTarget ? createPortal(response, inlineResultTarget) : response}
        </>
    );
}
