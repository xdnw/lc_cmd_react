import CommandActionButton from "@/components/cmd/CommandActionButton";
import CommandComponent, { type CommandComponentHandle, type CommandArgumentInputRenderer } from "@/components/cmd/CommandComponent";
import { CommandEditorActions } from "@/components/cmd/CommandStringPreview";
import { normalizeArgInitialValue } from "@/components/cmd/argInitialValueNormalization";
import { getCommandSubmitShortcutLabel } from "@/components/cmd/commandKeyboard";
import { useCommandArgumentJump } from "@/components/cmd/useCommandArgumentJump";
import { useCommandShellKeyboard } from "@/components/cmd/useCommandShellKeyboard";
import type { CommandInputDisplayMode } from "@/components/cmd/field/fieldTypes";
import { DIALOG_LOCAL_ESCAPE_ATTR } from "@/components/ui/dialog";
import { cn, deepEqual } from "@/lib/utils";
import { COMMANDS } from "@/lib/commands";
import { CM, type Argument, type AnyCommandPath, type CommandArguments } from "@/utils/Command";
import { createCommandStoreWithDef } from "@/utils/StateUtil";
import { formatCommandString } from "@/utils/CommandParser";
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { useStoreWithEqualityFn } from "zustand/traditional";

type CommandDialogArgs<P extends AnyCommandPath> = Partial<CommandArguments<typeof COMMANDS.commands, P>>;

export type CommandDialogFormProps<P extends AnyCommandPath> = {
    commandPath: P;
    initialValues: Record<string, string>;
    description?: string;
    runLabel?: string;
    confirmLabel?: string;
    readbackAllResults?: boolean;
    /** Keep the executor and reviewed draft mounted while the result owns attention. */
    hideDraft?: boolean;
    onDecisionComplete?: React.ComponentProps<typeof CommandActionButton>["onDecisionComplete"];
    resultActions?: ReactNode;
    displayMode?: CommandInputDisplayMode;
    showResultDialog?: boolean;
    onReadback?: React.ComponentProps<typeof CommandActionButton>["onReadback"];
    onStart?: (values: Record<string, string | string[]>) => void;
    onPendingChange?: (pending: boolean) => void;
    runDisabled?: boolean;
    filterArguments?: (arg: Argument) => boolean;
    renderArgumentInput?: CommandArgumentInputRenderer;
    visibleOptionalArguments?: readonly string[];
    draftError?: (values: Record<string, string | string[]>) => string | undefined;
    reviewBlock?: React.ComponentProps<typeof CommandActionButton>["reviewBlock"];
    renderDecisionBody?: React.ComponentProps<typeof CommandActionButton>["renderDecisionBody"];
    onOutputChange?: (output: Record<string, string | string[]>) => void;
    showCommandTitle?: boolean;
    autoFocusFirstField?: boolean;
    actionsLayout?: "flow" | "sticky";
    onRequestBack?: () => void;
    backHint?: string;
    shellHint?: string | null;
    leadingFields?: CommandDialogFormProps<P>["children"];
    children?: (ctx: {
        output: Record<string, string | string[]>;
        setOutput: (key: string, value: string) => void;
    }) => ReactNode;
    extraActions?: ReactNode;
};

type CommandStoreShape = {
    output: Record<string, string | string[]>;
    setOutput: (key: string, value: string) => void;
};

const selectOutput = (state: CommandStoreShape) => state.output;

const CommandDialogFields = memo(function CommandDialogFields<P extends AnyCommandPath>({
    commandPath,
    initialValues,
    description,
    displayMode,
    showCommandTitle,
    autoFocusFirstField,
    children,
    setOutput,
    commandRef,
    jumpSearchMatches,
    jumpSearchActiveArg,
    filterArguments,
    renderArgumentInput,
    visibleOptionalArguments,
}: {
    commandPath: P;
    initialValues: Record<string, string>;
    description?: string;
    displayMode?: CommandInputDisplayMode;
    showCommandTitle?: boolean;
    autoFocusFirstField?: boolean;
    children?: CommandDialogFormProps<P>["children"];
    setOutput: (key: string, value: string) => void;
    commandRef?: RefObject<CommandComponentHandle | null>;
    jumpSearchMatches?: readonly string[];
    jumpSearchActiveArg?: string | null;
    filterArguments?: (arg: Argument) => boolean;
    renderArgumentInput?: CommandArgumentInputRenderer;
    visibleOptionalArguments?: readonly string[];
}) {
    const command = useMemo(() => CM.get(commandPath), [commandPath]);
    const alwaysShowArgument = useCallback(() => true, []);

    return (
        <>
            {description && <p className="text-sm text-muted-foreground">{description}</p>}
            {children ? (
                <div className="min-w-0 rounded-md border border-border/40 p-2">
                    {children({ output: initialValues, setOutput })}
                </div>
            ) : (
                <CommandComponent
                    ref={commandRef}
                    command={command}
                    filterArguments={filterArguments ?? alwaysShowArgument}
                    renderArgumentInput={renderArgumentInput}
                    visibleOptionalArguments={visibleOptionalArguments}
                    initialValues={initialValues}
                    setOutput={setOutput}
                    displayMode={displayMode}
                    compactExecution={displayMode == null}
                    showTitle={showCommandTitle}
                    autoFocusFirstField={autoFocusFirstField}
                    jumpSearchMatches={jumpSearchMatches}
                    jumpSearchActiveArg={jumpSearchActiveArg}
                />
            )}
        </>
    );
});

function CommandDialogChildrenOutput<P extends AnyCommandPath>({
    commandStore,
    children,
    setOutput,
}: {
    commandStore: ReturnType<typeof createCommandStoreWithDef>;
    children: NonNullable<CommandDialogFormProps<P>["children"]>;
    setOutput: (key: string, value: string) => void;
}) {
    const output = useStoreWithEqualityFn(commandStore, selectOutput, deepEqual);
    return <>{children({ output, setOutput })}</>;
}

function CommandDialogActions<P extends AnyCommandPath>({
    commandStore,
    commandPath,
    commandPathString,
    runLabel,
    confirmLabel,
    readbackAllResults,
    onDecisionComplete,
    runDisabled,
    inlineResultTarget,
    showResultDialog,
    onReadback,
    onStart,
    onPendingChange,
    actionsLayout,
    extraActions,
    submitButtonRef,
    submitShortcutLabel,
    escapeHint,
    draftError,
    reviewBlock,
    renderDecisionBody,
}: {
    commandStore: ReturnType<typeof createCommandStoreWithDef>;
    commandPath: P;
    commandPathString: string;
    runLabel?: string;
    confirmLabel?: string;
    readbackAllResults?: boolean;
    onDecisionComplete?: CommandDialogFormProps<P>["onDecisionComplete"];
    runDisabled?: boolean;
    inlineResultTarget: HTMLElement | null;
    showResultDialog: boolean;
    onReadback?: React.ComponentProps<typeof CommandActionButton>["onReadback"];
    onStart?: (values: Record<string, string | string[]>) => void;
    onPendingChange?: (pending: boolean) => void;
    actionsLayout: "flow" | "sticky";
    extraActions?: ReactNode;
    submitButtonRef?: RefObject<HTMLButtonElement | null>;
    submitShortcutLabel: string;
    escapeHint?: string | null;
    draftError?: CommandDialogFormProps<P>["draftError"];
    reviewBlock?: CommandDialogFormProps<P>["reviewBlock"];
    renderDecisionBody?: CommandDialogFormProps<P>["renderDecisionBody"];
}) {
    const output = useStoreWithEqualityFn(commandStore, selectOutput, deepEqual);
    const error = draftError?.(output);
    const commandString = useMemo(() => formatCommandString(commandPathString, output), [commandPathString, output]);
    const getCommandText = useCallback(() => formatCommandString(commandPathString, commandStore.getState().output), [commandPathString, commandStore]);

    return (
        <CommandEditorActions
            text={commandString}
            getText={getCommandText}
            shortcutLabel={submitShortcutLabel}
            hint={escapeHint}
            className={cn(actionsLayout === "sticky" && "sticky bottom-0 z-20 bg-background [&:has(details[open])]:static")}
        >
            {error && <span className="text-xs text-muted-foreground">{error}</span>}
            <CommandActionButton
                buttonRef={submitButtonRef}
                command={commandPath}
                args={output as CommandDialogArgs<P>}
                label={runLabel ?? "Run"}
                confirmLabel={confirmLabel}
                readbackAllResults={readbackAllResults}
                onDecisionComplete={onDecisionComplete}
                shortcutLabel={submitShortcutLabel}
                classes="!ms-0 [@media(pointer:coarse)]:h-10"
                disabled={runDisabled || Boolean(error)}
                reviewBlock={reviewBlock}
                renderDecisionBody={renderDecisionBody}
                showResultDialog={showResultDialog}
                inlineResultTarget={inlineResultTarget}
                onReadback={onReadback}
                onStart={onStart ? () => onStart(output) : undefined}
                onPendingChange={onPendingChange}
            />
            {extraActions}
        </CommandEditorActions>
    );
}

export default function CommandDialogForm<P extends AnyCommandPath>({
    commandPath,
    initialValues,
    description,
    runLabel,
    confirmLabel,
    readbackAllResults,
    hideDraft = false,
    onDecisionComplete,
    resultActions,
    displayMode,
    showResultDialog = false,
    onReadback,
    onStart,
    onPendingChange,
    runDisabled = false,
    filterArguments,
    renderArgumentInput,
    visibleOptionalArguments,
    draftError,
    reviewBlock,
    renderDecisionBody,
    onOutputChange,
    showCommandTitle = true,
    autoFocusFirstField = false,
    actionsLayout = "flow",
    onRequestBack,
    backHint,
    shellHint,
    children,
    leadingFields,
    extraActions,
}: CommandDialogFormProps<P>) {
    const submitButtonRef = useRef<HTMLButtonElement | null>(null);
    const draftRef = useRef<HTMLDivElement | null>(null);
    const [resultTarget, setResultTarget] = useState<HTMLDivElement | null>(null);
    const neutralCommitRef = useRef<((query: string) => void) | null>(null);
    const command = useMemo(() => CM.get(commandPath), [commandPath]);
    const normalizedInitialValues = useMemo(() => {
        const argsByName = new Map(command.getArguments().map((arg) => [arg.name, arg]));

        return Object.entries(initialValues).reduce<Record<string, string>>((accumulator, [key, value]) => {
            const arg = argsByName.get(key);
            const normalizedValue = arg
                ? normalizeArgInitialValue(arg.getTypeBreakdown(), value, { isOptional: arg.arg.optional })
                : value;

            if (normalizedValue) {
                accumulator[key] = normalizedValue;
            }

            return accumulator;
        }, {});
    }, [command, initialValues]);
    const [commandStore] = useState(() => createCommandStoreWithDef(normalizedInitialValues));
    const setOutput = commandStore.getState().setOutput;
    const output = useStoreWithEqualityFn(commandStore, selectOutput, deepEqual);
    const commandPathString = useMemo(() => commandPath.join(" "), [commandPath]);
    const submitShortcutLabel = useMemo(() => getCommandSubmitShortcutLabel(), []);
    const jumpEnabled = !children && !hideDraft;
    const { rootRef, escapeHint, neutralQuery, clearEscapeState, handleBlurCapture, handleMouseDownCapture, handleKeyDownCapture } = useCommandShellKeyboard({
        onSubmit: () => {
            const button = submitButtonRef.current;
            const draft = draftRef.current;
            if (!draft || getComputedStyle(draft).display !== "none") button?.click();
        },
        onRequestBack,
        backHint,
        onNeutralCommit: (query) => {
            neutralCommitRef.current?.(query);
        },
    });

    const jumpState = useCommandArgumentJump({
        neutralQuery,
        clearShellState: clearEscapeState,
        enabled: jumpEnabled,
    });

    useEffect(() => {
        neutralCommitRef.current = jumpState.commitJump;
    }, [jumpState.commitJump]);

    useEffect(() => {
        onOutputChange?.(output);
    }, [onOutputChange, output]);

    const shellEscapeProps = onRequestBack
        ? { [DIALOG_LOCAL_ESCAPE_ATTR]: "true" as const }
        : {};

    return (
        <div
            ref={rootRef}
            data-command-form-shell="true"
            {...shellEscapeProps}
            tabIndex={-1}
            className="flex min-h-0 min-w-0 flex-1 flex-col gap-2 text-foreground"
            onMouseDownCapture={handleMouseDownCapture}
            onBlurCapture={handleBlurCapture}
            onKeyDownCapture={handleKeyDownCapture}
        >
            <div className="min-h-0 min-w-0 flex-1 overflow-auto pr-0.5">
                <div className="space-y-2" data-command-form-content>
                    <div ref={draftRef} className={cn("space-y-2", hideDraft && "hidden")} data-command-draft>
                    {leadingFields && <CommandDialogChildrenOutput commandStore={commandStore} children={leadingFields} setOutput={setOutput} />}
                    {children ? (
                        <>
                            {description && <p className="text-sm text-muted-foreground">{description}</p>}
                            <div className="rounded-md border border-border/40 p-2">
                                <CommandDialogChildrenOutput
                                    commandStore={commandStore}
                                    children={children}
                                    setOutput={setOutput}
                                />
                            </div>
                        </>
                    ) : (
                        <CommandDialogFields
                            commandPath={commandPath}
                            initialValues={normalizedInitialValues}
                            description={description}
                            displayMode={displayMode}
                            showCommandTitle={showCommandTitle}
                            autoFocusFirstField={autoFocusFirstField}
                            setOutput={setOutput}
                            commandRef={jumpState.commandRef}
                            jumpSearchMatches={jumpState.jumpMatches}
                            jumpSearchActiveArg={jumpState.jumpActiveArgName}
                            filterArguments={filterArguments}
                            renderArgumentInput={renderArgumentInput}
                            visibleOptionalArguments={visibleOptionalArguments}
                        />
                    )}
                    <CommandDialogActions
                        commandStore={commandStore}
                        commandPath={commandPath}
                        commandPathString={commandPathString}
                        runLabel={runLabel}
                        confirmLabel={confirmLabel}
                        readbackAllResults={readbackAllResults}
                        onDecisionComplete={onDecisionComplete}
                        runDisabled={runDisabled}
                        draftError={draftError}
                        reviewBlock={reviewBlock}
                        renderDecisionBody={renderDecisionBody}
                        showResultDialog={showResultDialog}
                        inlineResultTarget={resultTarget}
                        onReadback={onReadback}
                        onStart={onStart}
                        onPendingChange={onPendingChange}
                        actionsLayout={actionsLayout}
                        extraActions={extraActions}
                        submitButtonRef={submitButtonRef}
                        submitShortcutLabel={submitShortcutLabel}
                        escapeHint={jumpState.jumpHint ?? escapeHint ?? shellHint}
                    />
                    </div>
                    {!showResultDialog && <div ref={setResultTarget} data-command-result className="empty:hidden" />}
                    {hideDraft && resultActions}
                </div>
            </div>
        </div>
    );
}
