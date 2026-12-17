import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent, type MouseEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Search, X } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { useSession } from "@/components/api/SessionContext";
import { ContextualSubjectActionsButton } from "@/components/cmd/NationContextActionButtons";
import CommandLauncherButton from "@/components/cmd/CommandLauncherButton";
import EnemyWarActions from "./EnemyWarActions";
import { Button } from "@/components/ui/button";
import { TABLE } from "@/lib/endpoints";
import { bulkQueryOptions } from "@/lib/queries";
import { getPwUrl } from "@/lib/pwutil";
import WarCostPanel from "./WarCostPanel";
import { counterTarget, exactWarArgs, orientWar, orientExactWar, parseWarId, readExactWar, warStatusLabel, type WarParticipant, type WarRecord } from "./allianceWars";

const counterCommand: ["war", "counter", "nation"] = ["war", "counter", "nation"];
const linkClass = "text-primary hover:underline focus-visible:underline";

export function WarCounterButton({ id, name }: { id: number; name: string }) {
    return <CommandLauncherButton commandPath={counterCommand} initialValues={{ target: "nation:" + id }}
        size="sm" variant="ghost" className="h-7 px-0.5 text-primary whitespace-nowrap pointer-coarse:h-9"
        aria-label={"Find counters for " + name}>Counters</CommandLauncherButton>;
}

function Participant({ participant, label }: { participant: WarParticipant; label: string }) {
    return <div className="min-w-0">
        <div className="text-xs text-muted-foreground">{label}</div>
        <a className={linkClass + " font-medium break-words"} href={getPwUrl("nation/id=" + participant.id)}
            target="_blank" rel="noreferrer">{participant.name}</a>
        <div className="text-xs">
            {participant.warAllianceId ? <Link className={linkClass} to={"/alliance/" + participant.warAllianceId}>{participant.warAllianceName}</Link> : participant.warAllianceName}
            {participant.currentAllianceId !== null && participant.currentAllianceId !== participant.warAllianceId &&
                <span className="text-muted-foreground"> · now {participant.currentAllianceId > 0
                    ? <Link className={linkClass} to={"/alliance/" + participant.currentAllianceId}>{participant.currentAllianceName}</Link>
                    : "unaligned"}</span>}
        </div>
    </div>;
}

type HistoryContinuation = (participants: readonly WarParticipant[], declaredAt: number) => void;

function WarInspection({ record, allianceId, selected, fromMember, onHistory, onActionPending }: {
    record: WarRecord; allianceId?: number; selected?: ReadonlySet<number>; fromMember?: number; onHistory?: HistoryContinuation; onActionPending: (pending: boolean) => void;
}) {
    const { session } = useSession();
    const [chosen, setChosen] = useState<number>();
    const chooseSide = useCallback((event: MouseEvent<HTMLButtonElement>) => setChosen(Number(event.currentTarget.dataset.nation)), []);
    const guildAlliances = session?.guild_alliances ?? [];
    const war = orientExactWar(record, { allianceId, selected, member: chosen ?? fromMember,
        ownNation: session?.nation, guildAlliances });
    const openHistory = useCallback(() => {
        if (war && record.started !== null) onHistory?.(war.direction === "Internal" ? [war.side, war.opponent] : [war.side], record.started);
    }, [onHistory, war, record.started]);
    const actualAlliance = allianceId ?? war?.side.currentAllianceId;
    const target = war && actualAlliance ? counterTarget(war, actualAlliance, session, new Set([war.side.id])) : null;
    // The declaration-side preview deliberately makes no side claim when no
    // participating context is known. Only a chosen or known participant can
    // orient actions.
    const declaration = orientWar(record, participant => participant.id === record.attacker.id)!;
    const shown = war ?? declaration;
    return <div className="space-y-1 rounded-md border bg-card px-2 py-1.5">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
            <a href={getPwUrl("nation/war/timeline/war=" + record.id)} target="_blank" rel="noreferrer" className={linkClass + " font-semibold"}>War #{record.id}</a>
            {war && <span className="font-medium">{war.direction}</span>}
            <span>{war ? warStatusLabel(war) : warStatusLabel({ ...declaration, direction: "Internal" })}</span>
            {record.type && <span className="text-muted-foreground">{record.type}</span>}
            <ContextualSubjectActionsButton context={{kind: "war", id: record.id, name: `War #${record.id}`}} omitFromCommonPaths={["stats_war warcost"]} />
            {record.started !== null && <time className="text-xs text-muted-foreground" dateTime={new Date(record.started).toISOString()}>{new Date(record.started).toISOString().slice(0, 16).replace("T", " ")} UTC</time>}
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-start gap-2 text-sm">
            <Participant participant={shown.side} label={shown.direction === "Defensive" ? "Defender" : "Attacker"} />
            <ArrowRight aria-hidden="true" className={"mt-5 size-4 text-muted-foreground " + (shown.direction === "Defensive" ? "rotate-180" : "")} />
            <Participant participant={shown.opponent} label={shown.direction === "Defensive" ? "Attacker" : "Defender"} />
        </div>
        <WarCostPanel record={record} defenderFirst={shown.side.id === record.defender.id} onActionPending={onActionPending}>
            {!war && <><span className="text-xs text-muted-foreground">View from:</span>
                {[record.attacker, record.defender].map(participant => <Button key={participant.id} variant="outline" size="sm" data-nation={participant.id} onClick={chooseSide} className="pointer-coarse:min-h-9">{participant.name}</Button>)}</>}
            {target !== null && (allianceId !== undefined ? <EnemyWarActions key={target} id={target} name={war!.opponent.name} /> : <WarCounterButton id={target} name={war!.opponent.name} />)}
            {onHistory && war && record.started !== null && <Button size="sm" variant="outline" onClick={openHistory} className="pointer-coarse:min-h-9">History for {war.direction === "Internal" ? "both nations" : war.side.name}</Button>}
        </WarCostPanel>
    </div>;
}

function LookupPanel({ initialId, invalidInitial, allianceId, selected, fromMember, close, active, onHistory }: {
    initialId: number | null; invalidInitial: boolean; allianceId?: number; selected?: ReadonlySet<number>; fromMember?: number; close: () => void; active: boolean; onHistory?: HistoryContinuation;
}) {
    const [draft, setDraft] = useState(initialId ? String(initialId) : "");
    const [id, setId] = useState(initialId);
    const [invalid, setInvalid] = useState(invalidInitial);
    const [actionPending, setActionPending] = useState(false);
    const inputRef = useRef<HTMLInputElement>(null);
    useEffect(() => { if (initialId === null && active) inputRef.current?.focus(); }, [initialId, active]);
    const args = useMemo(() => exactWarArgs(id ?? 1), [id]);
    const query = useQuery({ ...bulkQueryOptions(TABLE.endpoint, args, false, 30_000), enabled: active && id !== null, retry: false });
    const result = useMemo(() => {
        if (!id || !query.data?.data) return null;
        try { return { war: readExactWar(query.data.data, id) }; }
        catch { return { error: true }; }
    }, [id, query.data?.data]);
    const { refetch } = query;
    const retry = useCallback(() => { void refetch(); }, [refetch]);
    const changeDraft = useCallback((event: ChangeEvent<HTMLInputElement>) => { setDraft(event.target.value); setInvalid(false); }, []);
    const submit = useCallback((event: FormEvent) => {
        event.preventDefault();
        if (actionPending) return;
        const next = parseWarId(draft);
        setInvalid(next === null);
        setId(next);
        if (next !== null) {
            setDraft(String(next));
            if (next === id) retry();
        }
    }, [draft, id, retry, actionPending]);
    return <div className="w-full max-w-3xl min-w-0 space-y-1.5 border-y py-1.5" role="region" aria-label="Find a war">
        <form className="flex flex-wrap items-center gap-1" onSubmit={submit}>
            <input ref={inputRef} aria-label="War URL or ID" placeholder="Paste a P&W war URL or ID" value={draft}
                onChange={changeDraft} aria-invalid={invalid} disabled={actionPending}
                className="h-7 min-w-32 flex-1 rounded-md border border-input bg-background px-2 text-sm pointer-coarse:h-9" />
            <Button size="sm" type="submit" disabled={actionPending} className="pointer-coarse:min-h-9">Find war</Button>
            <Button size="iconSm" type="button" variant="ghost" aria-label="Close war lookup" onClick={close} disabled={actionPending} className="pointer-coarse:min-h-9 pointer-coarse:min-w-9"><X className="size-4" /></Button>
        </form>
        {invalid && <p role="alert" className="text-sm text-destructive">Enter a numeric war ID or a P&amp;W war timeline link.</p>}
        {id !== null && (query.isError || result?.error ? <p role="alert" className="text-sm">Could not load war #{id}. <Button size="sm" variant="ghost" onClick={retry}>Retry</Button></p>
            : result?.war ? <WarInspection key={id + ":" + (fromMember ?? "")} record={result.war} allianceId={allianceId} selected={selected} fromMember={fromMember} onHistory={onHistory} onActionPending={setActionPending} />
            : result ? <p role="status" className="text-sm text-muted-foreground">War #{id} not found.</p>
            : <p role="status" className="text-sm text-muted-foreground">Looking up war #{id}…</p>)}
    </div>;
}

/** A pasted alert link or explicit companion link; the underlying activity stays mounted. */
export function useWarLookup({ allianceId, selected, active = true, onHistory }: {
    allianceId?: number; selected?: ReadonlySet<number>; active?: boolean; onHistory?: HistoryContinuation;
}) {
    const { scopeVersion, scopePending, scopeUnavailable } = useSession();
    const [params, setParams] = useSearchParams();
    const entry = params.get("war");
    const member = params.get("member");
    const [opened, setOpened] = useState(false);
    const open = opened || entry !== null;
    const triggerRef = useRef<HTMLButtonElement>(null);
    const returnFocus = useRef(false);
    useEffect(() => { if (!open && returnFocus.current) { triggerRef.current?.focus(); returnFocus.current = false; } }, [open]);
    const show = useCallback(() => setOpened(true), []);
    const close = useCallback(() => {
        returnFocus.current = true;
        setOpened(false);
        if (entry !== null) {
            const next = new URLSearchParams(params);
            next.delete("war");
            next.delete("member");
            setParams(next, { replace: true, preventScrollReset: true });
        }
    }, [entry, params, setParams]);
    if (scopePending || scopeUnavailable) return { trigger: null, panel: null };
    const panel = open ? <LookupPanel key={scopeVersion + ":" + (entry ?? "")} initialId={parseWarId(entry ?? "")}
        invalidInitial={entry !== null && parseWarId(entry) === null} allianceId={allianceId} selected={selected}
        fromMember={entry !== null && member && /^\d+$/.test(member) ? parseWarId(member) ?? undefined : undefined} close={close} active={active} onHistory={onHistory} /> : null;
    const trigger = !open ? <Button ref={triggerRef} size="sm" variant="outline" onClick={show} className="gap-1 pointer-coarse:min-h-9"><Search className="size-3.5" aria-hidden="true" />War lookup</Button> : null;
    return { trigger, panel };
}

export default function WarLookup(props: Parameters<typeof useWarLookup>[0]) {
    const { trigger, panel } = useWarLookup(props);
    return <>{trigger}{panel}</>;
}
