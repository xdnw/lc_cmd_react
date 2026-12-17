import { useMemo, useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { TABLE } from "@/lib/endpoints";
import { bulkQueryOptions } from "@/lib/queries";
import { placeholderColumns } from "@/lib/placeholders";
import { ExternalLink, ShieldAlert, LockKeyhole, ArrowLeft, ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useSession } from "@/components/api/SessionContext";
import { usePermission } from "@/utils/PermUtil";
import EnemyWarActions from "@/pages/a2/alliance/EnemyWarActions";
import { MilitaryUnitIcon, MilitaryQuantity } from "@/components/ui/military-presentation";
import { formatResourceMapText, parseResourceMap } from "@/components/ui/resourceMap";
import { formatResourceQuantity } from "@/components/ui/resourceQuantity";
import FinderNationInspect from "./FinderNationInspect";
import { blockadeRelatedNationIds, parseBlockadeResult, type BlockadeStrength, type Blockader } from "./blockadeResult";
import type { CommandActionResult } from "@/components/cmd/useCommandExecution";

const units = [["SOLDIER", "soldiers", "Soldiers"], ["TANK", "tanks", "Tanks"], ["AIRCRAFT", "aircraft", "Aircraft"]] as const;
const fallbackName = (id: number) => "Nation #" + id;
const NAME_COLUMNS = placeholderColumns("DBNation", ["getid", "getname", "getalliance_id", "getalliancename"]);
const unavailableIds = (text: string) => text.replace(/^- \d+ blockading not in range /, "");
const fundsPrefix = "Funds wanted:";
function heldFundsText(text: string): string | undefined {
    if (!text.startsWith(fundsPrefix)) return;
    const raw = text.slice(fundsPrefix.length).trim();
    if (formatResourceMapText(raw) === "—") return;
    return Object.entries(parseResourceMap(raw)).map(([key, amount]) =>
        key === "money" ? formatResourceQuantity(key, amount) : key + " " + formatResourceQuantity(key, amount)).join(" · ") || "0";
}

function RequestCue({ request }: { request: string }) {
    const funds = heldFundsText(request);
    return <div className="sticky left-0 flex max-w-[calc(100cqw-1rem)] items-start gap-1.5 text-xs">
        {funds !== undefined ? <LockKeyhole className="mt-0.5 size-3.5 shrink-0 text-amber-500" /> : <ShieldAlert className="mt-0.5 size-3.5 shrink-0 text-amber-500" />}
        <span className="min-w-0 whitespace-pre-wrap break-words"><span className="font-medium text-amber-500">{funds !== undefined ? "Held funds:" : "Help requested:"}</span> {funds ?? request}</span>
    </div>;
}

function Strength({ nation }: { nation: BlockadeStrength }) {
    return <>
        {units.map(([unit, key]) => <td key={unit} className="px-1.5 text-right"><MilitaryQuantity value={nation[key]} compact /></td>)}
        <td className="px-1.5 text-right tabular-nums">{nation.cities}</td>
        <td className="px-1.5 text-right tabular-nums">{nation.score.toLocaleString()}</td>
        <td className="px-1.5 text-right tabular-nums">{nation.off}/{nation.def}</td>
    </>;
}

function Odds({ enemy }: { enemy: Blockader }) {
    return <div className="space-y-0.5 py-0.5 text-right tabular-nums">
        <div className="font-semibold">{enemy.odds}%</div>
        <div className="ml-auto h-1 w-12 overflow-hidden rounded-full bg-muted" aria-hidden="true">
            <div className="h-full bg-primary" style={{ width: enemy.odds + "%" }} />
        </div>
        {enemy.otherOdds !== undefined && <div className="whitespace-nowrap text-[10px] text-muted-foreground" title="Estimated odds using the largest fleet among this blockader’s active war opponents">{enemy.otherOdds}% max fleet</div>}
    </div>;
}

function TargetActions({ id, name, canCounter }: { id: number; name: string; canCounter: boolean }) {
    return <div className="inline-flex items-center justify-center gap-0.5 whitespace-nowrap">
        {canCounter && <EnemyWarActions id={id} name={name} directWar />}
        <Button asChild variant="ghost" size="sm" className="gap-0.5 px-1 text-primary pointer-coarse:min-h-8">
            <a href={"https://politicsandwar.com/nation/war/declare/id=" + id} target="_blank" rel="noreferrer"
                aria-label={"Declare on " + name + " in P&W"}>Declare <ExternalLink className="hidden size-3 @min-[695px]/blockade:inline" aria-hidden="true" /></a>
        </Button>
    </div>;
}

export default function BlockadeFinderResult({ result, values, draftChanged, children }: {
    result: CommandActionResult; values: Record<string, string | string[]>; draftChanged: boolean; children: ReactNode;
}) {
    const { session } = useSession();
    const helperId = session?.nation;
    const helper = session?.nation_name || (helperId ? `Nation #${helperId}` : "Your nation");
    const allies = useMemo(() => parseBlockadeResult(result.messages), [result.messages]);
    const hasContext = !!session?.guild && !!helperId;
    const { permission } = usePermission(["war", "counter", "nation"], { enabled: !!allies && hasContext });
    const canCounter = permission?.success === true;
    // One bounded identity read for returned nations and related blockaders/victims.
    // The command remains the authority for military and matchup facts.
    const ids = useMemo(() => [...new Set(allies?.flatMap(ally => [ally.id,
        ...(ally.unavailable ? blockadeRelatedNationIds(unavailableIds(ally.unavailable)) ?? [] : []),
        ...ally.enemies.flatMap(enemy => [enemy.id, ...(blockadeRelatedNationIds(enemy.also) ?? [])])]) ?? [])].sort((a, b) => a - b), [allies]);
    const namesQuery = useQuery({ ...bulkQueryOptions(TABLE.endpoint, {type: "DBNation", selection_str: ids.join(","), columns: NAME_COLUMNS}), enabled: ids.length > 0, retry: false });
    const names = useMemo(() => {
        const requested = new Set(ids);
        const byId = new Map<number, {name: string; allianceId: number; alliance: string}>();
        for (const row of namesQuery.data?.data?.cells?.slice(1) ?? []) {
            if (Array.isArray(row) && requested.has(Number(row[0])) && typeof row[1] === "string") byId.set(Number(row[0]), {name: row[1], allianceId: Number(row[2]), alliance: String(row[3] ?? "")});
        }
        return byId;
    }, [ids, namesQuery.data?.data]);
    const nationLabel = (id: number) => names.get(id)?.name || fallbackName(id);
    const relatedNames = (text: string) => blockadeRelatedNationIds(text)?.map(nationLabel).join(", ") ?? text;
    const tableScroll = useRef<HTMLDivElement>(null);
    const [scrolled, setScrolled] = useState(false);
    function moveComparison() {
        const el = tableScroll.current;
        if (!el) return;
        if (scrolled) { el.scrollTo({left: 0}); return; }
        const start = el.querySelector("[data-military-start]");
        const identity = el.querySelector("[data-identity-column]");
        if (start && identity) el.scrollTo({left: Math.max(0, start.getBoundingClientRect().left - el.getBoundingClientRect().left + el.scrollLeft - identity.getBoundingClientRect().width)});
    }
    if (!allies) return children;
    return <section className="@container/blockade min-w-0 space-y-1.5" aria-label="Blockade assistance results">
        <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
            <h3 className="text-sm font-semibold">{allies.length} {allies.length === 1 ? "ally" : "allies"} to assist</h3>
            <span className="ml-auto text-xs text-muted-foreground"><span className="font-medium text-foreground">{helper}</span> · {values.myShips ? values.myShips + " ships assumed" : "Current ships"}</span>
            <Button variant="ghost" size="sm" className="@min-[695px]/blockade:hidden px-1 text-primary pointer-coarse:min-h-8" onClick={moveComparison}>
                {scrolled ? <><ArrowLeft className="size-3" /> Targets</> : <>Military <ArrowRight className="size-3" /></>}
            </Button>
        </div>
        <div ref={tableScroll} onScroll={e => setScrolled(e.currentTarget.scrollLeft > 8)} className="overflow-x-auto" tabIndex={0} aria-label="Allies and blockaders military comparison">
            <table className="w-full min-w-[695px] table-fixed border-collapse text-xs">
                <thead className="text-muted-foreground">
                    <tr className="border-b border-border">
                        <th data-identity-column className="sticky left-0 z-10 w-[125px] bg-background px-1.5 pb-1 text-left font-normal">Ally / blockader</th>
                        <th className="w-11 px-1.5 pb-1 text-right font-normal"><MilitaryUnitIcon unit="SHIP" label="Ships" /></th>
                        <th className="w-[72px] px-1 pb-1 text-right font-normal" title={`Estimated chance for ${helper} to break the blockade`}>Est. odds</th>
                        <th className="w-[99px] @min-[695px]/blockade:w-28 pb-1 text-center font-normal">Actions</th>
                        {units.map(([unit, , label], index) => <th data-military-start={index === 0 ? "" : undefined} key={unit} className="px-1.5 pb-1 text-right font-normal"><MilitaryUnitIcon unit={unit} label={label} /></th>)}
                        <th className="px-1.5 pb-1 text-right font-normal">Cities</th>
                        <th className="px-1.5 pb-1 text-right font-normal">Score</th>
                        <th className="px-1.5 pb-1 text-right font-normal" title="Offensive / defensive wars">O/D</th>
                    </tr>
                </thead>
                {allies.map((ally, index) => <tbody key={ally.id + ":" + index} className="border-b border-border">
                    <tr className="bg-muted/55 align-middle">
                        <th scope="row" className="sticky left-0 z-10 border-l-2 border-primary/60 bg-muted px-1.5 py-1.5 text-left font-normal">
                            <div className="flex items-center gap-1"><ShieldAlert className="size-3.5 shrink-0 text-primary" aria-label="Blockaded ally" />
                                <FinderNationInspect id={ally.id} nation={nationLabel(ally.id)} /></div>
                            <div className="pl-3.5 text-[11px] leading-tight text-muted-foreground" title={ally.identity || undefined}>{ally.alliance}{ally.identity.includes("ONLINE") && <span className="ml-1 text-emerald-500" title="Returned online status" aria-label="Online">●</span>}</div>
                        </th>
                        <td className="px-1.5 text-right font-medium"><MilitaryQuantity value={ally.ships} /></td>
                        <td className="px-1.5 text-right text-muted-foreground">—</td><td />
                        <Strength nation={ally} />
                    </tr>
                    {ally.request !== undefined && <tr className="bg-muted/25">
                        <td colSpan={10} className="border-l-2 border-primary/60 px-2 py-1">
                            <RequestCue request={ally.request} />
                        </td>
                    </tr>}
                    {ally.enemies.map(enemy => {
                        const identity = names.get(enemy.id);
                        const allianceName = identity?.allianceId === enemy.allianceId && identity.alliance ? identity.alliance : enemy.allianceId > 0 ? "Alliance #" + enemy.allianceId : "Unaffiliated";
                        return <tr key={enemy.id} className="border-b border-border/40 last:border-0 align-middle hover:bg-muted/20">
                            <th scope="row" className="sticky left-0 z-10 bg-background px-1.5 py-1.5 text-left font-normal">
                                <div className="flex min-w-0 items-center gap-1 pl-4.5">
                                    <FinderNationInspect id={enemy.id} nation={nationLabel(enemy.id)} />
                                </div>
                                <div className="pl-4.5 leading-tight text-[11px] text-muted-foreground">
                                    {enemy.allianceId > 0 ? <a className="hover:underline" href={"https://politicsandwar.com/alliance/id=" + enemy.allianceId} target="_blank" rel="noreferrer">{allianceName}</a> : allianceName}
                                </div>
                                {enemy.also && <div className="pl-4.5 text-[11px] leading-tight text-muted-foreground">Also blockading: {relatedNames(enemy.also)}</div>}
                            </th>
                            <td className="px-1.5 text-right font-medium"><MilitaryQuantity value={enemy.ships} /></td>
                            <td className="px-1"><Odds enemy={enemy} /></td>
                            <td className="text-center">{!draftChanged && hasContext && enemy.id !== helperId && <TargetActions id={enemy.id} name={nationLabel(enemy.id)} canCounter={canCounter} />}</td>
                            <Strength nation={enemy} />
                        </tr>;
                    })}
                    {ally.unavailable && <tr><td colSpan={10} className="px-2 py-1 text-muted-foreground"><div className="sticky left-0 max-w-[calc(100cqw-1rem)] break-words">Other blockaders excluded: {relatedNames(unavailableIds(ally.unavailable))}</div></td></tr>}
                </tbody>)}
            </table>
        </div>
        <details className="text-xs"><summary className="cursor-pointer text-muted-foreground">Original result</summary>{children}</details>
    </section>;
}
