import { useCallback, useEffect, useRef, useState } from "react";
import CommandActionButton, { type CommandActionButtonProps, type CommandActionResult } from "@/components/cmd/CommandActionButton";
import { shouldReadback } from "@/components/cmd/useCommandExecution";
import { Button, type ButtonProps } from "@/components/ui/button";
import { useScopeGeneration } from "@/lib/sessionScope";
import type { AnyCommandPath } from "@/utils/Command";

type ResetOnCompleteMode = "always" | "non-error" | "never";

type ConfirmCommandActionButtonProps<P extends AnyCommandPath> = Pick<
    CommandActionButtonProps<P>,
    "command" | "args" | "showResultDialog" | "presentResult" | "onStart" | "onReadback" | "onError" | "onComplete"
> & {
    label?: string;
    confirmLabel?: string;
    cancelLabel?: string;
    disabled?: boolean;
    classes?: string;
    buttonVariant?: ButtonProps["variant"];
    buttonSize?: ButtonProps["size"];
    buttonClassName?: string;
    cancelVariant?: ButtonProps["variant"];
    cancelSize?: ButtonProps["size"];
    cancelClassName?: string;
    isConfirming?: boolean;
    onConfirmingChange?: (isConfirming: boolean) => void;
    resetOnComplete?: ResetOnCompleteMode;
};

function shouldResetConfirmation(result: CommandActionResult | undefined, resetOnComplete: ResetOnCompleteMode): boolean {
    if (result?.status === "unknown" || (result?.status === "error" && shouldReadback(result))) return true;
    if (resetOnComplete === "always") return true;
    if (resetOnComplete === "never") return false;
    return result?.status === "success" || result?.status === "output" || result?.status === "action";
}

export default function ConfirmCommandActionButton<P extends AnyCommandPath>({
    command,
    args,
    label = "Run",
    confirmLabel = "Confirm?",
    cancelLabel = "Cancel",
    disabled,
    classes,
    buttonVariant = "outline",
    buttonSize = "sm",
    buttonClassName,
    cancelVariant = "outline",
    cancelSize = "sm",
    cancelClassName,
    isConfirming,
    onConfirmingChange,
    resetOnComplete = "always",
    showResultDialog,
    presentResult,
    onStart,
    onReadback,
    onError,
    onComplete,
}: ConfirmCommandActionButtonProps<P>) {
    const [internalConfirming, setInternalConfirming] = useState(false);
    const [pending, setPending] = useState(false);
    const pendingRef = useRef(false);
    const reviewCancelled = useRef(false);
    const updatePending = useCallback((next: boolean) => { pendingRef.current = next; setPending(next); }, []);
    const generation = useScopeGeneration();
    const [reviewedArgs, setReviewedArgs] = useState<string>();
    const currentArgs = JSON.stringify([generation, command, Object.entries(args).sort(([a], [b]) => a.localeCompare(b))]);

    const isControlled = typeof isConfirming === "boolean";
    const confirming = isControlled ? isConfirming : internalConfirming;

    const setConfirming = useCallback((next: boolean) => {
        reviewCancelled.current = !next;
        if (!isControlled) {
            setInternalConfirming(next);
        }
        onConfirmingChange?.(next);
    }, [isControlled, onConfirmingChange]);

    useEffect(() => { if (confirming) reviewCancelled.current = false; }, [confirming]);

    useEffect(() => {
        if (!pending && confirming && (disabled || (reviewedArgs !== undefined && reviewedArgs !== currentArgs))) {
            setConfirming(false);
        }
    }, [confirming, disabled, setConfirming, pending, reviewedArgs, currentArgs]);

    const startConfirm = useCallback(() => {
        if (disabled || pendingRef.current) return;
        setReviewedArgs(currentArgs);
        setConfirming(true);
    }, [disabled, setConfirming, currentArgs]);

    const cancelConfirm = useCallback(() => {
        if (!pendingRef.current) setConfirming(false);
    }, [setConfirming]);

    const canSubmit = useCallback(() => !reviewCancelled.current && !pendingRef.current &&
        (reviewedArgs === undefined || reviewedArgs === currentArgs), [reviewedArgs, currentArgs]);

    const handleComplete = useCallback((result?: CommandActionResult) => {
        if (shouldResetConfirmation(result, resetOnComplete)) {
            setConfirming(false);
        }
        onComplete?.(result);
    }, [onComplete, resetOnComplete, setConfirming]);

    if (!confirming) {
        return (
            <Button
                variant={buttonVariant}
                size={buttonSize}
                className={buttonClassName}
                type="button"
                onClick={startConfirm}
                disabled={disabled || pending}
            >
                {label}
            </Button>
        );
    }

    return (
        <div className="flex flex-wrap items-center gap-1">
            <CommandActionButton
                command={command}
                args={args}
                label={confirmLabel}
                classes={classes}
                disabled={disabled || (reviewedArgs !== undefined && reviewedArgs !== currentArgs)}
                canSubmit={canSubmit}
                onPendingChange={updatePending}
                showResultDialog={showResultDialog}
                presentResult={presentResult}
                onStart={onStart}
                onReadback={onReadback}
                onError={onError}
                onComplete={handleComplete}
            />
            <Button
                variant={cancelVariant}
                size={cancelSize}
                className={cancelClassName}
                disabled={pending}
                type="button"
                onClick={cancelConfirm}
            >
                {cancelLabel}
            </Button>
        </div>
    );
}