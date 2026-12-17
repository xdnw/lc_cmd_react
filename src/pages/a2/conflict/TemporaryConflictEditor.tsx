import CommandActionButton from "@/components/cmd/CommandActionButton";
import ListComponent from "@/components/cmd/ListComponent";
import TimeInput from "@/components/cmd/TimeInput";
import { resolveQueryOptionsPayload } from "@/components/cmd/queryOptionUtils";
import { Button } from "@/components/ui/button";
import { BlockCopyButton } from "@/components/ui/block-copy-button";
import { parseTimestampMs } from "@/lib/temporal";
import type { WebVirtualConflict } from "@/lib/apitypes.d.ts";
import { INPUT_OPTIONS, RECONFIGUREVIRTUALCONFLICT } from "@/lib/endpoints";
import { bulkQueryOptions, submitEndpoint } from "@/lib/queries";
import { getScopeGeneration, isScopeTransitioning, useScopeGeneration } from "@/lib/sessionScope";
import { buildWarsConflictUrl } from "@/lib/warsFrontend";
import { usePermission } from "@/utils/PermUtil";
import { useQuery } from "@tanstack/react-query";
import { ExternalLink, CalendarSearch, ArrowLeftRight } from "lucide-react";
import { useCallback, useMemo, useRef, useState } from "react";
import { useSession } from "@/components/api/SessionContext";
import { useDialog } from "@/components/layout/DialogContext";
import { Link } from "react-router-dom";
import CommandDialogForm from "@/components/cmd/CommandDialogForm";
import type { CommandActionResult } from "@/components/cmd/useCommandExecution";
import { ParticipantDateChoices, ParticipantDateEditor } from "./TemporaryParticipantDates";
import { ConflictDetectStartDialog } from "./ConflictDetectStartControls";
import {
    allianceId, buildTemporaryCreateArgs, coalitionLabel, createdTemporaryConflictId, CREATE_TEMPORARY,
    draftFromConflict, TEMPORARY_TURN_MS, validateTemporaryConflictDraft, type TemporaryConflictDraft,
    participantDatesFromConflict, buildParticipantWindows, temporaryConflictLabel, isOngoingConflictEnd, sideIds, type ParticipantDateDraft,
} from "./temporaryConflictActions";

const emptyDraft: TemporaryConflictDraft = { col1: "", col2: "", start: "", end: "", ongoing: true };

export function useTemporaryCreationPermission(enabled = true) {
    const { session, scopePending, scopeUnavailable } = useSession();
    const owner = session?.nation_valid ? session.nation : undefined;
    const { permission, isFetching, error } = usePermission(CREATE_TEMPORARY, {
        enabled: Boolean(enabled && owner && session?.guild && session.user_valid && !scopePending && !scopeUnavailable),
    });
    return {
        owner,
        canCreate: Boolean(owner && session?.guild && session.user_valid && !scopePending &&
            !scopeUnavailable && permission?.success),
        permissionPending: Boolean(owner && isFetching),
        permissionError: error,
    };
}

function SidePicker({ label, value, options, onChange, children }: {
    label: string;
    value: string;
    options: React.ComponentProps<typeof ListComponent>["options"];
    onChange: (name: string, value: string) => void;
    children?: React.ReactNode;
}) {
    const count = value ? value.split(",").length : 0;
    return (
        <section className="min-w-0 space-y-1.5 rounded-md border border-border/70 bg-muted/10 p-2">
            <div className="flex items-baseline justify-between gap-2">
                <h3 className="text-sm font-semibold">{label}</h3>
                <span className="text-xs tabular-nums text-muted-foreground">{count} {count === 1 ? "alliance" : "alliances"}</span>
            </div>
            <ListComponent argName={label} isMulti options={options} initialValue={value} setOutputValue={onChange} />
            {children}
        </section>
    );
}

export default function TemporaryConflictEditor({ source: initialSource, onReadback, canDetect = false, onCancel }: {
    source?: WebVirtualConflict;
    onReadback: () => void;
    canDetect?: boolean;
    onCancel?: () => void;
}) {
    // Keep the exact revision reviewed when the editor opened, even if a background read refreshes.
    const [source] = useState(initialSource);
    const { owner, canCreate, permissionPending, permissionError } = useTemporaryCreationPermission(!source);
    const canEdit = Boolean(source?.revision);
    const canWrite = source ? canEdit : canCreate;
    const { hideDialog, showDialog } = useDialog();
    const [draft, setDraft] = useState(() => source ? draftFromConflict(source) : emptyDraft);
    const [detectOpen, setDetectOpen] = useState(false);
    const [activeParticipant, setActiveParticipant] = useState<number | null>(null);
    const participantTrigger = useRef<HTMLElement | null>(null);
    const chooseParticipant = (id: number | null, trigger: HTMLElement) => {
        participantTrigger.current = trigger;
        setActiveParticipant(id);
    };
    const closeParticipant = () => {
        setActiveParticipant(null);
        if (participantTrigger.current?.isConnected) participantTrigger.current.focus({ preventScroll: true });
    };
    const [participantDates, setParticipantDates] = useState<ParticipantDateDraft>(() => source ? participantDatesFromConflict(source) : {});
    const [savedInfo, setSavedInfo] = useState<WebVirtualConflict | null>(null);
    const [saveError, setSaveError] = useState<string | null>(null);
    const [pending, setPending] = useState(false);
    const [outcome, setOutcome] = useState<CommandActionResult | null>(null);
    const [createdId, setCreatedId] = useState<string | null>(null);
    const generation = useScopeGeneration();
    const openedGeneration = useRef(generation);
    const issued = useRef(false);
    const currentScope = generation === openedGeneration.current && !isScopeTransitioning();
    const { data, error, isFetching } = useQuery({
        ...bulkQueryOptions(INPUT_OPTIONS.endpoint, { type: "DBAlliance" }, false),
        enabled: canWrite && currentScope,
    });
    const resolved = useMemo(() => {
        if (!data?.data) return null;
        return resolveQueryOptionsPayload("DBAlliance", data.data);
    }, [data?.data]);
    // Use the common named alliance option data and selector. Preserve exact
    // historical IDs from the inspected conflict, including retired alliances.
    const options = useMemo(() => {
        const byId = new Map<number, { value: string; label: string; aliases?: string[]; subtext?: string; color?: string; icon?: string }>();
        for (const option of resolved?.options ?? []) {
            const id = allianceId(option.value);
            if (id != null) byId.set(id, { ...option, value: `aa:${id}`, aliases: [...(option.aliases ?? []), String(id)] });
        }
        const sides = source?.alliances?.conflict_alliances?.["-1"] ?? [];
        for (const id of sides.flat()) {
            if (!byId.has(id)) byId.set(id, { value: `aa:${id}`, label: source?.alliances.alliance_names[id] || `Alliance ${id}`, subtext: `AA ${id}` });
        }
        return [...byId.values()];
    }, [resolved, source]);
    const setCol1 = useCallback((_name: string, value: string) => { if (!issued.current) setDraft(d => ({ ...d, col1: value })); }, []);
    const setCol2 = useCallback((_name: string, value: string) => { if (!issued.current) setDraft(d => ({ ...d, col2: value })); }, []);
    const setStart = useCallback((_name: string, value: string) => { if (!issued.current) setDraft(d => ({ ...d, start: value })); }, []);
    const setEnd = useCallback((_name: string, value: string) => { if (!issued.current) setDraft(d => ({ ...d, end: value })); }, []);
    const leftIds = sideIds(draft.col1) ?? [];
    const rightIds = sideIds(draft.col2) ?? [];
    const participantWindows = buildParticipantWindows(draft, participantDates);
    const namesById = useMemo(() => Object.fromEntries(options.map(option => [String(allianceId(option.value)), option.label])), [options]);
    const activeSide = activeParticipant == null ? null : leftIds.includes(activeParticipant) ? 1 : rightIds.includes(activeParticipant) ? 2 : null;
    const globalStart = parseTimestampMs(draft.start);
    const globalEnd = draft.ongoing ? -1 : parseTimestampMs(draft.end);
    const invalidAlliance = participantWindows.invalidAlliance;
    const validation = validateTemporaryConflictDraft(draft) ?? (invalidAlliance == null ? null :
        `Check the participant dates for ${namesById[invalidAlliance] || `alliance ${invalidAlliance}`}: they must lie within the comparison interval.`);
    const blocked = pending || outcome != null || saveError != null;
    const setParticipantDate = (id: number, bound: "start" | "end", value: string) => {
        if (issued.current) return;
        setParticipantDates(prev => ({ ...prev, [id]: { ...(prev[id] ?? { start: "", end: "" }), [bound]: value } }));
    };
    const optionError = error ? String(error) : resolved?.error;
    const handleResult = useCallback((result: CommandActionResult) => {
        if (getScopeGeneration() !== openedGeneration.current || isScopeTransitioning()) return;
        setOutcome(result);
        setCreatedId(owner ? createdTemporaryConflictId(result, owner) : null);
        // A failure may have occurred after the cloud object was written.
        // Do not unlock the same submitted operation on a bare error frame.
    }, [owner]);
    const canSubmit = useCallback(() => {
        if (issued.current || !canWrite || getScopeGeneration() !== openedGeneration.current ||
            isScopeTransitioning() || validation || !resolved || optionError) return false;
        issued.current = true;
        return true;
    }, [canWrite, validation, resolved, optionError]);
    const saveComparison = async () => {
        if (!source?.revision || !canSubmit()) return;
        setPending(true);
        try {
            const args = buildTemporaryCreateArgs(draft);
            const params: Record<string, string> = {
                conflict: source.id, revision: source.revision,
                col1: args.col1, col2: args.col2, start: args.start,
                participant_windows: JSON.stringify(participantWindows.windows),
            };
            if (args.end) params.end = args.end;
            const result = await submitEndpoint(RECONFIGUREVIRTUALCONFLICT.endpoint, params, openedGeneration.current);
            if (result.data?.id !== source.id || !result.data.revision) {
                throw new Error("The server did not confirm the same comparison and its new revision.");
            }
            setSavedInfo(result.data);
            setCreatedId(result.data.id);
        } catch (error) {
            setSaveError(error instanceof Error ? error.message : String(error));
        } finally {
            setPending(false);
            if (getScopeGeneration() === openedGeneration.current && !isScopeTransitioning()) onReadback();
        }
    };

    if (!currentScope) return <p role="alert">The account or server changed. Reopen this comparison.</p>;
    if (createdId) {
        const args = buildTemporaryCreateArgs(draft);
        const names = namesById;
        const ids = (value: string) => value.split(",").map(allianceId).filter((id): id is number => id != null);
        const start = savedInfo ? Number(savedInfo.date) : parseTimestampMs(args.start);
        const end = savedInfo ? (isOngoingConflictEnd(savedInfo.end) ? null : Number(savedInfo.end)) : args.end ? parseTimestampMs(args.end) : null;
        return <div className="space-y-3 text-sm">
            <div className="rounded-md border border-primary/40 bg-primary/5 p-3 space-y-2">
                <div className="text-xs font-medium text-primary">{savedInfo ? "Comparison updated" : "Comparison created"}</div>
                <h3 className="text-base font-semibold">{savedInfo ? temporaryConflictLabel(savedInfo) : `${coalitionLabel(ids(args.col1), names)} vs ${coalitionLabel(ids(args.col2), names)}`}</h3>
                <p className="text-xs text-muted-foreground tabular-nums">{start != null ? new Date(start).toLocaleString() : "Start unavailable"} – {end != null ? new Date(end).toLocaleString() : "Ongoing"}</p>
                {savedInfo && <p className="text-xs text-muted-foreground">Analysis may take a few minutes to refresh.</p>}
                <div className="flex flex-wrap items-center gap-2">
                    <Button asChild size="sm"><a href={buildWarsConflictUrl(createdId)} target="_blank" rel="noreferrer">Open analysis <ExternalLink className="size-3.5" /></a></Button>
                    {savedInfo ? onCancel && <Button variant="outline" size="sm" onClick={onCancel}>Back to comparison</Button> : <Button asChild variant="outline" size="sm"><Link to={`/temporary-conflicts?conflictId=${encodeURIComponent(createdId)}`} onClick={hideDialog}>View comparison</Link></Button>}
                    <BlockCopyButton getText={() => createdId} variant="ghost" size="iconSm" aria-label="Copy conflict ID" />
                </div>
            </div>
        </div>;
    }
    if (source && !canEdit) return <p className="text-sm text-muted-foreground">This comparison cannot be edited until the server supplies its current revision.</p>;
    if (!source && !canCreate) return <p className="text-sm text-muted-foreground">{permissionPending ? "Checking creation access…" : permissionError || "Creating temporary conflicts requires a linked nation and administrator permission in the selected server."}</p>;

    return (
        <div className="space-y-3 text-sm">
            {source && <div className="flex items-center gap-1.5">
                <h2 className="min-w-0 text-base font-semibold break-words">{temporaryConflictLabel(source)}</h2>
                <BlockCopyButton getText={() => source.id} variant="ghost" size="iconSm" aria-label="Copy conflict ID" />
            </div>}
            {optionError && <p role="alert" className="text-destructive">{optionError}</p>}
            <fieldset disabled={blocked || !resolved || Boolean(optionError)} className="min-w-0 space-y-3">
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <div className="space-y-1.5 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                            <span className="font-medium">Start <span className="font-normal text-xs text-muted-foreground">(local)</span></span>
                            {source && canDetect && <Button type="button" variant="ghost" size="sm" onClick={() => setDetectOpen(v => !v)}><CalendarSearch className="size-4" /> Detect original start</Button>}
                        </div>
                        <label className="block"><span className="sr-only">Start date and time</span><TimeInput argName="Start" initialValue={draft.start} setOutputValue={setStart} compact /></label>
                    </div>
                    <div className="space-y-1.5 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                            <span className="font-medium">End <span className="font-normal text-xs text-muted-foreground">(local)</span></span>
                            <label className="flex items-center gap-1.5 text-xs"><input type="checkbox" checked={draft.ongoing} onChange={e => setDraft(d => ({ ...d, ongoing: e.target.checked }))} /> Ongoing</label>
                        </div>
                        {draft.ongoing ? <div className="text-muted-foreground">Through available wars</div> : <label className="block"><span className="sr-only">End date and time</span><TimeInput argName="End" initialValue={draft.end} setOutputValue={setEnd} compact /></label>}
                    </div>
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] sm:items-start">
                    <SidePicker label="Coalition 1" options={options} value={draft.col1} onChange={setCol1}>
                        {source && <ParticipantDateChoices side={1} ids={leftIds} dates={participantDates} names={namesById}
                            active={activeParticipant} onChoose={chooseParticipant} invalid={invalidAlliance} />}
                    </SidePicker>
                    <Button variant="ghost" size="iconSm" type="button" className="justify-self-center sm:mt-6" aria-label="Swap coalitions" title="Swap coalitions" onClick={() => {
                        setDraft(d => ({ ...d, col1: d.col2, col2: d.col1 }));
                    }}><ArrowLeftRight className="size-4" /></Button>
                    <SidePicker label="Coalition 2" options={options} value={draft.col2} onChange={setCol2}>
                        {source && <ParticipantDateChoices side={2} ids={rightIds} dates={participantDates} names={namesById}
                            active={activeParticipant} onChoose={chooseParticipant} invalid={invalidAlliance} />}
                    </SidePicker>
                </div>
                {!resolved && isFetching && <p className="text-muted-foreground">Loading alliances…</p>}
                {source && activeParticipant != null && activeSide != null && <ParticipantDateEditor
                    key={activeParticipant} id={activeParticipant} side={activeSide} name={namesById[activeParticipant] || `Alliance ${activeParticipant}`}
                    dates={participantDates[activeParticipant]} start={globalStart} end={globalEnd}
                    onChange={(bound, value) => setParticipantDate(activeParticipant, bound, value)} onDone={closeParticipant}
                    invalid={invalidAlliance === activeParticipant} />}
                {source && canDetect && detectOpen && <div className="rounded-md border border-border p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                        <h3 className="font-medium">Detect from original conflict</h3>
                        <Button variant="ghost" size="sm" onClick={() => setDetectOpen(false)}>Close</Button>
                    </div>
                    <ConflictDetectStartDialog
                        row={{ id: source.id, name: source.name, start: Math.floor(source.date / TEMPORARY_TURN_MS), c1Name: "Coalition 1", c2Name: "Coalition 2" }}
                        initialTurnAllowance={0}
                        onApplied={() => {}}
                        onChooseCandidate={turn => {
                            setDraft(d => ({ ...d, start: `timestamp:${turn * TEMPORARY_TURN_MS}` }));
                            setDetectOpen(false);
                        }}
                    />
                </div>}
            </fieldset>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-3">
                <span className="text-xs text-muted-foreground">{validation || (!source ? "Snapshot · does not auto-update" : "")}</span>
                <div className="flex flex-wrap items-center gap-2">
                {onCancel && !blocked && <Button variant="ghost" size="sm" onClick={onCancel}>Cancel edit</Button>}
                {source ? <Button size="sm" onClick={() => void saveComparison()} disabled={blocked || Boolean(validation) || !resolved || Boolean(optionError)}>{pending ? "Saving…" : "Save comparison"}</Button> :
                <CommandActionButton command={CREATE_TEMPORARY} args={buildTemporaryCreateArgs(draft)}
                    label="Create comparison"
                    disabled={blocked || Boolean(validation) || !resolved || Boolean(optionError)}
                    canSubmit={canSubmit} presentResult={handleResult} onReadback={onReadback}
                    onPendingChange={setPending} showResultDialog={false} />}
                </div>
            </div>
            {!source && !blocked && <Button variant="link" size="sm" className="px-0 h-auto text-xs" onClick={() => {
                if (!currentScope || !canCreate || issued.current) return;
                showDialog("Advanced temporary conflict command", (
                    <AdvancedTemporaryCreate initialValues={buildTemporaryCreateArgs(draft)}
                        generation={openedGeneration.current} onReadback={onReadback} />
                ), { openInNewTab: true, focusNewTab: true, replaceActive: false });
            }}>Advanced command</Button>}
            {(outcome || saveError) && <div role="alert" className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-2">
                <span className="text-xs text-destructive">{saveError ? `Save not confirmed: ${saveError} Check the comparison before retrying.` : "Creation not confirmed. Check comparisons before retrying."}</span>
                <Button variant="outline" size="sm" onClick={() => { onReadback(); if (source && onCancel) onCancel(); else hideDialog(); }}>{source ? "Check comparison" : "Check comparisons"}</Button>
            </div>}
        </div>
    );
}

function AdvancedTemporaryCreate({ initialValues, generation, onReadback }: {
    initialValues: Record<string, string>;
    generation: number;
    onReadback: () => void;
}) {
    const current = useScopeGeneration();
    const { canCreate } = useTemporaryCreationPermission();
    if (current !== generation || isScopeTransitioning()) return <p>The account or server changed. Reopen this command.</p>;
    return <CommandDialogForm commandPath={CREATE_TEMPORARY} initialValues={initialValues}
        runDisabled={!canCreate} onReadback={onReadback} runLabel="Create comparison" displayMode="focus-pane" />;
}
