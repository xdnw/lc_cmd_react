import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

import { assignmentMailDispatchError } from "./assignmentMailReview";
import { UNPACKR } from "@/lib/msgpack";
import type { ShowDialogFn } from "@/lib/dialog";
import { DiscordEmbed, Embed } from "@/components/ui/MarkupRenderer";
import { getCommandAndBehavior } from "@/utils/Command";
import { Button } from "@/components/ui/button";
import { BlockCopyButton } from "@/components/ui/block-copy-button";
import { bankRemovalScope } from "./bankAlerts";
import { matchedTransferFrames, readBulkTransferResults } from "./bulkTransferResult";
import { getScopeGeneration, isScopeTransitioning, subscribeScopeChange, useScopeGeneration } from "@/lib/sessionScope";

export type CommandMessage = { [key: string]: string | object | number | boolean | null | undefined };
type Msg = CommandMessage;

export type CommandResponseStatus = "success" | "output" | "error" | "action" | "unknown";

export type CommandActionResult = {
    status: CommandResponseStatus;
    message?: string;
    raw: CommandMessage;
    messages: CommandMessage[];
    interruption?: string;
};

export function getCommandResponseStatus(json: CommandMessage): CommandResponseStatus {
    if (json.error != null || json.success === false) return "error";
    if (typeof json.action === "string" || hasButtons(json)) return "action";
    return json.success === true ? "success" : "output";
}

export function getCommandResponseSummary(json: CommandMessage): string | undefined {
    if (json.error != null) {
        if (typeof json.error === "string") return json.error;
        return json.title as string | undefined;
    }
    if (typeof json.content === "string") return json.content;
    if (typeof json.action === "string") return json.action;
    if (typeof json.title === "string") return json.title;
    return undefined;
}

export function normalizeCommandActionResult(raw: CommandMessage): CommandActionResult {
    return {
        status: getCommandResponseStatus(raw),
        message: getCommandResponseSummary(raw),
        raw,
        messages: [raw],
    };
}

function hasButtons(json: Msg): boolean {
    return Array.isArray(json.buttons) && json.buttons.some(button => typeof button?.cmd === "string");
}
// Locutus confirmation() emits a DELETE_MESSAGE JSON button with a true
// argument (normally force, sometimes a command-specific parameter). A
// blank cancel is also a decision. Ordinary navigation/action buttons are
// not themselves evidence that a mutation is waiting for approval.
function hasDecisionButton(json: Msg): boolean {
    if (!Array.isArray(json.buttons)) return false;
    return json.buttons.some(button => {
        const cmd: unknown = button?.cmd;
        if (typeof cmd !== "string") return false;
        if (!cmd.trim()) return true;
        if (!cmd.startsWith("{")) return false;
        try {
            const args = getCommandAndBehavior(cmd).args;
            return Object.values(args).some(value => value === "true");
        } catch { return false; }
    });
}
export function shouldReadback(result?: CommandActionResult): boolean {
    if (!result || result.status === "action") return false;
    // An explicit failure after some output may follow partial changes. A
    // single rejection (including local preflight) need not refresh.
    return result.status !== "error" || Boolean(result.interruption) ||
        result.messages.some(message => getCommandResponseStatus(message) !== "error");
}
function summarize(messages: Msg[], interruption?: string): CommandActionResult {
    const failed = messages.find(json => getCommandResponseStatus(json) === "error");
    const action = messages.find(hasDecisionButton);
    const raw = failed ?? action ?? messages[messages.length - 1] ?? {};
    const status = failed ? "error" : interruption || !messages.length || messages.every(isWaitPlaceholder) ? "unknown" : action ? "action" :
        messages.some(json => json.success === true) ? "success" : "output";
    return { status, raw, messages, interruption, message: interruption ?? (status !== "unknown" ? getCommandResponseSummary(raw) :
        "No response. Check for changes before retrying.") };
}
const inFlight = new Set<string>();
const validScope = (generation: number) => generation === getScopeGeneration() && !isScopeTransitioning();
export function runCommand({
    command,
    values,
    onResponse,
    onDone,
    generation = getScopeGeneration(),
    reviewFrame,
}: {
    command: string;
    values: { [key: string]: string | string[] };
    onResponse: (json: Msg) => void;
    onDone: (result: CommandActionResult) => void;
    generation?: number;
    reviewFrame?: Msg;
}) {
    const controller = new AbortController();
    const scopeValid = () => validScope(generation);
    const key = JSON.stringify([generation, command, Object.entries(values).sort(([a], [b]) => a.localeCompare(b))]);
    const messages: Msg[] = [];
    const abort = () => controller.abort();
    if (!scopeValid()) return { abort };
    const reject = (content: string) => {
        const raw = { content, success: false };
        onResponse(raw);
        onDone(summarize([raw]));
        return { abort };
    };
    if (inFlight.has(key)) return reject("This command is already running.");

    // Locutus's SSE route is GET-only and logs all arguments. Do not submit
    // actual credential fields through it; a confirmation token is not a
    // credential (e.g. conflict detect-start) and must remain usable.
    const credentialArgs = new Set(["apikey", "apikeys", "verifiedbotkey", "password"]);
    if (Object.entries(values).some(([name, value]) =>
        credentialArgs.has(name.replace(/[_-]/g, "").toLowerCase())
        && (Array.isArray(value) ? value.some(Boolean) : Boolean(value))
    )) {
        return reject("Credentials cannot safely be sent here. Use Discord.");
    }

    const assignmentError = assignmentMailDispatchError(command, values, reviewFrame);
    if (assignmentError) return reject(assignmentError);

    const emit = (json: Msg) => {
        if (scopeValid() && !controller.signal.aborted) { messages.push(json); onResponse(json); }
    };
    inFlight.add(key);
    const unsubscribe = subscribeScopeChange(() => {
        if (!scopeValid()) abort();
    });
    let finished = false;
    const done = (interruption?: string) => {
        if (finished) return;
        finished = true;
        unsubscribe();
        inFlight.delete(key);
        if (scopeValid()) onDone(summarize(messages, interruption));
    };
    const url = new URL(`${process.env.BACKEND_URL}sse/${command}`);
    for (const [key, value] of Object.entries(values)) {
        if (Array.isArray(value)) value.forEach((item) => url.searchParams.append(key, item));
        else url.searchParams.append(key, value);
    }

    (async () => {
        const res = await fetch(url.toString(), {
            method: "GET",
            credentials: "include",
            signal: controller.signal,
            headers: { Accept: "application/x-msgpack" },
        });

        if (!res.ok || !res.body) {
            done("No response. Check for changes before retrying.");
            return;
        }

        const reader = res.body.getReader();
        let buf = new Uint8Array(64 * 1024);
        let view = new DataView(buf.buffer);
        let readOffset = 0;
        let writeOffset = 0;

        let interruption: string | undefined;
        try {
            while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                if (!value?.length) continue;

                if (buf.length - writeOffset < value.length) {
                    if (readOffset > 0) {
                        buf.copyWithin(0, readOffset, writeOffset);
                        writeOffset -= readOffset;
                        readOffset = 0;
                    }
                    if (buf.length - writeOffset < value.length) {
                        const bigger = new Uint8Array(Math.max(buf.length * 2, writeOffset + value.length));
                        bigger.set(buf.subarray(0, writeOffset));
                        buf = bigger;
                        view = new DataView(buf.buffer);
                    }
                }

                buf.set(value, writeOffset);
                writeOffset += value.length;

                while (writeOffset - readOffset >= 4) {
                    const len = view.getUint32(readOffset, false);
                    if (len === 0 || len > 50 * 1024 * 1024) {
                        throw new Error(`Frame too large: ${len} bytes`);
                    }
                    if (writeOffset - readOffset < 4 + len) {
                        break;
                    }

                    const payload = buf.subarray(readOffset + 4, readOffset + 4 + len);
                    const decoded: unknown = UNPACKR.decode(payload);
                    if (!decoded || typeof decoded !== "object" || Array.isArray(decoded)) throw new Error("Invalid command response");
                    emit(decoded as Msg);
                    readOffset += 4 + len;
                }

                if (readOffset === writeOffset) {
                    readOffset = 0;
                    writeOffset = 0;
                }
            }
            if (readOffset !== writeOffset) throw new Error("Incomplete command response");
        } catch {
            interruption = "Response interrupted. Check for changes before retrying.";
        } finally {
            try {
                await reader.cancel();
            } catch {
                // Ignore cancellation errors when the stream is already closed.
            }
            done(interruption);
        }
    })().catch(() => {
        done("Response interrupted. Check for changes before retrying.");
    });

    return { abort };
}


type Request = { command: string; values: Record<string, string | string[]>; reviewFrame?: Msg };
export function useCommandExecution({
    command, values, onStart, onResult, onComplete,
}: Request & {
    onStart?: () => void;
    onResult?: (result: CommandActionResult) => void;
    onComplete?: (result: CommandActionResult) => void;
}) {
    const generation = useScopeGeneration();
    const pending = useRef(false);
    const [isPending, setIsPending] = useState(false);
    const [messages, setMessages] = useState<Msg[]>([]);
    const [latestResult, setLatestResult] = useState<CommandActionResult>();
    const [runId, setRunId] = useState(0);
    const lastGeneration = useRef(generation);
    useEffect(() => {
        if (lastGeneration.current === generation) return;
        lastGeneration.current = generation;
        // The old completion is deliberately suppressed by runCommand. Release
        // the local pending latch and retire old responses, not the input draft.
        pending.current = false;
        setIsPending(false);
        setMessages([]);
        setLatestResult(undefined);
        setRunId(id => id + 1);
    }, [generation]);
    const clear = useCallback(() => {
        if (pending.current) return;
        setLatestResult(undefined);
        setMessages([]);
        setRunId(id => id + 1);
    }, []);
    const runRequest = useCallback((request?: Request) => {
        if (pending.current || !validScope(generation)) return;
        pending.current = true;
        setIsPending(true);
        setMessages([]);
        setLatestResult(undefined);
        setRunId(id => id + 1);
        onStart?.();
        runCommand({
            ...(request ?? { command, values }), generation,
            onResponse: raw => setMessages(current => [...current, raw]),
            onDone: result => {
                pending.current = false;
                setIsPending(false);
                setLatestResult(result);
                onResult?.(result);
                onComplete?.(result);
            },
        });
    }, [command, values, generation, onStart, onResult, onComplete]);
    const run = useCallback(() => runRequest(), [runRequest]);
    return { run, runRequest, clear, isPending, messages, latestResult, runId, generation };
}

// Presentation only. Never derive execution/settlement from the text.
// PageHandler can echo the exact body of a confirmation as its final
// success:true string. Keep the richer original frame (including files).
function textOnly(json: Msg): boolean {
    return typeof json.content === "string" &&
        Object.keys(json).every(key => ["id", "timestamp", "content", "success"].includes(key));
}
export function isWaitPlaceholder(json: Msg): boolean {
    return textOnly(json) && json.success === undefined && json.content === "Please wait...";
}
function visibleBatch(batch: Msg[], pending: boolean): Msg[] {
    const reviewBodies = new Set<string>();
    let lastOutput = -1;
    for (let i = 0; i < batch.length; i++) if (!isWaitPlaceholder(batch[i])) lastOutput = i;
    return batch.filter((json, index) => {
        if (isWaitPlaceholder(json) && (!pending || index < lastOutput)) return false;
        if (hasDecisionButton(json)) {
            const { embeds, embed } = json as unknown as DiscordEmbed;
            for (const entry of [...(embeds ?? []), ...(embed ? [embed] : [])]) {
                if (entry.description) reviewBodies.add(entry.description.trim());
            }
        }
        return !(json.success === true && textOnly(json) && reviewBodies.has((json.content as string).trim()));
    });
}

type FrameDisposition = {
    hidden?: boolean;
    reviewed?: boolean;
    disabled?: string[];
    removed?: string[];
};
const ALL_COMMANDS = "*";

function bankRemovalFromButton(cmd: string) {
    try {
        const parsed = getCommandAndBehavior(cmd);
        const scope = bankRemovalScope(parsed.command, parsed.args);
        return scope ? { scope, subject: parsed.args.nation_or_alliances } : null;
    } catch { return null; }
}

function matchingBankRemoval(frame: Msg, subject: string, all: boolean) {
    return Array.isArray(frame.buttons) && frame.buttons.some(button => {
        if (typeof button?.cmd !== "string") return false;
        const removal = bankRemovalFromButton(button.cmd);
        return removal !== null && (all || removal.subject === subject);
    });
}

export function RenderResponse({
    jsonArr, showDialog, pending = false, result, onComplete, generation: issuedGeneration, onPendingChange, commandsDisabled = false, renderDecisionBody, reviewedCommand,
}: {
    jsonArr: Msg[];
    showDialog: ShowDialogFn;
    pending?: boolean;
    result?: CommandActionResult;
    onComplete?: (result: CommandActionResult) => void;
    generation?: number;
    onPendingChange?: (pending: boolean) => void;
    commandsDisabled?: boolean;
    /** Opt-in: retain the exact submitted draft below the completed decision result. */
    reviewedCommand?: string;
    /** Format the review body without replacing the server-issued decision controls. */
    renderDecisionBody?: (message: CommandMessage) => ReactNode | undefined;
}) {
    const [generation] = useState(() => issuedGeneration ?? getScopeGeneration());
    const [additional, setAdditional] = useState<CommandActionResult[]>([]);
    const [frameStates, setFrameStates] = useState<Map<Msg, FrameDisposition>>(() => new Map());
    const frameStatesRef = useRef(frameStates);
    const updateFrames = (entries: [Msg, FrameDisposition][]) => {
        const next = new Map(frameStatesRef.current);
        for (const [frame, change] of entries) next.set(frame, { ...next.get(frame), ...change });
        frameStatesRef.current = next; // fence a second click before React commits
        setFrameStates(next);
    };
    const [feedback, setFeedback] = useState<string>();
    const [armedBankRemoval, setArmedBankRemoval] = useState<{ frame: Msg; cmd: string } | null>(null);
    const alertRef = useRef<HTMLDivElement>(null);
    const selected = useRef<{ frame: Msg; cmd: string; behavior: string } | null>(null);
    const { runRequest, isPending, messages } = useCommandExecution({
        command: "", values: {},
        onComplete: completed => {
            const choice = selected.current;
            const clean = completed.status !== "error" && completed.status !== "unknown";
            const changes: [Msg, FrameDisposition][] = [];
            if (!clean) {
                for (const frame of completed.messages) changes.push([frame, { disabled: [ALL_COMMANDS] }]);
            }
            if (choice) {
                const { frame, behavior, cmd } = choice;
                const previous = frameStatesRef.current.get(frame);
                const bankRemoval = bankRemovalFromButton(cmd);
                if (reviewedCommand && hasDecisionButton(frame)) {
                    changes.push([frame, { reviewed: true, removed: [ALL_COMMANDS] }]);
                } else if (clean && bankRemoval) {
                    // Bank unsubscribe removes the subject (or all subjects).
                    for (const candidate of [...jsonArr, ...additional.flatMap(batch => batch.messages)]) {
                        if (matchingBankRemoval(candidate, bankRemoval.subject, bankRemoval.scope === "all")) changes.push([candidate, { hidden: true }]);
                    }
                } else if (clean && behavior === "DELETE_MESSAGE") {
                    changes.push([frame, hasDecisionButton(frame)
                        ? { reviewed: true, removed: [ALL_COMMANDS] } : { hidden: true }]);
                } else if (behavior === "DELETE_BUTTONS" || behavior === "DELETE_MESSAGE") {
                    changes.push([frame, clean ? { removed: [ALL_COMMANDS] } : { disabled: [ALL_COMMANDS] }]);
                } else if (clean && behavior === "DELETE_PRESSED_BUTTON") {
                    changes.push([frame, { removed: [...(previous?.removed ?? []), cmd] }]);
                } else if (!clean) {
                    changes.push([frame, { disabled: [...(previous?.disabled ?? []), cmd] }]);
                }
            }
            updateFrames(changes);
            selected.current = null;
            onPendingChange?.(false);
            setAdditional(previous => [...previous, completed]);
            setFeedback(completed.interruption ?? (completed.status === "unknown" ? completed.message : undefined));
            onComplete?.(completed);
        },
    });

    const batches = [jsonArr, ...additional.map(batch => batch.messages), ...(isPending ? [messages] : [])];
    const allFrames = batches.flat();
    const processedControls = useRef(new Set<Msg>());
    useEffect(() => {
        if (!validScope(generation)) return;
        // Redirects belong to completed responses, never a truncated or failed
        // response. deleteByIds is a presentation update and may stream.
        const completedBatches = [
            ...(!pending && result?.status !== "error" && result?.status !== "unknown" ? [jsonArr] : []),
            ...additional.filter(batch => batch.status !== "error" && batch.status !== "unknown").map(batch => batch.messages),
        ];
        for (const json of completedBatches.flat()) {
            if (processedControls.current.has(json) || typeof json.action !== "string") continue;
            processedControls.current.add(json);
            if (json.action === "redirect" && typeof json.value === "string") {
                window.location.href = json.value;
            } else if (json.action !== "deleteByIds") {
                setFeedback("This action isn’t available on the web.");
            }
        }
    }, [jsonArr, pending, result, additional, generation]);

    // Keep an unresolved earlier follow-on visible even if the user inspects
    // another result; that later request cannot resolve the previous mutation.
    const earlierWarning = additional.reduce<string | undefined>((last, batch) =>
        batch.interruption ?? (batch.status === "unknown" ? batch.message : undefined) ?? last, undefined);
    const warning = feedback ?? earlierWarning ?? result?.interruption ?? (result?.status === "unknown" ? result.message : undefined);
    useEffect(() => {
        if (warning) alertRef.current?.scrollIntoView?.({ block: "nearest" });
    }, [warning]);
    const deletedIds = new Set(allFrames.flatMap(json => json.action === "deleteByIds" && Array.isArray(json.value) ? json.value : []));
    const disabled = commandsDisabled || pending || isPending || !validScope(generation) || result?.status === "unknown" || result?.status === "error";
    const submit = (frame: Msg, cmd: string, confirmAll = false) => {
        const state = frameStatesRef.current.get(frame);
        const blocked = [...(state?.disabled ?? []), ...(state?.removed ?? [])];
        if (disabled || selected.current || state?.hidden || state?.reviewed || blocked.includes(ALL_COMMANDS) ||
            blocked.includes(cmd) || !validScope(generation)) return;
        if (!cmd.trim()) { // Locutus's cancelButton() is a blank command.
            updateFrames([[frame, { hidden: true }]]);
            return;
        }
        try {
            const parsed = getCommandAndBehavior(cmd);
            if (!parsed.behavior || typeof parsed.command !== "string" || !parsed.command.trim() ||
                (Object.values(parsed.args) as unknown[]).some(value => typeof value !== "string" &&
                    !(Array.isArray(value) && value.every((item: unknown) => typeof item === "string")))) throw new Error("Unsupported button");
            if (bankRemovalScope(parsed.command, parsed.args) === "all" && !confirmAll) {
                setArmedBankRemoval({ frame, cmd });
                return;
            }
            setArmedBankRemoval(null);
            selected.current = { frame, cmd, behavior: parsed.behavior };
            setFeedback(undefined);
            onPendingChange?.(true);
            runRequest({ command: parsed.command, values: parsed.args, reviewFrame: frame });
        } catch {
            setFeedback("This action isn’t available on the web. Use Discord.");
        }
    };
    if (!validScope(generation)) return null;

    // Compose only within a completed response batch. Recognized transfer
    // embeds remain inspectable on their receipt; review/action/error frames
    // and all unmatched output retain the ordinary presentation.
    const receiptFrames = new Map<Msg, DiscordEmbed[]>();
    const visible = batches.flatMap((batch, index) => {
        const streaming = (index === 0 && pending) || (isPending && index === batches.length - 1);
        const frames = visibleBatch(batch, streaming);
        if (streaming) return frames;
        const eligible = frames.filter(frame => !frameStates.get(frame)?.hidden && !deletedIds.has(frame.id));
        const receipts = eligible.filter(frame => {
            const file = (frame as unknown as DiscordEmbed).files?.["transfer-results.csv"];
            return typeof file === "string" && readBulkTransferResults(file).length > 0;
        });
        if (receipts.length !== 1) return frames;
        const receipt = receipts[0];
        const file = (receipt as unknown as DiscordEmbed).files!["transfer-results.csv"];
        const { matched } = matchedTransferFrames(file, eligible as unknown as DiscordEmbed[]);
        receiptFrames.set(receipt, matched);
        const consolidated = new Set<Msg>(matched as unknown as Msg[]);
        return [receipt, ...frames.filter(frame => frame !== receipt && !consolidated.has(frame))];
    });
    const ordered = reviewedCommand ? [...visible.filter(frame => !frameStates.get(frame)?.reviewed), ...visible.filter(frame => frameStates.get(frame)?.reviewed)] : visible;
    return (
        <div className="space-y-2" aria-busy={pending || isPending}>
            {warning && <div ref={alertRef} role="alert" className="rounded border border-amber-500/40 bg-amber-500/10 p-2 text-sm">{warning}</div>}
            {ordered.map((json, index) => {
                const state = frameStates.get(json);
                if (state?.hidden || deletedIds.has(json.id) || typeof json.action === "string") return null;
                const error = getCommandResponseStatus(json) === "error";
                const original = json as unknown as DiscordEmbed;
                const removed = state?.removed ?? [];
                const hasBankRemoval = original.buttons?.some(button => "cmd" in button && bankRemovalFromButton(button.cmd) !== null);
                const hasAllBankRemoval = original.buttons?.some(button => "cmd" in button && bankRemovalFromButton(button.cmd)?.scope === "all");
                const display = removed.length || hasBankRemoval ? {
                    ...original, buttons: original.buttons?.filter(button =>
                        !("cmd" in button) || (!removed.includes(ALL_COMMANDS) && !removed.includes(button.cmd))).map(button => {
                        if (!hasBankRemoval || !("cmd" in button)) return button;
                        const removal = bankRemovalFromButton(button.cmd);
                        return removal ? { ...button, label: removal.scope === "all" ? "Remove ALL bank alerts" : "Remove subject alerts" } : button;
                    }),
                } : original;
                const customBody = hasDecisionButton(json) ? renderDecisionBody?.(json) : undefined;
                const body = <>
                    {customBody}
                    {hasAllBankRemoval && <p className="text-xs text-muted-foreground">All transfers · either direction</p>}
                    <Embed json={customBody == null ? display : { ...display, content: "", embed: undefined, embeds: [] }} showDialog={showDialog}
                        commandDisabled={disabled || error || armedBankRemoval !== null} disabledCommands={state?.disabled ?? []} compactActions={Boolean(hasBankRemoval)}
                        decision={hasDecisionButton(json) && !state?.reviewed} transferFrames={receiptFrames.get(json)} onCommand={cmd => submit(json, cmd)} />
                    {armedBankRemoval?.frame === json && <div role="group" aria-label="Remove all bank alerts" className="rounded-md border border-destructive/50 p-2 space-y-2">
                        <p className="text-sm">Remove every bank alert you have subscribed to?</p>
                        <div className="flex flex-wrap gap-2"><Button variant="destructive" size="sm" disabled={disabled} onClick={() => submit(json, armedBankRemoval.cmd, true)}>Remove all alerts</Button>
                            <Button variant="outline" size="sm" onClick={() => setArmedBankRemoval(null)}>Cancel</Button></div>
                    </div>}
                </>;
                if (state?.reviewed) return (
                    <details key={index} className="rounded border border-border px-3 py-2">
                        <summary className="cursor-pointer text-sm text-muted-foreground">Reviewed request</summary>
                        <div className="mt-2 space-y-1">{body}
                            {reviewedCommand && <div className="flex items-start gap-1 rounded bg-muted p-1.5">
                                <code className="min-w-0 flex-1 whitespace-pre-wrap wrap-anywhere text-xs select-text">{reviewedCommand}</code>
                                <BlockCopyButton getText={() => reviewedCommand} aria-label="Copy reviewed command" variant="ghost" size="iconSm" />
                            </div>}
                        </div>
                    </details>
                );
                return (
                    <div key={index} role={error ? "alert" : undefined} className={error ? "rounded border border-destructive/40 p-2 text-destructive" : undefined}>
                        {json.error != null && <p className="whitespace-pre-wrap break-words text-sm">{getCommandResponseSummary(json) ?? "Command failed."}</p>}
                        {error && json.error == null && !json.content && !original.embeds?.length && !original.embed && <p>Command failed.</p>}
                        {body}
                    </div>
                );
            })}
            {(pending || isPending) && !(isPending ? messages : jsonArr).length && <p role="status" className="text-sm text-muted-foreground">Running…</p>}
        </div>
    );
}
