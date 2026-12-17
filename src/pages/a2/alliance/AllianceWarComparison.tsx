import { useCallback, useMemo, useState, type ChangeEvent, type FormEvent, type MouseEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { Link } from "react-router-dom";
import { useSession } from "@/components/api/SessionContext";
import { useWarLookup } from "./WarLookup";
import { ContextualSubjectActionsButton } from "@/components/cmd/NationContextActionButtons";
import EnemyWarActions from "./EnemyWarActions";
import ListComponent from "@/components/cmd/ListComponent";
import { decodeRoster, rankLabel, rosterSelector, ROSTER_REQUIRED_COLUMNS } from "@/pages/a2/nations/rosterModel";
import { Button } from "@/components/ui/button";
import { TABLE, WARSINVOLVING } from "@/lib/endpoints";
import type { JSONValue } from "@/lib/internaltypes";
import { bulkQueryOptions } from "@/lib/queries";
import { getPwUrl } from "@/lib/pwutil";
import type { ConfigColumns, OrderIdx } from "@/pages/custom_table/DataTable";
import { InMemoryDataTable } from "@/pages/custom_table/InMemoryDataTable";
import { adaptAllianceWars, allianceWarArgs, counterTarget, warStatusLabel, warPeriodBounds, type WarPeriod, type WarParticipant, type AllianceWar, type WarDirection } from "./allianceWars";

const WAR_ID = 0, NATION = 1, NATION_ID = 2, OPPONENT = 3, OPPONENT_ID = 4, DIRECTION = 5,
    ALLIANCE = 6, ALLIANCE_ID = 7, TYPE = 8, STATUS = 9, STARTED = 10, COUNTER = 11;
const SORT: OrderIdx = { idx: STARTED, dir: "desc" };
const rowId = (row: JSONValue[]) => Number(row[WAR_ID]);
const directions = ["All", "Defensive", "Offensive", "Internal"] as const;
type DirectionFilter = typeof directions[number];

const linkClass = "block min-w-0 truncate text-primary hover:underline focus-visible:outline-2 focus-visible:outline-ring [@media(pointer:coarse)]:py-1";

// Use the native table cell extension seam: link rendering is currently generic
// inspect text in the shared renderer. No separate grid or per-row lookup.
const cellRenderers = {
    "activeWar:gameLink": (props: Readonly<Record<string, JSONValue>>) =>
        <a className={linkClass} href={String(props.href)} title={String(props.name)} target="_blank" rel="noreferrer">{String(props.name)}</a>,
    "activeWar:war": (props: Readonly<Record<string, JSONValue>>) => <div className="flex min-w-0 items-center gap-0.5">
        <a className={linkClass} href={String(props.href)} target="_blank" rel="noreferrer">{String(props.name)}</a>
        <ContextualSubjectActionsButton context={{kind: "war", id: Number(props.name), name: `War #${props.name}`}} />
    </div>,
    "activeWar:alliance": (props: Readonly<Record<string, JSONValue>>) =>
        <Link className={linkClass} to={"/alliance/" + props.id} title={String(props.name)}>{String(props.name)}</Link>,
    "activeWar:counter": (props: Readonly<Record<string, JSONValue>>) =>
        <EnemyWarActions key={Number(props.id)} id={Number(props.id)} name={String(props.name)} />,
};
function gameLink(index: number, idIndex: number, title: string, width: number, stub: string): ConfigColumns {
    return { index, key: title, title, width, source: "client", customCellRenderers: cellRenderers,
        cell: (value, { row }) => {
            const name = String(value);
            return { view: { kind: "custom", rendererKey: index === WAR_ID ? "activeWar:war" : "activeWar:gameLink", props: { name, href: getPwUrl(stub + row[idIndex]) } },
                sortValue: index === WAR_ID ? Number(value) : name, filterText: name, exportText: name, inspectText: name };
        } };
}
const columnsBase: ConfigColumns[] = [
    gameLink(NATION, NATION_ID, "Nation", 108, "nation/id="),
    gameLink(OPPONENT, OPPONENT_ID, "Opponent", 116, "nation/id="),
    { index: DIRECTION, key: "direction", title: "Dir.", headerTitle: "Direction relative to the chosen side", width: 56, source: "client",
        cell: value => {
            const direction = value as WarDirection;
            return { view: { kind: "badge", text: direction === "Defensive" ? "Def." : direction === "Offensive" ? "Off." : "Int.", tone: direction === "Defensive" ? "warning" : "default" },
                sortValue: direction, exportText: direction, inspectText: direction };
        } },
    { index: ALLIANCE, key: "opponentAlliance", title: "Opponent alliance", width: 154, source: "client",
        customCellRenderers: cellRenderers,
        cell: (value, { row }) => {
            const name = String(value);
            return { view: Number(row[ALLIANCE_ID]) > 0
                ? { kind: "custom", rendererKey: "activeWar:alliance", props: { id: row[ALLIANCE_ID], name } }
                : { kind: "text", text: name, tone: "muted" }, sortValue: name, exportText: name, inspectText: name };
        } },
    { index: TYPE, key: "type", title: "Type", width: 72, source: "client" },
    { index: STATUS, key: "status", title: "Status", width: 142, source: "client" },
    { index: STARTED, key: "started", title: "Declared (UTC)", width: 145, source: "client", type: "number",
        cell: value => typeof value === "number"
            ? { view: { kind: "date", value, text: new Date(value).toISOString().slice(0, 16).replace("T", " ") },
                sortValue: value, exportText: new Date(value).toISOString(), inspectText: new Date(value).toISOString() }
            : { view: { kind: "empty" }, sortValue: null, exportText: "" } },
    gameLink(WAR_ID, WAR_ID, "War", 108, "nation/war/timeline/war="),
];
const counterColumn: ConfigColumns = { index: COUNTER, key: "counter", title: "Counter", headerTitle: "Counters and war room", width: 76, source: "client",
    sortable: false, exportable: false, customCellRenderers: cellRenderers,
    cell: (value, { row }) => typeof value === "number"
        ? { view: { kind: "custom", rendererKey: "activeWar:counter", props: { id: value, name: row[OPPONENT] } } }
        : { view: { kind: "empty" } } };
const columnsWithCounter = [...columnsBase.slice(0, 3), counterColumn, ...columnsBase.slice(3)];

function toCells(war: AllianceWar, target: number | null): JSONValue[] {
    return [war.id, war.side.name, war.side.id, war.opponent.name, war.opponent.id, war.direction,
        war.opponent.warAllianceName, war.opponent.warAllianceId, war.type, warStatusLabel(war), war.started, target];
}

type MemberChoice = { id: number; name: string };

/** One public roster lookup, only when choosing members. No member-by-member reads. */
function MemberScopePicker({ allianceId, members, onApply, onCancel, active }: {
    allianceId: number;
    active: boolean;
    members: readonly MemberChoice[];
    onApply: (members: MemberChoice[]) => void;
    onCancel: () => void;
}) {
    const [draft, setDraft] = useState(() => members.map(member => String(member.id)).join(","));
    const args = useMemo(() => ({
        type: "DBNation", selection_str: rosterSelector([allianceId])!, columns: ROSTER_REQUIRED_COLUMNS,
    }), [allianceId]);
    const query = useQuery({ ...bulkQueryOptions(TABLE.endpoint, args, false, 30_000), enabled: active });
    const decoded = useMemo(() => {
        if (!query.data?.data) return null;
        try { return decodeRoster(query.data.data, [allianceId]); }
        catch { return null; }
    }, [query.data?.data, allianceId]);
    const options = useMemo(() => {
        const current = (decoded?.rows ?? []).filter(row => row.rank > 1)
            .map(row => ({ value: String(row.id), label: row.nation, subtext: rankLabel(row.rank) }));
        const ids = new Set(current.map(option => option.value));
        for (const member of members) if (!ids.has(String(member.id)))
            current.push({ value: String(member.id), label: member.name, subtext: "Selected nation" });
        return current.sort((a, b) => a.label.localeCompare(b.label));
    }, [decoded, members]);
    const chosen = useMemo(() => {
        const byId = new Map(options.map(option => [option.value, option]));
        return [...new Set(draft.split(",").filter(Boolean))].map(id => byId.get(id))
            .filter(option => option !== undefined).map(option => ({ id: Number(option.value), name: option.label }))
            .sort((a, b) => a.id - b.id);
    }, [draft, options]);
    const changeDraft = useCallback((_name: string, value: string) => setDraft(value), []);
    const apply = useCallback(() => { if (chosen.length) onApply(chosen); }, [chosen, onApply]);
    const { refetch } = query;
    const retry = useCallback(() => { void refetch(); }, [refetch]);
    const failed = query.isError || (query.data && !decoded);
    return <div className="flex w-full flex-wrap items-center gap-1.5 border-y py-1" role="group" aria-label="Choose alliance members">
        <div className="min-w-0 flex-1 basis-28">
            {failed ? <span role="alert" className="text-sm">Could not load members. <Button variant="ghost" size="sm" onClick={retry}>Retry</Button></span>
                : !decoded ? <span role="status" className="text-sm text-muted-foreground">Loading members…</span>
                : <>
                    <ListComponent argName="Members" options={options} isMulti initialValue={draft} setOutputValue={changeDraft} emptyMessage="No matching members" />
                    {(decoded.omitted > 0 || decoded.errors.length > 0) && <span role="status" className="text-xs text-muted-foreground">Some members could not be loaded.</span>}
                </>}
        </div>
        <div className="flex shrink-0 items-center gap-1">
            <Button size="sm" onClick={apply} disabled={!!failed || !chosen.length || query.isFetching} className="[@media(pointer:coarse)]:min-h-9">View wars</Button>
            <Button size="sm" variant="ghost" onClick={onCancel} className="[@media(pointer:coarse)]:min-h-9">Cancel</Button>
        </div>
    </div>;
}

function defaultPeriod(): WarPeriod {
    const now = new Date();
    const from = new Date(now.getTime() - 29 * 86_400_000);
    return { from: from.toISOString().slice(0, 10), to: now.toISOString().slice(0, 10) };
}

function HistoryEditor({ period, scopeName, onApply, onCancel }: {
    period?: WarPeriod; scopeName?: string; onApply: (period: WarPeriod) => void; onCancel: () => void;
}) {
    const [draft, setDraft] = useState(() => period ?? defaultPeriod());
    const valid = warPeriodBounds(draft) !== null;
    const updateFrom = useCallback((event: ChangeEvent<HTMLInputElement>) => { const from = event.target.value; setDraft(previous => ({ ...previous, from })); }, []);
    const updateTo = useCallback((event: ChangeEvent<HTMLInputElement>) => { const to = event.target.value; setDraft(previous => ({ ...previous, to })); }, []);
    const submit = useCallback((event: FormEvent) => { event.preventDefault(); if (valid) onApply(draft); }, [valid, onApply, draft]);
    const fieldClass = "h-7 rounded-md border border-input bg-background px-1.5 text-sm pointer-coarse:h-9";
    return <form className="flex flex-wrap items-end gap-1.5 border-y py-1.5" onSubmit={submit}>
        {scopeName && <span className="self-center text-sm font-medium">Wars involving {scopeName}</span>}
        <label className="grid gap-0.5 text-xs text-muted-foreground">Declared from (UTC)
            <input type="date" className={fieldClass} value={draft.from} onChange={updateFrom} required />
        </label>
        <label className="grid gap-0.5 text-xs text-muted-foreground">Through (UTC)
            <input type="date" className={fieldClass} value={draft.to} onChange={updateTo} required />
        </label>
        <Button size="sm" type="submit" disabled={!valid} className="pointer-coarse:min-h-9">View history</Button>
        <Button variant="ghost" size="sm" type="button" onClick={onCancel} className="pointer-coarse:min-h-9">Cancel</Button>
    </form>;
}

function AllianceWarsTable({ allianceId, active }: { allianceId: number; active: boolean }) {
    const { session } = useSession();
    const [members, setMembers] = useState<readonly MemberChoice[]>([]);
    const [editing, setEditing] = useState(false);
    const [period, setPeriod] = useState<WarPeriod>();
    const [editingPeriod, setEditingPeriod] = useState(false);
    const [historySeed, setHistorySeed] = useState<{ period: WarPeriod; members: MemberChoice[] }>();
    const nationIds = useMemo(() => members.length ? members.map(member => member.id) : undefined, [members]);
    const selected = useMemo(() => nationIds ? new Set(nationIds) : undefined, [nationIds]);
    const startMemberHistory = useCallback((participants: readonly WarParticipant[], declaredAt: number) => {
        const from = new Date(declaredAt - 7 * 86_400_000).toISOString().slice(0, 10);
        const to = new Date(declaredAt + 7 * 86_400_000).toISOString().slice(0, 10);
        setHistorySeed({ period: { from, to }, members: participants.map(({ id, name }) => ({ id, name })).sort((a, b) => a.id - b.id) });
        setEditingPeriod(true);
    }, []);
    const lookup = useWarLookup({ allianceId, selected, active, onHistory: startMemberHistory });
    const showActive = useCallback(() => { setPeriod(undefined); setEditingPeriod(false); setHistorySeed(undefined); }, []);
    const toggleHistory = useCallback(() => { setHistorySeed(undefined); setEditingPeriod(value => !value); }, []);
    const applyHistory = useCallback((next: WarPeriod) => {
        if (historySeed) {
            setMembers(historySeed.members);
            setDirection("All");
            setSearch("");
            setEditing(false);
        }
        setPeriod(next);
        setEditingPeriod(false);
        setHistorySeed(undefined);
    }, [historySeed]);
    const cancelHistory = useCallback(() => { setEditingPeriod(false); setHistorySeed(undefined); }, []);
    const args = useMemo(() => allianceWarArgs(allianceId, nationIds, period), [allianceId, nationIds, period]);
    // Unlike historical tables, this view needs a short freshness horizon.
    const query = useQuery({ ...bulkQueryOptions(WARSINVOLVING.endpoint, args, false, 30_000), enabled: active });
    const [direction, setDirection] = useState<DirectionFilter>("All");
    const [search, setSearch] = useState("");
    const decoded = useMemo(() => {
        if (!query.data?.data) return null;
        try { return { result: adaptAllianceWars(query.data.data, allianceId, nationIds, period) }; }
        catch { return { error: true }; }
    }, [query.data?.data, allianceId, nationIds, period]);
    const result = decoded?.result;
    const wars = result?.wars;
    const counts = useMemo(() => {
        const result: Record<DirectionFilter, number> = { All: 0, Defensive: 0, Offensive: 0, Internal: 0 };
        for (const war of wars ?? []) { result.All++; result[war.direction]++; }
        return result;
    }, [wars]);
    const canCounter = !!session?.guild && !!session.guild_alliances?.includes(allianceId) &&
        (!period || !!wars?.some(war => counterTarget(war, allianceId, session, selected) !== null));
    const rows = useMemo(() => {
        const term = search.trim().toLowerCase();
        return (wars ?? []).filter(war => (direction === "All" || war.direction === direction) &&
            (!term || [war.side.id, war.side.name, war.opponent.id, war.opponent.name, war.opponent.warAllianceName, war.id]
                .some(value => String(value).toLowerCase().includes(term))))
            .map(war => toCells(war, counterTarget(war, allianceId, session, selected)));
    }, [wars, direction, search, allianceId, session, selected]);
    const { refetch } = query;
    const refresh = useCallback(() => { void refetch(); }, [refetch]);
    const changeDirection = useCallback((event: MouseEvent<HTMLButtonElement>) => {
        const next = event.currentTarget.dataset.direction as DirectionFilter;
        if (directions.includes(next)) setDirection(next);
    }, []);
    const changeSearch = useCallback((event: ChangeEvent<HTMLInputElement>) => setSearch(event.currentTarget.value), []);

    const applyMembers = useCallback((next: MemberChoice[]) => {
        setMembers(next);
        setEditing(false);
        if (members.length !== next.length || members.some((member, i) => member.id !== next[i].id)) {
            setDirection("All");
            setSearch("");
        }
    }, [members]);
    const allWars = useCallback(() => applyMembers([]), [applyMembers]);
    const edit = useCallback(() => setEditing(true), []);
    const cancel = useCallback(() => setEditing(false), []);
    const scopeName = members.length > 2
        ? members.slice(0, 2).map(member => member.name).join(", ") + ` +${members.length - 2}`
        : members.length ? members.map(member => member.name).join(", ") : "Entire alliance";

    const scope = <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5" role="group" aria-label="Wars involving">
        <span className="text-xs text-muted-foreground">Wars involving</span>
        <span className="min-w-0 break-words text-sm font-medium" title={members.length > 2 ? members.map(member => member.name).join(", ") : undefined}>{scopeName}</span>
        {!editing && <Button size="sm" variant="outline" onClick={edit} className="pointer-coarse:min-h-9">{members.length ? "Change members" : "Choose members"}</Button>}
        {members.length > 0 && <Button size="sm" variant="ghost" onClick={allWars} className="pointer-coarse:min-h-9">Entire alliance</Button>}
    </div>;
    const picker = editing && <MemberScopePicker allianceId={allianceId} members={members} onApply={applyMembers} onCancel={cancel} active={active} />;
    const periodControls = <div className="inline-flex flex-wrap items-center gap-0.5" role="group" aria-label="War period">
        <Button size="sm" variant="filter" aria-pressed={!period} onClick={showActive}>Active</Button>
        <Button size="sm" variant="filter" aria-pressed={!!period} aria-expanded={editingPeriod} onClick={toggleHistory}>{period ? `${period.from} – ${period.to}` : "History"}</Button>
    </div>;
    const controls = <>
        {scope}
        {periodControls}
        {lookup.trigger}
        {picker}
        <div className="inline-flex flex-wrap items-center gap-0.5 @md:border-l @md:pl-2" role="group" aria-label="War direction">
            {directions.filter(value => value !== "Internal" || counts.Internal > 0 || direction === "Internal").map(value =>
                <Button key={value} size="sm" variant="filter" aria-pressed={direction === value}
                    className="gap-1 px-1.5" data-direction={value} onClick={changeDirection}>
                    {value} <span className="tabular-nums">{counts[value]}</span>
                </Button>)}
        </div>
        <input type="search" aria-label="Filter wars" placeholder="Filter wars…" value={search} onChange={changeSearch}
            className="h-7 w-36 min-w-24 max-w-full rounded-md border border-input bg-background px-2 text-sm pointer-coarse:h-9" />
        <Button size="iconSm" variant="ghost" title="Refresh wars" aria-label="Refresh wars" onClick={refresh} disabled={query.isFetching} className="pointer-coarse:min-h-9 pointer-coarse:min-w-9">
            <RefreshCw className={"size-4 " + (query.isFetching ? "animate-spin" : "")} aria-hidden="true" />
        </Button>
    </>;

    return <section aria-label="Wars" className="@container min-w-0 space-y-1">
        {lookup.panel}
        {editingPeriod && <HistoryEditor key={historySeed ? historySeed.members.map(member => member.id).join(",") + historySeed.period.from : "scope"} period={historySeed?.period ?? period} scopeName={historySeed?.members.map(member => member.name).join(", ")} onApply={applyHistory} onCancel={cancelHistory} />}
        {(query.isError || decoded?.error || !result || counts.All === 0) && <div className="flex flex-wrap items-center gap-1.5">{scope}{periodControls}{lookup.trigger}{picker}</div>}
        {query.isError || decoded?.error ? <div role="alert" className="flex flex-wrap items-center gap-2 rounded-md border px-3 py-3 text-sm">
            Could not load wars.
            <Button size="sm" variant="outline" onClick={refresh} disabled={query.isFetching}>Retry</Button>
        </div> : !result ? <p role="status" className="px-2 py-4 text-sm text-muted-foreground">Loading wars…</p> : <>
        {result.partial && <div role="alert" className="text-sm text-amber-600 dark:text-amber-300">
            Some war data is unavailable.
        </div>}
        {counts.All === 0 ? <div className="flex flex-wrap items-center gap-2">
            <p className="mr-auto px-1 py-2 text-sm text-muted-foreground">{result.partial ? "No wars could be displayed." : period ? "No wars declared in this period." : members.length ? "No active wars for this selection." : "No active wars."}</p>
            <Button variant="ghost" size="sm" onClick={refresh} disabled={query.isFetching}>Refresh</Button>
        </div> : <>
            <InMemoryDataTable columnsInfo={canCounter ? columnsWithCounter : columnsBase} data={rows} getRowId={rowId}
                density="compact" sort={SORT} showIndexColumn={false} toolbarLeadingActions={controls} />
            {!rows.length && <p className="px-2 py-3 text-sm text-muted-foreground">No wars match these filters.</p>}
        </>}
        </>}
    </section>;
}

/** Drop comparison and affordances on account/server changes. */
export default function AllianceWars({ allianceId, active = true }: { allianceId: number; active?: boolean }) {
    const { scopeVersion, scopePending, scopeUnavailable } = useSession();
    if (scopePending) return <p role="status" className="p-2 text-sm text-muted-foreground">Loading active wars…</p>;
    if (scopeUnavailable) return <p role="alert" className="p-2 text-sm text-muted-foreground">Could not verify your session.</p>;
    return <AllianceWarsTable key={scopeVersion + ":" + allianceId} allianceId={allianceId} active={active} />;
}
