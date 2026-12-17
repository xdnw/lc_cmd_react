import { ContextualSubjectActionsButton } from "@/components/cmd/NationContextActionButtons";
import CoalitionPolicyButton from "@/pages/coalitions/CoalitionPolicyButton";
import { useCallback, useId, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowDownLeft, ArrowUpRight, ExternalLink, RefreshCw, Shield, Flag, Anchor, ArrowDown, ArrowUp } from "lucide-react";
import { useSession } from "@/components/api/SessionContext";
import EndpointWrapper from "@/components/api/bulkwrapper";
import AttackEstimateButton from "@/components/cmd/AttackEstimateButton";
import CommandLauncherButton from "@/components/cmd/CommandLauncherButton";
import WarRoomContinuation from "./WarRoomContinuation";
import OpponentLoginWatch from "./OpponentLoginWatch";
import BeigeReminderManagement from "./BeigeReminderManagement";
import { Button } from "@/components/ui/button";
import { MY_WARS, TABLE } from "@/lib/endpoints";
import { placeholder } from "@/lib/placeholders";
import { MilitaryQuantity, MilitaryUnitIcon } from "@/components/ui/military-presentation";
import { commafy, formatTimeRelative } from "@/utils/StringUtil";
import { bulkQueryOptions } from "@/lib/queries";
import type { WebMyWar, WebMyWars, WebTable, WebTarget } from "@/lib/apitypes";

const GAME = "https://politicsandwar.com";
export const UNIT_ROWS = [
    { label: "Soldiers", count: "soldier", cap: "soldier_cap", unit: "SOLDIER", path: "soldiers" },
    { label: "Tanks", count: "tank", cap: "tank_cap", unit: "TANK", path: "tanks" },
    { label: "Aircraft", count: "aircraft", cap: "aircraft_cap", unit: "AIRCRAFT", path: "aircraft" },
    { label: "Ships", count: "ship", cap: "ship_cap", unit: "SHIP", path: "navy" },
    { label: "Spies", count: "spies", cap: "spy_cap", unit: "SPIES", path: "spies" },
] as const;
const BUY_UNITS = [...UNIT_ROWS.map(row => row.unit), "MISSILE", "NUKE"] as const;
const BUY_COLUMNS = [placeholder("DBNation", "getid"), ...BUY_UNITS.map(unit => placeholder("DBNation", "getremainingunitbuy", { unit }))];
const format = commafy;

export function readRemainingBuys(table: WebTable | null | undefined, id: number): (number | null)[] | null {
    if (!table || table.cells.length !== 2 || Number(table.cells[1]?.[0]) !== id) return null;
    return BUY_UNITS.map((_, i) => {
        const value: unknown = table.cells[1]?.[i + 1];
        return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
    });
}

export function MyWarsSection() {
    const { session, isLoading, scopeUnavailable } = useSession();
    const nationId = session?.nation;
    if (scopeUnavailable) return null;
    if (!nationId) return isLoading ? null : <p className="p-2 text-sm">Link your nation to view your wars.</p>;
    return <EndpointWrapper endpoint={MY_WARS} args={{}}>
        {({ data }) => <OwnWarsResult wars={data} nationId={nationId} />}
    </EndpointWrapper>;
}

export function OwnWarsResult({ wars, nationId }: { wars: WebMyWars; nationId: number }) {
    if (wars.me?.id !== nationId) {
        return <div className="rounded border p-3">
            <p>Unable to load your wars.</p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
                <a className="underline" href={`${GAME}/nation/war/`}>View your wars in-game</a>
                <CommandLauncherButton commandPath={["who"]} initialValues={{ nationOrAlliances: `nation:${nationId}` }} variant="outline" size="sm">My nation and recruitment</CommandLauncherButton>
                <GameLink path="/nation/military/">Recruit in P&amp;W</GameLink>
            </div>
        </div>;
    }
    return <WarsComponent key={nationId} wars={wars} />;
}

function GameLink({ path, children, primary = false }: { path: string; children: React.ReactNode; primary?: boolean }) {
    return <Button variant={primary ? "default" : "outline"} size="sm" asChild>
        <a href={GAME + path} target="_blank" rel="noreferrer">{children}</a>
    </Button>;
}


type Fight = { war: WebMyWar; offensive: boolean };

function fightPositions({ war, offensive }: Fight) {
    return {
        ownMap: offensive ? war.att_map : war.def_map,
        enemyMap: offensive ? war.def_map : war.att_map,
        ownRes: offensive ? war.att_res : war.def_res,
        enemyRes: offensive ? war.def_res : war.att_res,
        ownFortified: offensive ? war.att_fortified : war.def_fortified,
        enemyFortified: offensive ? war.def_fortified : war.att_fortified,
        peace: offensive ? war.peace : -war.peace,
    };
}

type SideStatus = { label: string; accessible: string; kind: "control" | "blockade" | "fortify" | "peace"; icon: React.ReactNode };

function sideStatus(fight: Fight, own: boolean): SideStatus[] {
    const { war } = fight;
    const { ownFortified, enemyFortified, peace } = fightPositions(fight);
    const side = own ? "You" : "Opponent";
    const relative = own ? 1 : -1;
    const statuses: SideStatus[] = [];
    if (war.blockade === -relative) statuses.push({ label: "Blockaded", accessible: own ? "You are blockaded" : "Opponent blockaded", kind: "blockade", icon: <Anchor className="size-3 shrink-0" aria-hidden="true" /> });
    if (war.ac === relative) statuses.push({ label: "Air control", accessible: own ? "Your air control" : "Opponent air control", kind: "control", icon: <MilitaryUnitIcon unit="AIRCRAFT" /> });
    if (war.gc === relative) statuses.push({ label: "Ground control", accessible: own ? "Your ground control" : "Opponent ground control", kind: "control", icon: <MilitaryUnitIcon unit="SOLDIER" /> });
    if (own ? ownFortified : enemyFortified) statuses.push({ label: "Fortified", accessible: side + " fortified", kind: "fortify", icon: <Shield className="size-3 shrink-0" aria-hidden="true" /> });
    if (peace === relative) statuses.push({ label: "Peace offered", accessible: side + " offered peace", kind: "peace", icon: <Flag className="size-3 shrink-0" aria-hidden="true" /> });
    return statuses;
}


const ALL_UNITS = [
    ...UNIT_ROWS.filter(row => row.count !== "spies"),
    { label: "Missiles", count: "missile", cap: null, unit: "MISSILE", path: "missiles" },
    { label: "Nukes", count: "nuke", cap: null, unit: "NUKE", path: "missiles" },
    UNIT_ROWS[4],
] as const;

const SCAN_UNITS = ALL_UNITS.filter(row => row.count !== "spies");

// Positions describe this war; unit counts describe the nation, so the
// player's six public counts need only one reference row.
const SCAN_LAYOUT = "grid grid-cols-[minmax(0,1.35fr)_minmax(0,.75fr)_minmax(0,.75fr)] items-start gap-x-1.5 gap-y-0.5 @min-[760px]/wars:grid-cols-[minmax(9rem,1.1fr)_minmax(6rem,.75fr)_minmax(6rem,.75fr)_minmax(17rem,1.7fr)] @min-[760px]/wars:gap-x-3";
const INVENTORY_LAYOUT = "col-span-3 min-w-0 @min-[760px]/wars:col-span-1";

function InventoryStrip({ nation, own = false, icons = !nation }: { nation?: WebTarget; own?: boolean; icons?: boolean }) {
    return <div className="grid min-w-0 grid-cols-6 items-center gap-x-1 text-right text-xs tabular-nums">
        {SCAN_UNITS.map(row => <div key={row.unit} className="flex min-w-0 flex-col items-end justify-center gap-0.5">
            {icons && <span className="leading-none"><MilitaryUnitIcon unit={row.unit} label={row.label} /></span>}
            {nation && <MilitaryQuantity compact value={nation[row.count]} label={`${own ? "Your" : "Opponent"} ${row.label.toLowerCase()}`} />}
        </div>)}
    </div>;
}

function FightPosition({ label, map, resistance, statuses, own, compact = false }: { label: string; map: number; resistance: number; statuses: SideStatus[]; own: boolean; compact?: boolean }) {
    return <div className={`min-w-0 self-stretch tabular-nums ${compact ? "@min-[760px]/wars:grid @min-[760px]/wars:grid-cols-[auto_minmax(0,1fr)] @min-[760px]/wars:items-center @min-[760px]/wars:gap-x-1.5 @min-[760px]/wars:content-start" : ""}`}>
        <div className={`flex items-baseline justify-between gap-1 text-xs ${compact ? "justify-start" : ""}`}>
            <span className={compact ? "sr-only" : "font-medium text-muted-foreground"}>{label}</span>
            <span><strong className="text-sm">{map}</strong> <span className="text-muted-foreground">MAP</span></span>
        </div>
        <div className={`mt-0.5 flex items-center gap-1.5 ${compact ? "@min-[760px]/wars:mt-0" : ""}`}>
            <span className="h-1.5 min-w-3 flex-1 overflow-hidden rounded-full bg-muted" aria-hidden="true"><span className={`block h-full rounded-full ${resistance <= 30 ? "bg-amber-500" : own ? "bg-sky-500" : "bg-slate-400 dark:bg-slate-300"}`} style={{ width: `${Math.min(100, Math.max(0, resistance))}%` }} /></span>
            <span className="text-xs font-medium" aria-label={`${label} resistance ${resistance}`}>{resistance}%</span>
        </div>
        {statuses.length > 0 && <div className={`mt-1 flex flex-wrap gap-x-1.5 gap-y-0.5 ${compact ? "@min-[760px]/wars:col-span-2 @min-[760px]/wars:mt-0.5" : ""}`}>
            {statuses.map(status => <span key={status.label} aria-label={status.accessible} title={status.accessible} className={`inline-flex items-center gap-0.5 text-xs leading-tight ${status.kind === "blockade" ? own ? "font-semibold text-amber-700 dark:text-amber-300" : "font-medium text-sky-700 dark:text-sky-300" : status.kind === "peace" ? "text-emerald-700 dark:text-emerald-300" : status.kind === "control" ? own ? "text-sky-700 dark:text-sky-300" : "text-amber-700 dark:text-amber-300" : "text-muted-foreground"}`}>
                {status.icon}<span className={compact && status.kind !== "blockade" ? "sr-only @min-[760px]/wars:not-sr-only" : ""}>{compact && status.kind === "blockade" ? <><span className="@min-[760px]/wars:hidden">Blocked</span><span className="hidden @min-[760px]/wars:inline">{status.label}</span></> : status.label}</span>
            </span>)}
        </div>}
    </div>;
}

function OpponentActivity({ target, activity }: { target: WebTarget; activity: string | null }) {
    return <div className="flex flex-wrap items-center gap-x-1.5 text-[11px] text-muted-foreground">
        <span aria-label={`${target.off} offensive and ${target.def} defensive active wars`} title="Active offensive / defensive wars"><span className="tabular-nums font-medium text-foreground/90">{target.off}/{target.def}</span> O/D</span>
        {activity && <span title="Last active" aria-label={`Last active ${activity}`}>{activity}</span>}
    </div>;
}

function opponentActivity(target: WebTarget) {
    return Number.isFinite(target.active_ms) && target.active_ms > 0 && target.active_ms <= Date.now()
        ? formatTimeRelative(target.active_ms, 1) : null;
}

function OpponentIdentity({ fight, activity }: { fight: Fight; activity: string | null }) {
    const { war, offensive } = fight;
    const { target } = war;
    return <div className="min-w-0 text-xs leading-tight">
        <div className="flex min-w-0 items-center gap-1">
            {offensive ? <ArrowUpRight className="size-3.5 shrink-0 text-muted-foreground" aria-label="Offensive"><title>Offensive war</title></ArrowUpRight> : <ArrowDownLeft className="size-3.5 shrink-0 text-amber-700 dark:text-amber-300" aria-label="Defensive"><title>Defensive war</title></ArrowDownLeft>}
            <span className="min-w-0 truncate text-sm font-semibold" title={target.nation}>{target.nation}</span>
        </div>
        <div className="flex min-w-0 items-center gap-x-1 text-muted-foreground">
            <span className="min-w-0 truncate" title={target.alliance_id ? target.alliance : "No alliance"}>{target.alliance_id ? target.alliance : "No alliance"}</span>
            <span className="shrink-0" title={`${target.cities} cities`}>{target.cities} cities</span>
        </div>
        <OpponentActivity target={target} activity={activity} />
    </div>;
}

function FightRow({ fight, selected, onSelect }: { fight: Fight; selected: boolean; onSelect: (id: number) => void }) {
    const { war, offensive } = fight;
    const { ownMap, enemyMap, ownRes, enemyRes } = fightPositions(fight);
    const own = sideStatus(fight, true);
    const enemy = sideStatus(fight, false);
    const description = useId();
    const { target } = war;
    const activity = opponentActivity(target);
    const inventory = SCAN_UNITS.map(row => `${row.label}: ${Number.isFinite(target[row.count]) ? commafy(target[row.count]) : "unknown"}`).join(", ");
    const select = useCallback(() => onSelect(war.id), [onSelect, war.id]);
    return <div className={`relative flex items-stretch border-b border-l-3 last:border-b-0 ${selected ? "border-l-primary bg-primary/10" : "border-l-transparent hover:bg-muted/40"}`}>
        <button type="button" onClick={select} data-fight-id={war.id} aria-pressed={selected} aria-label={`Select war with ${war.target.nation}`} aria-describedby={description}
            className={`${SCAN_LAYOUT} min-w-0 flex-1 px-1.5 py-1.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring`}>
            <span id={description} className="sr-only">{offensive ? "Offensive" : "Defensive"} war. {target.alliance_id ? target.alliance : "No alliance"}, {target.cities} cities, {target.off} offensive and {target.def} defensive active wars. {activity && `Last active ${activity}. `}You: {ownMap} MAP, {ownRes}% resistance. Opponent: {enemyMap} MAP, {enemyRes}% resistance. {[...own, ...enemy].map(status => status.accessible).join(". ")}. Opponent military: {inventory}.</span>
            <OpponentIdentity fight={fight} activity={activity} />
            <FightPosition label="You" map={ownMap} resistance={ownRes} statuses={own} own compact />
            <div className="min-w-0 border-l border-border/80 pl-1.5"><FightPosition label="Opponent" map={enemyMap} resistance={enemyRes} statuses={enemy} own={false} compact /></div>
            <div className={`${INVENTORY_LAYOUT} border-t border-border/50 pt-0.5 @min-[760px]/wars:border-t-0 @min-[760px]/wars:border-l @min-[760px]/wars:pl-2 @min-[760px]/wars:pt-1`}>
                <InventoryStrip nation={war.target} />
            </div>
        </button>
        <div className="flex shrink-0 items-start pt-1 @min-[760px]/wars:items-center @min-[760px]/wars:pt-0">
            <Button asChild variant="ghost" size="iconSm" className="text-muted-foreground [@media(pointer:coarse)]:size-9">
                <a href={`${GAME}/nation/war/timeline/war=${war.id}`} target="_blank" rel="noreferrer" aria-label={`Open war with ${war.target.nation} in P&W`} title="War timeline in P&W"><ExternalLink className="size-3.5" aria-hidden="true" /></a>
            </Button>
        </div>
    </div>;
}

function FightScan({ fights, selected, me, onSelect }: { fights: Fight[]; selected?: Fight; me: WebTarget; onSelect: (id: number) => void }) {
    return <div className="overflow-hidden rounded-md border" aria-label="Active wars">
        <div className={`${SCAN_LAYOUT} border-b border-border/80 bg-muted/30 py-1 pl-2.25 pr-8 text-xs font-medium text-muted-foreground [@media(pointer:coarse)]:pr-10`}>
            <span>War</span>
            <span>You</span>
            <span>Opponent</span>
            <div className={`${INVENTORY_LAYOUT} @min-[760px]/wars:pl-2`}>
                <div className="flex items-baseline justify-between gap-1 text-[11px]"><span>Units</span><span>Your reference ↓</span></div>
                <InventoryStrip nation={me} own icons />
            </div>
        </div>
        {fights.map(fight => <FightRow key={fight.war.id} fight={fight} selected={selected?.war.id === fight.war.id} onSelect={onSelect} />)}
    </div>;
}

function MilitaryComparison({ wars, enemy, backToSelected }: { wars: WebMyWars; enemy?: WebTarget; backToSelected?: () => void }) {
    const [showBuys, setShowBuys] = useState(false);
    // The one own-subject read stays mounted across fight selection.
    const query = useQuery({
        ...bulkQueryOptions(TABLE.endpoint, { type: "DBNation", selection_str: String(wars.me.id), columns: BUY_COLUMNS }, undefined, 10_000),
        enabled: showBuys,
        retry: false,
    });
    const buys = readRemainingBuys(query.data?.data, wars.me.id);
    const unavailable = showBuys && !query.isFetching && buys == null;
    const toggleBuys = useCallback(() => setShowBuys(previous => !previous), []);
    const { refetch } = query;
    const refreshBuys = useCallback(() => { void refetch(); }, [refetch]);
    return <section aria-label="Your military">
        <div className="mb-1 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5"><h3 className="min-w-0 font-semibold">{enemy ? "Military comparison" : "Military"}</h3>{backToSelected && <Button variant="ghost" size="sm" onClick={backToSelected} className="text-muted-foreground @min-[800px]/wars:hidden"><ArrowUp className="size-3.5" aria-hidden="true" /> Selected fight</Button>}</div>
        <table className="w-full table-fixed text-sm tabular-nums">
            <colgroup>
                <col className={enemy ? "w-[29%]" : "w-[34%]"} />
                <col className={enemy ? "w-[28%]" : "w-[38%]"} />
                {enemy && <col className="w-[22%]" />}
                <col />
            </colgroup>
            <thead className="text-xs text-muted-foreground"><tr className="border-b">
                <th scope="col" className="py-1 text-left font-normal">Unit</th>
                <th scope="col" className="py-1 pr-1 text-right font-medium">You / cap</th>
                {enemy && <th scope="col" className="py-1 text-right font-medium">Opponent</th>}
                <th scope="col" className="py-1 pl-1 text-right font-medium">
                    <div className="flex flex-col items-end gap-0.5">
                        <a href={GAME + "/nation/military/"} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 py-0.5 text-xs font-medium text-primary hover:underline">Recruit <ExternalLink className="size-3" aria-hidden="true" /></a>
                        <div className="flex flex-wrap items-center justify-end gap-0.5">
                            <Button variant={showBuys ? "secondary" : "outline"} size="sm" aria-pressed={showBuys} aria-label={showBuys ? "Hide daily buys" : "Est. daily buys"} title={showBuys ? "Hide daily buy estimates" : "Estimate remaining daily buys"} className="h-7 px-1 text-[11px] sm:px-1.5 sm:text-xs" onClick={toggleBuys}>{showBuys ? <><span className="sm:hidden">Est. left</span><span className="hidden sm:inline">Est. buys left</span></> : "Est. buys"}</Button>
                            {showBuys && <Button variant="ghost" size="iconSm" aria-label="Refresh buys" title="Refresh estimates" className="shrink-0" disabled={query.isFetching} onClick={refreshBuys}><RefreshCw className={`size-3.5 ${query.isFetching ? "animate-spin" : ""}`} aria-hidden="true" /></Button>}
                        </div>
                    </div>
                </th>
            </tr></thead>
            <tbody>{ALL_UNITS.map(row => {
                const estimate = buys?.[BUY_UNITS.indexOf(row.unit)];
                return <tr key={row.count} className="border-b last:border-b-0">
                    <th scope="row" className="py-1 text-left font-medium">
                        <span className="flex items-center gap-1 text-xs sm:gap-2 sm:text-sm"><MilitaryUnitIcon unit={row.unit} />{row.label}</span>
                    </th>
                    <td className="py-1 pr-1 text-right leading-tight">
                        <span className="font-semibold"><MilitaryQuantity value={wars.me[row.count]} /></span>
                        {row.cap && <span className="block text-xs text-muted-foreground sm:inline"> / <MilitaryQuantity value={wars[row.cap]} /></span>}
                    </td>
                    {enemy && <td className="py-1 text-right"><MilitaryQuantity value={row.count === "spies" ? null : enemy[row.count]} /></td>}
                    <td className="text-right">
                        <a className="inline-flex min-h-6 min-w-7 items-center justify-end gap-1 rounded px-1 text-xs font-medium no-underline! text-foreground! hover:bg-muted hover:underline! focus-visible:ring-2 focus-visible:ring-ring [@media(pointer:coarse)]:min-h-8 sm:text-sm"
                            href={`${GAME}/nation/military/${row.path}/`} target="_blank" rel="noreferrer"
                            aria-label={`Recruit ${row.label.toLowerCase()} in P&W${showBuys ? query.isFetching ? ", estimating" : estimate == null ? ", estimate unavailable" : `, ${format(estimate)} estimated buys left` : ""}`}>
                            {showBuys ? <span aria-label={estimate == null && !query.isFetching ? "Estimate unavailable" : undefined}>{query.isFetching ? "…" : estimate == null ? "—" : format(estimate)}</span> : null}
                            <ExternalLink className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                        </a>
                    </td>
                </tr>;
            })}</tbody>
        </table>
        {unavailable && <div className="flex items-center justify-end gap-2 text-xs text-muted-foreground" role="status">Buy estimates unavailable.</div>}
    </section>;
}

function BlockadeActions({ blocked }: { blocked: boolean }) {
    return <div className="flex flex-wrap items-center gap-1">
        {blocked && <CommandLauncherButton commandPath={["war", "blockade", "request"]} variant="outline" size="sm" className="px-1.5 text-amber-700 dark:text-amber-300 [@media(pointer:coarse)]:min-h-8"><Anchor className="size-3.5" aria-hidden="true" />Request blockade help</CommandLauncherButton>}
        <CommandLauncherButton commandPath={["war", "blockade", "cancelrequest"]} variant="ghost" size="sm" className="px-1.5 text-muted-foreground [@media(pointer:coarse)]:min-h-8">{blocked ? "Cancel request" : "Cancel blockade request"}</CommandLauncherButton>
    </div>;
}

const CONVENTIONAL_ATTACKS = [
    { label: "Ground", path: "groundbattle", unit: "SOLDIER" },
    { label: "Airstrike", path: "airstrike", unit: "AIRCRAFT" },
    { label: "Naval", path: "navalbattle", unit: "SHIP" },
] as const;

// The full military/recruitment comparison sits beside the attack controls on
// wide screens. On narrower screens carry just the conventional forces into
// the focused fight, not a second recruitment table or prediction.
function FocusedForces({ me, enemy }: { me: WebTarget; enemy: WebTarget }) {
    const units = UNIT_ROWS.filter(row => row.count !== "spies");
    return <div className="grid grid-cols-[3.5rem_repeat(4,minmax(0,1fr))] items-center gap-x-1 gap-y-0.5 border-t pt-1 text-right text-xs tabular-nums @min-[800px]/wars:hidden" aria-label="Selected fight forces">
        <span />
        {units.map(row => <span key={row.unit} className="justify-self-end"><MilitaryUnitIcon unit={row.unit} label={row.label} /></span>)}
        <span className="text-left text-muted-foreground">You</span>
        {units.map(row => <MilitaryQuantity key={row.unit} compact value={me[row.count]} label={`Your ${row.label.toLowerCase()} in military comparison`} />)}
        <span className="text-left text-muted-foreground">Opponent</span>
        {units.map(row => <MilitaryQuantity key={row.unit} compact value={enemy[row.count]} label={`Opponent ${row.label.toLowerCase()} in military comparison`} />)}
    </div>;
}

function FightActions({ me, fight, blockaders, backToFight, toMilitary, showScan }: { me: WebTarget; fight: Fight; blockaders: Fight[]; backToFight: () => void; toMilitary: () => void; showScan: boolean }) {
    const { war, offensive } = fight;
    const reasons = Object.entries(war.beigeReasons ?? {});
    const { ownMap, enemyMap, ownRes, enemyRes } = fightPositions(fight);
    return <div className="min-w-0 space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
            <div className="min-w-0">
                <h3 className="flex items-center gap-1 text-lg font-semibold leading-tight">
                    {offensive ? <ArrowUpRight className="size-4 text-muted-foreground" aria-label="Offensive war" /> : <ArrowDownLeft className="size-4 text-amber-700 dark:text-amber-300" aria-label="Defensive war" />}
                    <a className="hover:underline" href={`${GAME}/nation/id=${war.target.id}`} target="_blank" rel="noreferrer">{war.target.nation} <ExternalLink className="inline size-3 text-muted-foreground" aria-hidden="true" /></a>
                </h3>
                <div className="text-xs text-muted-foreground">{war.target.alliance_id ? <a href={`${GAME}/alliance/id=${war.target.alliance_id}`} target="_blank" rel="noreferrer" className="hover:underline">{war.target.alliance}</a> : "No alliance"} · {war.target.cities} cities</div>
                {!showScan && <OpponentActivity target={war.target} activity={opponentActivity(war.target)} />}
                {war.target.alliance_id > 0 && <CoalitionPolicyButton id={war.target.alliance_id} name={war.target.alliance} />}
            </div>
            <div className="flex flex-wrap items-center gap-1">
                <WarRoomContinuation key={`war-room-${war.target.id}`} enemyId={war.target.id} enemyName={war.target.nation} />
                <OpponentLoginWatch enemyId={war.target.id} enemyName={war.target.nation} />
                <ContextualSubjectActionsButton key={war.id} context={{kind: "war", id: war.id, name: `War with ${war.target.nation}`}} />
                <GameLink path={`/nation/war/timeline/war=${war.id}`} primary>Open war in P&amp;W <ExternalLink className="size-3" aria-hidden="true" /></GameLink>
            </div>
        </div>
        <div className={`grid grid-cols-2 gap-x-3 gap-y-1 rounded-md bg-muted/40 px-2 py-1.5 ${showScan ? "@min-[800px]/wars:hidden" : ""}`}>
            <FightPosition label="You" map={ownMap} resistance={ownRes} statuses={sideStatus(fight, true)} own />
            <div className="min-w-0 border-l border-border/80 pl-2"><FightPosition label="Opponent" map={enemyMap} resistance={enemyRes} statuses={sideStatus(fight, false)} own={false} /></div>
            <div className="col-span-2 @min-[800px]/wars:hidden"><FocusedForces me={me} enemy={war.target} /></div>
        </div>
        {blockaders.length > 0 && <div className="border-l-2 border-amber-500/70 bg-amber-500/8 px-2 py-1">
            <div className="flex flex-wrap items-baseline gap-x-1 text-xs text-amber-800 dark:text-amber-200">
                <Anchor className="size-3.5 self-center" aria-hidden="true" /><strong>Blockaded</strong><span>by {blockaders.map(({ war }) => war.target.nation).join(", ")}</span>
            </div>
            <BlockadeActions blocked />
        </div>}
        <div>
            <div className="mb-1 flex flex-wrap items-center justify-between gap-1">
                <h4 className="text-sm font-medium">Attacks</h4>
                <AttackEstimateButton key={war.id} actor={me} enemy={war.target} currentWar={fight} />
            </div>
            <div className="grid grid-cols-3 gap-1.5">
                {CONVENTIONAL_ATTACKS.map(({ label, path, unit }) =>
                    <Button key={path} asChild variant="outline" size="sm" className="[@media(pointer:coarse)]:min-h-9">
                        <a href={`${GAME}/nation/war/${path}/war=${war.id}`} target="_blank" rel="noreferrer"><MilitaryUnitIcon unit={unit} />{label}<ExternalLink className="size-3 text-muted-foreground @max-[360px]/wars:hidden" aria-hidden="true" /></a>
                    </Button>)}
            </div>
            <div className="mt-0.5 grid grid-cols-2 gap-1.5">
                <div className="min-w-0">
                    <a href={`${GAME}/nation/war/missile/war=${war.id}`} target="_blank" rel="noreferrer" className="inline-flex min-h-6 items-center gap-1 rounded px-1.5 text-sm [@media(pointer:coarse)]:min-h-8 text-primary hover:bg-muted hover:underline focus-visible:ring-2 focus-visible:ring-ring"><MilitaryUnitIcon unit="MISSILE" />Missile <ExternalLink className="size-3 text-muted-foreground" aria-hidden="true" /></a>
                    {war.iron_dome && <span className="block px-1.5 text-xs text-muted-foreground">Opponent Iron Dome</span>}
                </div>
                <div className="min-w-0">
                    <a href={`${GAME}/nation/war/nuke/war=${war.id}`} target="_blank" rel="noreferrer" className="inline-flex min-h-6 items-center gap-1 rounded px-1.5 text-sm [@media(pointer:coarse)]:min-h-8 text-primary hover:bg-muted hover:underline focus-visible:ring-2 focus-visible:ring-ring"><MilitaryUnitIcon unit="NUKE" />Nuke <ExternalLink className="size-3 text-muted-foreground" aria-hidden="true" /></a>
                    {war.vds && <span className="block px-1.5 text-xs text-muted-foreground"><span title="Opponent Vital Defense System">Opponent VDS</span></span>}
                </div>
            </div>
        </div>
        {offensive && reasons.length > 0 && <details className="text-xs"><summary className="cursor-pointer font-medium">Beige policy ({reasons.length})</summary>
            <ul className="mt-1 list-disc space-y-1 pl-4">{reasons.map(([key, value]) => <li key={key}>{value || key}</li>)}</ul>
        </details>}
        {showScan && <div className="flex flex-wrap items-center justify-between gap-1">
            <Button variant="ghost" size="sm" onClick={backToFight} className="text-muted-foreground [@media(pointer:coarse)]:min-h-8"><ArrowDown className="size-3.5 @min-[800px]/wars:rotate-180" aria-hidden="true" /> Back to fights</Button>
            <Button variant="ghost" size="sm" onClick={toMilitary} className="text-muted-foreground @min-[800px]/wars:hidden [@media(pointer:coarse)]:min-h-8">Military &amp; recruit <ArrowDown className="size-3.5" aria-hidden="true" /></Button>
        </div>}
    </div>;
}

export function WarsComponent({ wars }: { wars: WebMyWars }) {
    const fights: Fight[] = [...wars.offensives.map(war => ({ war, offensive: true })), ...wars.defensives.map(war => ({ war, offensive: false }))];
    const showScan = fights.length > 1;
    const blockaders = fights.filter(({ war }) => war.blockade === -1);
    const [selectedId, setSelectedId] = useState<number | undefined>(() => blockaders[0]?.war.id ?? fights[0]?.war.id);
    const selected = fights.find(({ war }) => war.id === selectedId) ?? blockaders[0] ?? fights[0];
    const detailRef = useRef<HTMLDivElement>(null);
    const scanRef = useRef<HTMLDivElement>(null);
    const militaryRef = useRef<HTMLDivElement>(null);
    const toMilitary = useCallback(() => { militaryRef.current?.focus(); }, []);
    const toSelected = useCallback(() => { detailRef.current?.focus(); }, []);
    const selectFight = useCallback((id: number) => {
        setSelectedId(id);
        // Reveal the response when selection happens below it. On a wide
        // display there is no need to move a visible detail or the scan.
        requestAnimationFrame(() => {
            const detail = detailRef.current;
            if (detail && detail.clientWidth > 0) {
                const rect = detail.getBoundingClientRect();
                if (rect.top < 0 || rect.top > window.innerHeight - 160) {
                    detail.focus({ preventScroll: true });
                    detail.scrollIntoView({ block: "start" });
                }
            }
        });
    }, []);
    const backToFight = useCallback(() => {
        scanRef.current?.querySelector<HTMLButtonElement>(`[data-fight-id="${selected?.war.id}"]`)?.focus();
    }, [selected?.war.id]);
    return <section className="@container/wars min-w-0 space-y-2" aria-label="Your wars">
        <div className="flex flex-wrap items-center justify-between gap-1">
            <h2 className="text-base font-semibold">{fights.length ? `${fights.length} Active ${fights.length === 1 ? "War" : "Wars"}` : "Your wars"}</h2>
            <div className="flex flex-wrap items-center gap-1">
                {fights.length > 0 && <BeigeReminderManagement ownId={wars.me.id} />}
                <GameLink path="/nation/war/">Wars in P&amp;W <ExternalLink className="size-3" aria-hidden="true" /></GameLink>
            </div>
        </div>
        {selected ? <div className="grid min-w-0 items-start gap-y-2 @min-[800px]/wars:grid-cols-[minmax(17rem,.95fr)_minmax(0,1.25fr)] @min-[800px]/wars:gap-x-4">
            {showScan && <div ref={scanRef} className="order-2 min-w-0 @min-[800px]/wars:order-1 @min-[800px]/wars:col-span-2">
                <FightScan fights={fights} selected={selected} me={wars.me} onSelect={selectFight} />
            </div>}
            <div ref={detailRef} role="region" tabIndex={-1} aria-label={`Selected fight with ${selected.war.target.nation}`} className="order-1 min-w-0 scroll-mt-2 rounded-md border border-primary/30 bg-card/50 p-2 @min-[800px]/wars:order-2 @min-[800px]/wars:rounded-none @min-[800px]/wars:border-0 @min-[800px]/wars:bg-transparent @min-[800px]/wars:px-0 @min-[800px]/wars:py-1">
                <FightActions key={selected.war.id} me={wars.me} fight={selected} blockaders={blockaders} backToFight={backToFight} toMilitary={toMilitary} showScan={showScan} />
            </div>
            <div ref={militaryRef} tabIndex={-1} aria-label="Military and recruitment" className="order-3 min-w-0 scroll-mt-2 rounded-md border bg-card/40 p-2 @min-[800px]/wars:rounded-none @min-[800px]/wars:border-0 @min-[800px]/wars:border-l @min-[800px]/wars:bg-transparent @min-[800px]/wars:py-1 @min-[800px]/wars:pl-3 @min-[800px]/wars:pr-0"><MilitaryComparison wars={wars} enemy={selected.war.target} backToSelected={showScan ? toSelected : undefined} /></div>
        </div> : <>
            <p className="text-sm text-muted-foreground">You currently have no wars</p>
            <div className="rounded-md border bg-background/50 p-3"><MilitaryComparison wars={wars} /></div>
        </>}
        {!blockaders.length && <BlockadeActions blocked={false} />}
    </section>;
}
