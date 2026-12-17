import { useCallback, useEffect, useEffectEvent, useId, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AlertCircle, ChevronDown, Plus, X } from "lucide-react";
import ArgInput from "@/components/cmd/ArgInput";
import QueryComponent from "@/components/cmd/QueryComponent";
import { useSession } from "@/components/api/SessionContext";
import { rosterSelector } from "@/pages/a2/nations/rosterModel";
import { parseNationId } from "@/pages/a2/nation/nationModel";
import CommandActionButton, { type CommandActionResult } from "@/components/cmd/CommandActionButton";
import { Button } from "@/components/ui/button";
import { CompactSegmentedControl } from "@/components/ui/compact-segmented-control";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { TABLE } from "@/lib/endpoints";
import { bulkQueryOptions } from "@/lib/queries";
import { assertScopeGeneration, useScopeGeneration } from "@/lib/sessionScope";
import { CM } from "@/utils/Command";
import { refreshAnnouncementState } from "./announcementState";
import AnnouncementVariations, { addVariationPhrase, hasVariationDraft } from "./AnnouncementVariations";

export const ANNOUNCE_COMMAND = ["announcement", "create"] as ["announcement", "create"];
const command = CM.get(ANNOUNCE_COMMAND);
const argumentsByName = new Map(command.getArguments().map(arg => [arg.name, arg]));
const recipientsColumns = ["{getnation_id}", "{getnation}"];

type Recipient = { id: number; name: string };
type Selection = { input: string; generation: number; recipients: Recipient[] };
type AudienceMode = "members" | "names" | "custom" | "exact";
type Correction = "variations" | "recipients" | "delivery";
type DraftCorrection = { location: Correction; message?: string; draft: string };

// The command can reject a review with ordinary output rather than an error frame.
// Only known source messages are routed; confirmation and unknown outcomes stay at the result.
export function announcementCorrection(result: CommandActionResult): Correction | undefined {
    if (result.status === "action" || result.status === "unknown" || result.interruption) return;
    const message = result.message ?? "";
    if (/Not enough entropy|Depth is too high|No match found for|has no replacement options|Search term \d+ is empty/i.test(message)) return "variations";
    if (/receivers includes|Cannot send to nation not in alliance/i.test(message)) return "recipients";
    if (/Channel must be in the same server|Bottom text requires a channel|No API_KEY set/i.test(message)) return "delivery";
}

// Fail closed on partial/invalid tables: silently dropping a row changes the reviewed audience.
export function announcementRecipients(table: { cells?: unknown[][]; errors?: unknown[] } | null | undefined): Recipient[] {
    if (!table?.cells?.length || table.errors?.length) throw new Error("Could not resolve every recipient. Review the selection.");
    const recipients = new Map<number, Recipient>();
    for (const row of table.cells.slice(1)) {
        const rawId = Array.isArray(row) ? row[0] : undefined;
        const id = typeof rawId === "number" || typeof rawId === "string" && /^\d+$/.test(rawId) ? Number(rawId) : NaN;
        if (!Number.isSafeInteger(id) || id <= 0 || typeof row[1] !== "string" || !row[1].trim()) {
            throw new Error("Could not resolve every recipient. Review the selection.");
        }
        recipients.set(id, { id, name: row[1] });
    }
    if (!recipients.size) throw new Error("No nations match this selection.");
    return Array.from(recipients.values()).sort((a, b) => a.name.localeCompare(b.name) || a.id - b.id);
}

// The checked audience is a set of numeric nation identities, never a filter.
export function exactAnnouncementAudience(ids: readonly number[]): string | null {
    if (!ids.length || ids.some(id => !Number.isInteger(id) || id <= 0 || id > 2147483647)) return null;
    return [...new Set(ids)].sort((a, b) => a - b).map(id => "nation:" + id).join(",");
}

export function serializeAnnouncementReplacements(text: string) {
    // Announcement.getReplacements splits literal backslash-n, not textarea line breaks.
    return text.replace(/(?:\r\n|\r|\n)/g, "\\n");
}

function TypedArgument({ name, label, value, change }: {
    name: string; label: string; value: string; change: (name: string, value: string) => void;
}) {
    const arg = argumentsByName.get(name)!;
    return <div role="group" aria-label={label} className="min-w-0 space-y-1">
        <div className="text-sm font-medium">{label}</div>
        <ArgInput argName={name} breakdown={arg.getTypeBreakdown()} initialValue={value}
            setOutputValue={change} isOptional={arg.arg.optional} displayMode="focus-pane" />
    </div>;
}

export default function AnnouncementPublish({ guildName, onClose, authorized, initialAudience, onBusyChange }: {
    guildName: string; onClose: () => void; authorized: boolean;
    initialAudience?: readonly number[]; onBusyChange?: (busy: boolean) => void;
}) {
    const client = useQueryClient();
    const generation = useScopeGeneration();
    const { session } = useSession();
    const members = rosterSelector(session?.guild_alliances ?? []);
    const memberSelector = members ? `${members},#position>1` : null;
    const headingId = useId();
    const recipientListId = useId();
    // Freeze the candidate set on entry. Contextual compose cannot widen it via a picker.
    const [exactSelector] = useState(() => initialAudience === undefined ? undefined : exactAnnouncementAudience(initialAudience));
    const [mode, setMode] = useState<AudienceMode | null>(exactSelector !== undefined ? "exact" : memberSelector ? null : "names");
    const [selection, setSelection] = useState(exactSelector ?? "");
    const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
    const [recipientSearch, setRecipientSearch] = useState("");
    const [recipientListOpen, setRecipientListOpen] = useState(true);
    const [resolved, setResolved] = useState<Selection>();
    const [resolving, setResolving] = useState(false);
    const resolveRequest = useRef(0);
    const [resolveError, setResolveError] = useState(exactSelector === null ? "No valid nations selected." : "");
    const [audienceChange, setAudienceChange] = useState("");
    const [subject, setSubject] = useState("");
    const [announcement, setAnnouncement] = useState("");
    const [replacements, setReplacements] = useState("");
    const [rawMode, setRawMode] = useState(false);
    const [selectedPhrase, setSelectedPhrase] = useState("");
    const [variationOpen, setVariationOpen] = useState(false);
    const [sendDM, setSendDM] = useState(false);
    const [sendMail, setSendMail] = useState(false);
    const [channel, setChannel] = useState("");
    const [bottomText, setBottomText] = useState("");
    const [variation, setVariation] = useState("");
    const [depth, setDepth] = useState("");
    const [seed, setSeed] = useState("");
    const [resultTarget, setResultTarget] = useState<HTMLDivElement | null>(null);
    const [variationTarget, setVariationTarget] = useState<HTMLDivElement | null>(null);
    const [recipientTarget, setRecipientTarget] = useState<HTMLDivElement | null>(null);
    const [deliveryTarget, setDeliveryTarget] = useState<HTMLDivElement | null>(null);
    const [correction, setCorrection] = useState<DraftCorrection>();
    const [pending, setPending] = useState(false);
    const [finished, setFinished] = useState(false);
    const [showDraft, setShowDraft] = useState(false);
    const resultHeading = useRef<HTMLHeadingElement>(null);
    useEffect(() => {
        if (!finished) return;
        resultHeading.current?.focus({ preventScroll: true });
        resultHeading.current?.scrollIntoView({ block: "nearest" });
    }, [finished]);
    const reviewReturned = useRef(false);
    const confirmationStarted = useRef(false);
    const snapshot = resolved?.input === selection && resolved.generation === generation ? resolved : undefined;
    const recipients = snapshot?.recipients.filter(recipient => selectedIds.has(recipient.id)) ?? [];
    const matchingRecipients = snapshot?.recipients.filter(recipient => `${recipient.name} ${recipient.id}`.toLowerCase().includes(recipientSearch.trim().toLowerCase())) ?? [];
    const correctionTarget = correction?.location === "variations" ? variationTarget : correction?.location === "recipients" ? recipientTarget : correction?.location === "delivery" ? deliveryTarget : null;
    useEffect(() => {
        if (correctionTarget) {
            const notice = correctionTarget.parentElement?.querySelector("[data-announcement-correction]");
            (notice ?? correctionTarget).scrollIntoView?.({ block: "nearest" });
        }
    }, [correctionTarget, correction]);

    const changeSelection = useCallback((_name: string, value: string) => {
        resolveRequest.current++;
        setSelection(value);
        setResolved(undefined);
        setSelectedIds(new Set());
        setRecipientSearch("");
        setRecipientListOpen(true);
        setResolving(false);
        setResolveError("");
        setAudienceChange("");
    }, []);

    function chooseMode(next: Exclude<AudienceMode, "exact">) {
        if (next === mode) return;
        setMode(next);
        changeSelection("sendTo", next === "members" ? memberSelector ?? "" : "");
        if (next === "members" && memberSelector) void resolveRecipients(memberSelector, "members");
    }

    const resolveRecipients = useCallback(async (input: string, source: AudienceMode | null, previous?: Selection) => {
        if (!input.trim() || !authorized) return;
        const namedIds = source === "names" || source === "exact" ? input.split(",").map(parseNationId) : null;
        if (namedIds?.some(id => id === null)) {
            setResolveError("Choose nations by name or use a custom selector.");
            return;
        }
        const selector = namedIds ? namedIds.map(id => "nation:" + id).join(",") : input;
        const expectedIds = namedIds ? new Set(namedIds) : null;
        const request = ++resolveRequest.current;
        setResolving(true);
        setResolveError("");
        setAudienceChange("");
        try {
            const result = await client.fetchQuery({
                ...bulkQueryOptions(TABLE.endpoint, { type: "DBNation", selection_str: selector, columns: recipientsColumns }, false, 0),
                retry: false,
            });
            assertScopeGeneration(generation);
            if (request !== resolveRequest.current) return;
            const found = announcementRecipients(result.data);
            if (expectedIds && (found.length !== expectedIds.size || found.some(recipient => !expectedIds.has(recipient.id)))) {
                throw new Error("Could not resolve every chosen nation. Review the selection.");
            }
            // Keep the prior intentional subset even across failed refreshes.
            // New matches are never automatically checked on a refresh.
            if (previous) {
                const foundIds = new Set(found.map(recipient => recipient.id));
                const previousIds = new Set(previous.recipients.map(recipient => recipient.id));
                const removed = previous.recipients.filter(recipient => !foundIds.has(recipient.id)).length;
                const added = found.filter(recipient => !previousIds.has(recipient.id)).length;
                if (removed || added) {
                    setRecipientListOpen(true);
                    setAudienceChange([
                        removed && `${removed} no longer ${removed === 1 ? "matches" : "match"}`,
                        added && `${added} new, unchecked`,
                    ].filter(Boolean).join(" · "));
                }
            }
            setResolved({ input, generation, recipients: found });
            setSelectedIds(checked => new Set(found.filter(recipient => !previous || checked.has(recipient.id)).map(recipient => recipient.id)));
        } catch (error) {
            if (request === resolveRequest.current) setResolveError(error instanceof Error ? error.message : String(error));
        } finally {
            if (request === resolveRequest.current) setResolving(false);
        }
    }, [authorized, client, generation]);

    const resolveExact = useEffectEvent((selector: string) => {
        void resolveRecipients(selector, "exact", snapshot);
    });
    useEffect(() => {
        if (!exactSelector || !authorized) return;
        resolveExact(exactSelector);
        return () => { resolveRequest.current++; };
    }, [exactSelector, authorized, generation]);

    const validNumber = (text: string) => !text || /^\d+$/.test(text) && Number(text) <= 2147483647;
    const validSeed = !seed || /^-?\d+$/.test(seed) && (() => {
        try { const n = BigInt(seed); return n >= BigInt("-9223372036854775808") && n <= BigInt("9223372036854775807"); } catch { return false; }
    })();
    const ready = authorized && !resolveError && Boolean(recipients.length && subject.trim() && announcement.trim() && (rawMode ? replacements.trim() : hasVariationDraft(replacements)))
        && validNumber(variation) && validNumber(depth) && validSeed && (!bottomText.trim() || Boolean(channel));

    // Pin the exact server-resolved population for both review and confirmation.
    // No automatic force, selection re-resolution, fan-out or resubmission.
    const args = {
        sendTo: recipients.map(recipient => "nation:" + recipient.id).join(","),
        subject,
        announcement,
        replacements: serializeAnnouncementReplacements(replacements),
        ...(sendDM ? { sendDM: "true" } : {}),
        ...(sendMail ? { sendMail: "true" } : {}),
        ...(channel ? { channel } : {}),
        ...(bottomText && channel ? { bottomText } : {}),
        ...(variation ? { requiredVariation: variation } : {}),
        ...(depth ? { requiredDepth: depth } : {}),
        ...(seed ? { seed } : {}),
    };
    const draftKey = JSON.stringify(args);
    function correctionPanel(location: Correction, target: (node: HTMLDivElement | null) => void) {
        const compact = correction?.location === location && Boolean(correction.message);
        return <>
            {compact && correction?.draft === draftKey && <p data-announcement-correction role="alert"
                className="flex items-start gap-1.5 rounded-md border border-destructive/40 bg-destructive/5 px-2 py-1.5 text-sm text-foreground break-words"><AlertCircle className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" /><span className="min-w-0">{correction.message}</span></p>}
            <div ref={target} className={compact ? "hidden" : "min-w-0 empty:hidden"} />
        </>;
    }
    const onReadback = (result: CommandActionResult) => {
        void refreshAnnouncementState(client, generation);
        // A follow-on may have had partial effects even if it reported an error.
        // Never let the same composer submit it again by accident.
        if (confirmationStarted.current || result.status === "unknown") setFinished(true);
    };

    return <section className="@container/announcement-compose mb-4 min-w-0 rounded-lg border bg-card" aria-labelledby={headingId}>
        <header className="flex items-center justify-between gap-2 border-b px-3 py-2 sm:px-4">
            <div>
                <h2 id={headingId} className="font-semibold">New announcement</h2>
                <p className="text-xs text-muted-foreground">{guildName}</p>
            </div>
            <Button size="icon" variant="ghost" className="pointer-coarse:size-11" aria-label="Close composer" disabled={pending} onClick={onClose}><X className="size-4" /></Button>
        </header>
        <div className="flex flex-col gap-3 p-3 sm:p-4">
            {finished && <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                    <h3 ref={resultHeading} tabIndex={-1} className="break-words font-medium">{subject}</h3>
                    <span className="text-xs text-muted-foreground">{recipients.length} recipients</span>
                </div>
                <Button size="sm" variant="ghost" aria-expanded={showDraft} onClick={() => setShowDraft(value => !value)}>{showDraft ? "Hide draft" : "View draft"}</Button>
            </div>}
            <fieldset disabled={pending || finished || !authorized}
                className={finished && !showDraft ? "hidden" : "grid min-w-0 gap-3 @min-[800px]/announcement-compose:grid-cols-[minmax(0,1fr)_minmax(300px,34%)] @min-[800px]/announcement-compose:grid-rows-[auto_1fr] @min-[800px]/announcement-compose:items-start @min-[800px]/announcement-compose:gap-x-5"}>
                <div className="min-w-0 space-y-2 @min-[800px]/announcement-compose:col-start-2 @min-[800px]/announcement-compose:row-start-1">
                    <h3 className="text-sm font-medium">Recipients</h3>
                    {mode !== "exact" && <CompactSegmentedControl<Exclude<AudienceMode, "exact"> | ""> ariaLabel="Choose audience" value={mode ?? ""}
                        options={[
                            ...(memberSelector ? [{ value: "members" as const, label: "Alliance members" }] : []),
                            { value: "names", label: "By name" },
                            { value: "custom", label: "Custom selector" },
                        ]} onChange={next => { if (next) chooseMode(next); }} />}
                    {mode === "members" && session?.guild_alliances_names && session.guild_alliances_names.length > 1 &&
                        <p className="break-words text-xs text-muted-foreground">{session.guild_alliances_names.join(", ")}</p>}
                    {mode === "names" && <div role="group" aria-label="Find nations by name">
                        <QueryComponent element="DBNation" multi argName="sendTo" initialValue={selection} setOutputValue={changeSelection} />
                    </div>}
                    {mode === "custom" && <TypedArgument name="sendTo" label="Nation selector" value={selection} change={changeSelection} />}
                    {mode && <div className="flex items-center justify-between gap-1">
                        {snapshot ? <Button type="button" variant="ghost" size="sm" className="px-1 text-sm pointer-coarse:min-h-9"
                            aria-expanded={recipientListOpen} aria-controls={recipientListId} onClick={() => setRecipientListOpen(value => !value)}>
                            <ChevronDown aria-hidden="true" className={`size-3.5 ${recipientListOpen ? "" : "-rotate-90"}`} />
                            {recipients.length} recipient{recipients.length !== 1 && "s"}
                            {recipients.length !== snapshot.recipients.length && <span className="text-xs font-normal text-muted-foreground">of {snapshot.recipients.length}</span>}
                        </Button> : <span className="text-xs text-muted-foreground" role="status">{resolving ? "Finding nations…" : mode === "exact" && exactSelector ? `${exactSelector.split(",").length} selected nations` : ""}</span>}
                        <Button size="sm" variant="outline" className="shrink-0 pointer-coarse:h-9" type="button" disabled={!selection.trim() || resolving || pending || finished || !authorized}
                            onClick={() => void resolveRecipients(selection, mode, snapshot)}>{resolving ? "Refreshing…" : snapshot ? "Refresh recipients" : "Review recipients"}</Button>
                    </div>}
                    {audienceChange && <p role="status" className="text-xs text-muted-foreground">{audienceChange}</p>}
                    {resolveError && <p role="alert" className="text-sm text-destructive break-words">{resolveError}</p>}
                    {snapshot && <div id={recipientListId} hidden={!recipientListOpen} className="space-y-1 rounded-md border p-2">
                        {snapshot.recipients.length > 6 && <Input aria-label="Find resolved recipients" placeholder="Find recipient…" value={recipientSearch}
                            onChange={event => setRecipientSearch(event.target.value)} />}
                        {snapshot.recipients.length > 1 && <label className="flex min-h-7 cursor-pointer items-center gap-2 border-b pb-1 text-xs text-muted-foreground pointer-coarse:min-h-9">
                            <input type="checkbox" checked={selectedIds.size === snapshot.recipients.length}
                                ref={node => { if (node) node.indeterminate = selectedIds.size > 0 && selectedIds.size < snapshot.recipients.length; }}
                                onChange={event => setSelectedIds(new Set(event.target.checked ? snapshot.recipients.map(recipient => recipient.id) : []))} />
                            Select all
                        </label>}
                        <ul className="max-h-44 divide-y overflow-y-auto overscroll-contain @min-[800px]/announcement-compose:max-h-64">
                            {matchingRecipients.map(recipient => <li key={recipient.id}>
                                <label className="flex min-w-0 cursor-pointer items-center gap-2 py-1.5 text-sm [@media(pointer:coarse)]:min-h-9">
                                    <input type="checkbox" checked={selectedIds.has(recipient.id)} onChange={event => {
                                        const checked = event.target.checked;
                                        setSelectedIds(previous => {
                                            const next = new Set(previous);
                                            if (checked) next.add(recipient.id); else next.delete(recipient.id);
                                            return next;
                                        });
                                    }} />
                                    <span className="min-w-0 break-words" title={`Nation #${recipient.id}`}>{recipient.name}</span>
                                </label>
                            </li>)}
                        </ul>
                        {!matchingRecipients.length && <p className="py-1 text-xs text-muted-foreground">No matching recipients.</p>}
                    </div>}
                    {correctionPanel("recipients", setRecipientTarget)}
                </div>
                <div className="min-w-0 space-y-3 @min-[800px]/announcement-compose:col-start-1 @min-[800px]/announcement-compose:row-start-1 @min-[800px]/announcement-compose:row-span-2">
                    <label className="block space-y-1 text-sm font-medium">Subject
                        <Textarea rows={1} value={subject} onChange={event => setSubject(event.target.value.replace(/[\r\n]+/g, " "))}
                            onKeyDown={event => { if (event.key === "Enter" && !event.nativeEvent.isComposing) event.preventDefault(); }}
                            className="min-h-8 resize-none rounded-md px-2 py-1 [field-sizing:content] [overflow-wrap:anywhere] pointer-coarse:min-h-9" placeholder="Announcement title" />
                    </label>
                    <div className="space-y-1">
                        <label className="block space-y-1 text-sm font-medium">Message
                            <Textarea aria-label="Message" value={announcement} onChange={event => { setAnnouncement(event.target.value); setSelectedPhrase(""); }}
                                onSelect={event => {
                                    const node = event.currentTarget;
                                    setSelectedPhrase(node.value.slice(node.selectionStart, node.selectionEnd));
                                }}
                                className="min-h-40 resize-y rounded-md text-sm font-normal @min-[800px]/announcement-compose:min-h-48" placeholder="Write the announcement…" />
                        </label>
                        <Button size="sm" variant="ghost" type="button" className="text-muted-foreground pointer-coarse:min-h-9"
                            disabled={!selectedPhrase.trim() || addVariationPhrase(replacements, selectedPhrase) === replacements}
                            onClick={() => { setReplacements(addVariationPhrase(replacements, selectedPhrase)); setRawMode(false); }}>
                            <Plus className="size-3.5" /> Vary selected text
                        </Button>
                    </div>
                    <AnnouncementVariations value={replacements} onChange={setReplacements} message={announcement} rawMode={rawMode} setRawMode={setRawMode} />
                    {correctionPanel("variations", setVariationTarget)}
                    <details className="group" open={variationOpen} onToggle={event => setVariationOpen(event.currentTarget.open)}>
                        <summary className="flex cursor-pointer list-none items-center gap-1 text-sm font-medium text-muted-foreground hover:text-foreground pointer-coarse:min-h-9">
                            <ChevronDown className="size-4 -rotate-90 group-open:rotate-0" aria-hidden="true" /> Variation settings
                        </summary>
                        <div className="mt-2 space-y-1">
                        <div className="grid gap-2 sm:grid-cols-3">
                            <label className="block space-y-1 text-sm font-medium">Minimum differences
                                <Input inputMode="numeric" value={variation} onChange={event => setVariation(event.target.value)} placeholder="0" aria-invalid={!validNumber(variation)} />
                            </label>
                            <label className="block space-y-1 text-sm font-medium">Minimum depth
                                <Input inputMode="numeric" value={depth} onChange={event => setDepth(event.target.value)} placeholder="0" aria-invalid={!validNumber(depth)} />
                            </label>
                            <label className="block space-y-1 text-sm font-medium">Random seed
                                <Input value={seed} onChange={event => setSeed(event.target.value)} placeholder="Random" aria-invalid={!validSeed} />
                            </label>
                        </div>
                            {(!validNumber(variation) || !validNumber(depth) || !validSeed) && <p role="alert" className="text-xs text-destructive">Enter whole, non-negative differences and depth, and a valid integer seed.</p>}
                        </div>
                    </details>
                </div>
                <div className="min-w-0 space-y-2 border-t pt-3 @min-[800px]/announcement-compose:col-start-2 @min-[800px]/announcement-compose:row-start-2">
                    <div className="flex flex-wrap items-baseline justify-between gap-1">
                        <h3 className="text-sm font-medium">Also send via</h3>
                    </div>
                    <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
                        <label className="flex min-h-7 cursor-pointer items-center gap-2 pointer-coarse:min-h-9"><input type="checkbox" checked={sendDM} onChange={event => setSendDM(event.target.checked)} /> Discord DM</label>
                        <label className="flex min-h-7 cursor-pointer items-center gap-2 pointer-coarse:min-h-9"><input type="checkbox" checked={sendMail} onChange={event => setSendMail(event.target.checked)} /> In-game mail</label>
                    </div>
                    {sendDM && !sendMail && <p className="text-xs text-muted-foreground">Failed DMs fall back to in-game mail.</p>}
                    <details className="group">
                        <summary className="flex cursor-pointer list-none items-center gap-1 text-sm font-medium text-muted-foreground hover:text-foreground pointer-coarse:min-h-9">
                            <ChevronDown className="size-4 -rotate-90 group-open:rotate-0" aria-hidden="true" /> Discord channel post
                        </summary>
                        <div className="mt-2 space-y-2 pl-1">
                            <TypedArgument name="channel" label="Channel" value={channel} change={(_name, value) => setChannel(value)} />
                            <label className="block space-y-1 text-sm font-medium">Text below channel post
                                <Input value={bottomText} onChange={event => setBottomText(event.target.value)} placeholder="Optional mention or note" />
                            </label>
                            {bottomText.trim() && !channel && <p className="text-xs text-destructive">Choose a channel or clear the text.</p>}
                        </div>
                    </details>
                    {correctionPanel("delivery", setDeliveryTarget)}
                </div>
            </fieldset>
            {!authorized && <p className="text-sm text-destructive" role="alert">You can no longer publish in this server.</p>}
            <div className={`flex flex-wrap items-center justify-end gap-2 ${finished ? "order-last border-t pt-2" : ""}`}>
                {finished ? <Button variant="default" size="sm" className="pointer-coarse:h-9" disabled={pending} onClick={onClose}>Done</Button> :
                    <Button variant="ghost" size="sm" className="pointer-coarse:min-h-9 @min-[800px]/announcement-compose:hidden" disabled={pending} onClick={onClose}>Close</Button>}
                <CommandActionButton command={ANNOUNCE_COMMAND} args={args} label="Review announcement"
                    classes={finished ? "hidden" : "pointer-coarse:min-h-9"} disabled={finished || !ready || resolving} inlineResultTarget={correctionTarget ?? resultTarget} showResultDialog={false}
                    onStart={() => { reviewReturned.current = false; confirmationStarted.current = false; setCorrection(undefined); }}
                    presentResult={result => {
                        if (confirmationStarted.current) return;
                        const next = announcementCorrection(result);
                        // Simple source refusals are field feedback, not a second result card.
                        // Keep the shared renderer for richer error frames or any other result.
                        const raw = result.raw;
                        const plain = result.messages.length === 1 && (
                            raw.content === result.message || raw.error === result.message
                        ) && !raw.buttons && !raw.embeds && !raw.embed && !raw.files && !raw.images && !raw.tables;
                        setCorrection(next ? { location: next, message: plain ? result.message : undefined, draft: draftKey } : undefined);
                        if (next === "variations" && /Depth is too high/i.test(result.message ?? "")) setVariationOpen(true);
                    }}
                    onPendingChange={next => {
                        if (next && reviewReturned.current) confirmationStarted.current = true;
                        setPending(next);
                        onBusyChange?.(next);
                    }}
                    onComplete={result => { reviewReturned.current = result?.status === "action"; }}
                    onReadback={onReadback} onError={result => {
                        if (confirmationStarted.current || result.status === "unknown") setFinished(true);
                    }} />
            </div>
            <div ref={setResultTarget} className="min-w-0 empty:hidden" />
        </div>
    </section>;
}
