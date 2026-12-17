import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";

import CmdList from "@/components/cmd/CmdList";
import ContextualNationActionForm from "./ContextualNationActionForm";
import { nationActionLabel, contextName } from "./contextualNationActions";
import BulkTransferForm from "./BulkTransferForm";
import BlockadeFinderForm from "@/pages/war_finder/BlockadeFinderForm";
import { isBulkTransfer } from "./bulkTransferSheet";
import CommandDialogForm from "@/components/cmd/CommandDialogForm";
import {
    COMMAND_BROWSER_DISPLAY_PREFIX,
    COMMAND_BROWSER_PAGE_PATH,
} from "@/components/cmd/commandBrowserNavigation";
import { useCommandLauncher } from "@/components/cmd/CommandLauncherContext";
import {
    isEditableTarget,
    resolveLaunchableCommand,
} from "@/components/cmd/commandLaunchUtils";
import { focusPrimaryCommandTarget, isCommandPopupOpenTarget } from "@/components/cmd/commandKeyboard";
import { useCommandEscapeArming } from "@/components/cmd/useCommandShellKeyboard";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
    DIALOG_CHROME_BUTTON_CLASS_NAME,
    DIALOG_EXPAND_BUTTON_CLASS_NAME,
    preserveDialogChromeFocus,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { CM, type AnyCommandPath, type BaseCommand } from "@/utils/Command";

function buildExpandButton(onClick: () => void, title: string) {
    return (
        <button
            type="button"
            className={DIALOG_EXPAND_BUTTON_CLASS_NAME}
            onMouseDown={preserveDialogChromeFocus}
            onClick={onClick}
            title={title}
            aria-label={title}
        >
            <span aria-hidden="true">⛶</span>
        </button>
    );
}

const COMMAND_BROWSER_PAGE_SEARCH_SELECTOR = '[data-command-browser-search="page"]';

function focusSearchInput(input: HTMLInputElement | null | undefined): boolean {
    if (!input || input.disabled) {
        return false;
    }

    input.focus();
    input.select();
    return document.activeElement === input;
}

function isCommandBrowserPagePath(pathname: string): boolean {
    return pathname === COMMAND_BROWSER_PAGE_PATH || pathname === "/command";
}

function getActiveCommandBrowserPageSearchInput(): HTMLInputElement | null {
    const pageSearchInputs = Array.from(document.querySelectorAll<HTMLInputElement>(COMMAND_BROWSER_PAGE_SEARCH_SELECTOR));

    for (const input of pageSearchInputs) {
        if (input.disabled) {
            continue;
        }

        if (input.matches("[hidden], [aria-hidden='true']") || input.closest("[hidden], [aria-hidden='true'], [inert]")) {
            continue;
        }

        return input;
    }

    return null;
}

export default function CommandLauncher() {
    const location = useLocation();
    const navigate = useNavigate();
    const allCommands = useMemo(() => CM.getCommands(), []);
    const browserDialogRef = useRef<HTMLDivElement | null>(null);
    const commandDialogRef = useRef<HTMLDivElement | null>(null);
    const commandBackButtonRef = useRef<HTMLButtonElement | null>(null);
    const [receiptEditorId, setReceiptEditorId] = useState<string>();
    const {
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
        setBrowserState,
        setCommandOutput,
    } = useCommandLauncher();
    const commandsByPath = useMemo(() => {
        const map = new Map<string, BaseCommand>();
        allCommands.forEach((command) => {
            map.set(command.getPathString(), command);
        });
        return map;
    }, [allCommands]);

    const handleDialogOpenChange = useCallback((open: boolean) => {
        if (!open) {
            closeModal();
        }
    }, [closeModal]);

    const resolveCommandForLaunch = useCallback((input: string) => resolveLaunchableCommand(input, commandsByPath), [commandsByPath]);

    useEffect(() => {
        function handleKeyDown(event: KeyboardEvent): void {
            if (event.defaultPrevented || event.repeat || event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey) {
                return;
            }

            if (isEditableTarget(event.target)) {
                return;
            }

            event.preventDefault();

            if (browserOpen) {
                focusSearchInput(browserDialogRef.current?.querySelector<HTMLInputElement>("input"));
                return;
            }

            if (commandModalState !== null) {
                return;
            }

            if (isCommandBrowserPagePath(location.pathname)) {
                focusSearchInput(getActiveCommandBrowserPageSearchInput());
                return;
            }

            openBrowser({ query: "" });
        }

        function handlePaste(event: ClipboardEvent): void {
            // Embedded editors own their own command paste, including fixed
            // arguments. Do not replace them with an unbound global command.
            if (event.target instanceof HTMLElement && event.target.closest("[data-command-root], [data-command-form-shell]")) return;
            const inBrowserSearch = browserOpen && event.target instanceof HTMLElement
                && event.target.matches('[data-command-browser-search="modal"]');
            if (commandModalState !== null || (browserOpen && !inBrowserSearch)) return;

            if (event.defaultPrevented || (isEditableTarget(event.target) && !inBrowserSearch)) {
                return;
            }

            const pastedText = event.clipboardData?.getData("text") ?? "";
            if (!pastedText.trim() || (inBrowserSearch && !pastedText.trim().startsWith("/"))) {
                return;
            }

            const resolved = resolveCommandForLaunch(pastedText);
            if (!resolved) {
                return;
            }

            event.preventDefault();
            openCommand(resolved.command.getPathString(), resolved.initialValues, inBrowserSearch ? browserState : null);
        }

        window.addEventListener("keydown", handleKeyDown, true);
        window.addEventListener("paste", handlePaste, true);

        return () => {
            window.removeEventListener("keydown", handleKeyDown, true);
            window.removeEventListener("paste", handlePaste, true);
        };
    }, [browserOpen, browserState, commandModalState, location.pathname, openBrowser, openCommand, resolveCommandForLaunch]);

    useEffect(() => {
        if (!commandModalState) setReceiptEditorId(undefined);
    }, [commandModalState]);

    const activeCommand = useMemo(() => {
        if (!commandModalState) {
            return null;
        }
        return commandsByPath.get(commandModalState.path) ?? null;
    }, [commandModalState, commandsByPath]);

    const handleSelectCommand = useCallback((command: BaseCommand) => {
        openCommand(command.getPathString(), {}, browserState);
    }, [browserState, openCommand]);

    const handleReturnToBrowser = useCallback(() => {
        returnToBrowser();
    }, [returnToBrowser]);

    const {
        setRootRef: setCommandChromeEscapeRef,
        escapeHint: commandChromeEscapeHint,
        escapeArmedUntil: commandChromeEscapeArmedUntil,
        clearEscapeArming: clearCommandChromeEscape,
        handleBlurCapture: handleCommandChromeBlurCapture,
        triggerEscapeArmOrBack: triggerCommandChromeEscape,
    } = useCommandEscapeArming({
        onRequestBack: commandModalState?.browserStateSnapshot ? handleReturnToBrowser : closeModal,
        backHint: commandModalState?.browserStateSnapshot ? "Press Esc again to return to the command list" : "Press Esc again to close this command",
        getReturnFocusTarget: () => commandBackButtonRef.current ?? commandDialogRef.current,
    });

    const setCommandDialogRef = useCallback((node: HTMLDivElement | null) => {
        commandDialogRef.current = node;
        setCommandChromeEscapeRef(node);
    }, [setCommandChromeEscapeRef]);

    const handleBrowserOpenAutoFocus = useCallback((event: Event) => {
        event.preventDefault();
        focusSearchInput(browserDialogRef.current?.querySelector<HTMLInputElement>("input"));
    }, []);

    const handleCommandOpenAutoFocus = useCallback((event: Event) => {
        event.preventDefault();
        window.requestAnimationFrame(() => {
            // For project cost, the initially focused multi-select otherwise opens a popup
            // over the known-nation comparison action. Keep the literal editor available.
            if (commandModalState?.path === "project cost") {
                const growthAction = commandDialogRef.current?.querySelector<HTMLButtonElement>("[data-growth-command-action]:not(:disabled)");
                if (growthAction) { growthAction.focus(); return; }
            }
            if (commandModalState?.path === "nation revenue" && commandModalState.initialValues.nations) {
                const run = commandDialogRef.current?.querySelector<HTMLButtonElement>("[data-command-draft] button[aria-keyshortcuts]:not(:disabled)");
                if (run) { run.focus(); return; }
            }
            focusPrimaryCommandTarget(commandDialogRef.current);
        });
    }, [commandModalState?.path, commandModalState?.initialValues.nations]);

    const handleCommandDialogEscapeKeyDown = useCallback((event: Event) => {
        const target = event.target;
        if (!(target instanceof Node)) {
            return;
        }

        const formEscapeOwner = commandDialogRef.current?.querySelector<HTMLElement>("[data-dialog-local-escape='true']");
        if (formEscapeOwner?.contains(target)) {
            return;
        }

        if (isCommandPopupOpenTarget(target)) {
            return;
        }

        event.preventDefault();
        triggerCommandChromeEscape();
    }, [triggerCommandChromeEscape]);

    const handleReturnToBrowserClick = useCallback(() => {
        clearCommandChromeEscape();
        handleReturnToBrowser();
    }, [clearCommandChromeEscape, handleReturnToBrowser]);

    const browserExpand = useMemo(() => buildExpandButton(() => {
        const state = rememberRouteDraft({ kind: "browser", state: browserState });
        dismissModal();
        navigate({ pathname: COMMAND_BROWSER_PAGE_PATH, search: "" }, { state });
    }, "Open commands page"), [browserState, dismissModal, navigate, rememberRouteDraft]);

    const commandExpand = useMemo(() => {
        if (!commandModalState || commandModalState.nationAction || commandModalState.editorId === receiptEditorId) {
            return null;
        }

        return buildExpandButton(() => {
            const state = rememberRouteDraft({ kind: "command", path: commandModalState.path, values: commandOutput });
            dismissModal();
            navigate({ pathname: `/command/${commandModalState.path}`, search: "" }, { state });
        }, `Open /${commandModalState.path} page`);
    }, [commandModalState, commandOutput, dismissModal, navigate, rememberRouteDraft, receiptEditorId]);

    const modalOpen = browserOpen || commandModalState !== null;

    return (
        <Dialog open={modalOpen} onOpenChange={handleDialogOpenChange}>
            {browserOpen && (
                <DialogContent
                    headerActions={browserExpand}
                    onOpenAutoFocus={handleBrowserOpenAutoFocus}
                    onCloseAutoFocus={restoreReturnFocus}
                    aria-describedby={undefined}
                    className="max-w-[min(96vw,760px)] gap-0 overflow-hidden border-border/80 p-0"
                >
                    <div ref={browserDialogRef} className="flex max-h-[88dvh] min-h-112 flex-col bg-background">
                        <DialogHeader className="border-b border-border/70 px-4 pb-2 pt-3 pr-16 text-left">
                            <DialogTitle className="text-base font-semibold">Commands</DialogTitle>
                        </DialogHeader>
                        <div className="min-h-0 px-3 py-2">
                            <CmdList
                                commands={allCommands}
                                prefix={COMMAND_BROWSER_DISPLAY_PREFIX}
                                state={browserState}
                                onStateChange={setBrowserState}
                                onSelectCommand={handleSelectCommand}
                                onRequestClose={closeModal}
                                autoFocusSearch={true}
                                modalMode={true}
                                viewportHeight="min(72vh, calc(100vh - 10.5rem))"
                            />
                        </div>
                    </div>
                </DialogContent>
            )}

            {commandModalState && activeCommand && (
                <DialogContent
                    headerActions={commandExpand}
                    onOpenAutoFocus={handleCommandOpenAutoFocus}
                    onCloseAutoFocus={restoreReturnFocus}
                    onEscapeKeyDown={handleCommandDialogEscapeKeyDown}
                    className={cn("max-w-[min(96vw,960px)] gap-0 overflow-hidden border-border/80 p-0", isBulkTransfer(commandModalState.path) && "sm:max-w-[min(96vw,900px)]", commandModalState.path === "war blockade find" && "sm:max-w-[min(96vw,820px)] max-sm:w-[calc(100vw-1rem)]")}
                >
                    <div ref={setCommandDialogRef} className="flex min-w-0 max-h-[88dvh] flex-col bg-background" onBlurCapture={handleCommandChromeBlurCapture}>
                        <DialogHeader className="border-b border-border/70 px-2 pb-1 pt-1.5 pr-16 text-left">
                            <div className="flex items-start justify-between gap-2">
                                <div className="flex min-w-0 items-start gap-2">
                                    {commandModalState.browserStateSnapshot && (
                                        <button
                                            ref={commandBackButtonRef}
                                            type="button"
                                            className={cn(DIALOG_CHROME_BUTTON_CLASS_NAME, "shrink-0 border-border/70 bg-background text-foreground hover:bg-accent hover:text-accent-foreground")}
                                            onMouseDown={preserveDialogChromeFocus}
                                            onClick={handleReturnToBrowserClick}
                                            title="Return to command list"
                                            aria-label="Return to command list"
                                        >
                                            <ArrowLeft className="h-4 w-4" />
                                        </button>
                                    )}
                                    <div className="min-w-0">
                                        <DialogTitle className="truncate text-base">{commandModalState.nationAction?.kind === "nation" && commandModalState.path === "transfer resources" ? `Send resources to ${commandModalState.nationAction.name}` : commandModalState.nationAction ? `${(commandModalState.path === "who" && ["alliance", "alliances"].includes(commandModalState.nationAction.kind) ? "View alliance report" : nationActionLabel(commandModalState.path)) ?? `/${commandModalState.path}`} · ${contextName(commandModalState.nationAction)}` : commandModalState.path === "build get" ? "City builds" : commandModalState.path === "build assign" ? "Alliance build" : commandModalState.path === "city optimalbuild" ? "Optimize city build" : commandModalState.path === "nation revenue" ? "Revenue & upkeep" : commandModalState.path === "war blockade find" ? "Help blockaded allies" : `/${commandModalState.path}`}</DialogTitle>
                                        <DialogDescription className={commandModalState.nationAction ? "sr-only" : "mt-0.5 text-xs"}>
                                            {commandModalState.nationAction ? `/${commandModalState.path}` : commandModalState.path === "build get" || commandModalState.path === "build assign" || commandModalState.path === "city optimalbuild" || commandModalState.path === "nation revenue" ? null : commandModalState.path === "war blockade find" ? null : activeCommand.getDescShort()}
                                        </DialogDescription>
                                    </div>
                                </div>
                            </div>
                        </DialogHeader>
                        <div key={commandModalState.editorId} className="flex min-h-0 min-w-0 flex-1 overflow-hidden px-3 py-2">
                            {commandModalState.nationAction ? <ContextualNationActionForm path={commandModalState.path} context={commandModalState.nationAction}
                                initialValues={commandModalState.initialValues} onOutputChange={setCommandOutput}
                                onRequestBack={closeModal} backHint="Press Esc again to close this command"
                                shellHint={commandChromeEscapeArmedUntil != null ? commandChromeEscapeHint : null} /> : isBulkTransfer(commandModalState.path) ? <BulkTransferForm
                                initialValues={commandModalState.initialValues} onOutputChange={setCommandOutput}
                                onReceiptSession={() => setReceiptEditorId(commandModalState.editorId)}
                                onRequestBack={commandModalState.browserStateSnapshot ? handleReturnToBrowser : closeModal}
                                backHint={commandModalState.browserStateSnapshot ? "Press Esc again to return to the command list" : "Press Esc again to close this command"}
                                shellHint={commandChromeEscapeArmedUntil != null ? commandChromeEscapeHint : null} /> : commandModalState.path === "war blockade find" ? <BlockadeFinderForm
                                initialValues={commandModalState.initialValues} onOutputChange={setCommandOutput}
                                onRequestBack={commandModalState.browserStateSnapshot ? handleReturnToBrowser : closeModal}
                                backHint={commandModalState.browserStateSnapshot ? "Press Esc again to return to the command list" : "Press Esc again to close this command"}
                                shellHint={commandChromeEscapeArmedUntil != null ? commandChromeEscapeHint : null} /> : <CommandDialogForm
                                commandPath={commandModalState.path.split(" ") as AnyCommandPath}
                                initialValues={commandModalState.initialValues}
                                onOutputChange={setCommandOutput}
                                showCommandTitle={false}
                                autoFocusFirstField={commandModalState.path !== "project cost" && !(commandModalState.path === "nation revenue" && commandModalState.initialValues.nations)}
                                actionsLayout="sticky"
                                onRequestBack={commandModalState.browserStateSnapshot ? handleReturnToBrowser : closeModal}
                                backHint={commandModalState.browserStateSnapshot ? "Press Esc again to return to the command list" : "Press Esc again to close this command"}
                                shellHint={commandChromeEscapeArmedUntil != null ? commandChromeEscapeHint : null}
                            />}
                        </div>
                    </div>
                </DialogContent>
            )}
        </Dialog>
    );
}
