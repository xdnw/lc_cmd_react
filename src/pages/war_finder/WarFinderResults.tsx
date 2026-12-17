import CoalitionPolicyButton from "@/pages/coalitions/CoalitionPolicyButton";
import { useCallback, useMemo, useState } from "react";
import { Bell, ExternalLink, RefreshCw, Shield } from "lucide-react";
import type { WebTarget, WebTargets } from "@/lib/apitypes";
import { COMMANDS } from "@/lib/commands";
import { MILITARY_UNIT_EMOJI_BY_NAME } from "@/lib/militaryUnits";
import CommandLauncherButton from "@/components/cmd/CommandLauncherButton";
import { RenderResponse, useCommandExecution } from "@/components/cmd/useCommandExecution";
import { useDialog } from "@/components/layout/DialogContext";
import { useScopeGeneration } from "@/lib/sessionScope";
import FinderNationInspect from "./FinderNationInspect";
import EntityReportInspect from "@/components/cmd/EntityReportInspect";
import GridEntityIdentity from "@/components/ui/grid-entity-identity";
import AttackEstimateButton from "@/components/cmd/AttackEstimateButton";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MilitaryQuantity, MilitaryUnitIcon } from "@/components/ui/military-presentation";
import type { DefinedEndpointArgValues } from "@/components/api/endpointArgValues";
import type { JSONValue } from "@/lib/internaltypes";
import { InMemoryDataTable } from "@/pages/custom_table/InMemoryDataTable";
import type { ConfigColumns, DataTableRowDetailsRenderContext, OrderIdx } from "@/pages/custom_table/DataTable";
import type { TableRowId, TableCellModel } from "@/pages/custom_table/grid/types";

const moneyFormat = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", notation: "compact", minimumFractionDigits: 0, maximumFractionDigits: 1 });
const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });
const known = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const raw = (v: unknown): number | null => known(v) ? v : null;
const money = (v: number) => known(v) ? (v === 2147483647 ? "≥" : "") + moneyFormat.format(v) : "—";
const amount = (v: number) => known(v) ? number.format(v) : "—";
const percent = (v: number) => known(v) ? amount(v) + "%" : "—";
function inactiveSince(ms: number, now: number) {
    if (!known(ms) || ms <= 0) return "—";
    const minutes = Math.max(0, Math.floor((now - ms) / 60000));
    return minutes >= 1440 ? Math.floor(minutes / 1440) + "d" : minutes >= 60 ? Math.floor(minutes / 60) + "h" : minutes === 0 ? "<1m" : minutes + "m";
}
const flag = (args: DefinedEndpointArgValues, name: string) => String(args[name]).toLowerCase() === "true";

type Metric = { label: string; kind: "money" | "number" | "percent"; field: "expected" | "actual" | "strength" };
const moneyMetric = (label: string, field: Metric["field"]): Metric => ({label, field, kind: "money"});
const numberMetric = (label: string, field: Metric["field"]): Metric => ({label, field, kind: "number"});
const percentMetric = (label: string, field: Metric["field"]): Metric => ({label, field, kind: "percent"});
export function metricText(metric: Metric, value: number) {
    return metric.kind === "money" ? money(value) : metric.kind === "percent" ? percent(value) : amount(value);
}

export function finderMetric(endpoint: string, args: DefinedEndpointArgValues, includeStrength = true): {primary: Metric; secondary?: Metric; tertiary?: Metric} {
    if (endpoint === "treasure") {
        return { primary: percentMetric("Treasure bonus", "expected"), secondary: numberMetric("Treasures", "strength") };
    }
    if (endpoint === "bounty") {
        return { primary: moneyMetric("Max by type", "expected"), secondary: moneyMetric("Total bounty", "actual"), tertiary: numberMetric("Bounties", "strength") };
    }
    if (endpoint === "war") {
        // The ranking heuristic can be replaced by beige duration on fallback.
        // Preserve source order; it is not a comparable numeric metric.
        return includeStrength
            ? { primary: percentMetric("Login by reset", "strength"), secondary: moneyMetric("Est. loot", "actual") }
            : { primary: moneyMetric("Est. loot", "actual") };
    }
    if (endpoint === "damage") {
        const primary = flag(args, "targetMeanInfra") ? numberMetric("Avg. infra", "expected")
            : flag(args, "targetCityMax") ? numberMetric("Largest city's infra", "expected")
                : moneyMetric(flag(args, "targetBeigeMax") ? "Est. beige damage" : "Est. damage", "expected");
        // actual can fall back to the ranking value, which is not always money.
        return { primary, secondary: numberMetric("Est. city hits", "strength") };
    }
    if (endpoint === "unprotected") {
        return { primary: percentMetric("Relative threat", "strength"), secondary: moneyMetric("Est. loot", "actual") };
    }
    return { primary: moneyMetric("Est. profit", "expected"), secondary: moneyMetric("Est. loot", "actual") };
}

function nationUrl(id: number) { return "https://politicsandwar.com/nation/id=" + id; }

// Protection is a target snapshot, not a property of the search preset.
export function finderProtection(row: WebTarget) {
    const slots = Number.isInteger(row.def) && row.def >= 0 && row.def <= 3 ? 3 - row.def : null;
    const color = COMMANDS.options.NationColor.options[row.color_id];
    const beigeTurns = Number.isInteger(row.beige_turns) && row.beige_turns >= 0 ? row.beige_turns : null;
    const vmTurns = Number.isInteger(row.vm_turns) && row.vm_turns >= 0 ? row.vm_turns : null;
    const beige = (beigeTurns !== null && beigeTurns > 0) || color === "BEIGE";
    const beigeKnown = beige || (beigeTurns === 0 && !!color);
    const vm = vmTurns !== null && vmTurns > 0;
    const status = beige && vm ? "B+VM" : beige ? (beigeTurns !== null && beigeTurns > 0 ? "Beige " + beigeTurns + "t" : "Beige")
        : vm ? "VM " + vmTurns + "t" : !beigeKnown ? "Unknown" : vmTurns === null ? "VM ?" : "None";
    const detail = (beige ? (beigeTurns !== null && beigeTurns > 0 ? "Beige · " + beigeTurns + (beigeTurns === 1 ? " turn" : " turns") : "Beige · duration unknown")
        : beigeKnown ? "Not beige" : "Beige status unknown") + " · " + (vm ? "VM · " + vmTurns + (vmTurns === 1 ? " turn" : " turns") : vmTurns === 0 ? "Not in VM" : "VM unknown");
    const beigeDuration = beige ? (beigeTurns !== null && beigeTurns > 0 ? beigeTurns : null) : beigeKnown ? 0 : null;
    const sortProtection = beigeDuration !== null && vmTurns !== null ? Math.max(beigeDuration, vmTurns) : null;
    return { slots, status, detail, beige, beigeTurns, vmTurns, beigeKnown, sortProtection, protected: beige || vm };
}

const units = [
    ["SOLDIER", "soldier", "Soldiers"], ["TANK", "tank", "Tanks"],
    ["AIRCRAFT", "aircraft", "Aircraft"], ["SHIP", "ship", "Ships"],
] as const;

// Returned unit counts, not a combat-odds prediction.
function ForceComparison({ row, self, ownActor }: { row: WebTarget; self: WebTarget; ownActor: boolean }) {
    return <table className="w-full table-fixed text-xs tabular-nums">
        <thead className="text-muted-foreground">
            <tr><th scope="col" className="w-[32%] text-left font-normal">Military</th>
                {units.map(([unit, , label]) => <th key={unit} scope="col" className="pb-0.5 text-right font-normal" title={label}>
                    <MilitaryUnitIcon unit={unit} label={label} />
                </th>)}
            </tr>
        </thead>
        <tbody>
            {[{target: row, label: row.nation}, {target: self, label: ownActor ? "You" : self.nation}].map(({target, label}) =>
                <tr key={target.id}>
                    <th scope="row" title={target.nation} className="truncate py-0.5 text-left font-medium">{label}</th>
                    {units.map(([, field]) => <td key={field} className="py-0.5 text-right"><MilitaryQuantity value={target[field]} compact /></td>)}
                </tr>
            )}
        </tbody>
    </table>;
}

function TargetDetails({ row, self, ownActor, hasGuild, protection }: { row: WebTarget; self: WebTarget; ownActor: boolean; hasGuild: boolean; protection: ReturnType<typeof finderProtection> }) {
    // An external declaration form is a convenience, never a legality check.
    const canOpenDeclaration = protection.slots !== null && protection.slots > 0 && protection.beigeKnown && !protection.beige && protection.vmTurns === 0 && self.vm_turns === 0 && row.id !== self.id && ownActor;
    const canRemind = hasGuild && ownActor && protection.beige && protection.beigeTurns !== null && protection.beigeTurns > 0;
    const { showDialog } = useDialog();
    const values = useMemo(() => ({ nation: "nation:" + row.id }), [row.id]);
    const { run, isPending, messages, latestResult, runId, generation } = useCommandExecution({command: "war dnr", values});
    const [dnrNeedsRecheck, setDnrNeedsRecheck] = useState(false);
    const onPolicyReadback = useCallback(() => setDnrNeedsRecheck(true), []);
    const stats = [
        ["Score", amount(row.score)], ["Avg. infra", amount(row.avg_infra)], ["Off. wars", amount(row.off)],
        ["Missiles", amount(row.missile)], ["Nukes", amount(row.nuke)], ["Spies", amount(row.spies)],
    ];
    return (
        <section aria-label={"Target decision: " + row.nation} className="sticky left-0 min-w-0 border-l-2 border-primary bg-muted/20 px-2 py-1.5" style={{ width: "min(100%, calc(100cqw - 16px))" }}>
            <div className="flex min-w-0 flex-wrap items-start gap-x-3 gap-y-1.5">
                <div className="min-w-0 flex-1 basis-[290px] max-w-[440px]">
                    <ForceComparison row={row} self={self} ownActor={ownActor} />
                    <div className="flex flex-wrap gap-x-2 gap-y-0.5 pt-1 text-xs text-muted-foreground">
                        <span className="truncate" title={allianceLabel(row)}>{allianceLabel(row)}</span>
                        <span>{amount(row.cities)} cities</span>
                        <span>{known(row.active_ms) && row.active_ms > 0 ? inactiveSince(row.active_ms, Date.now()) + " inactive" : "Activity unknown"}</span>
                    </div>
                </div>
                <div className="flex min-w-0 flex-1 basis-[260px] flex-col gap-1">
                    <div className="flex flex-wrap items-center gap-1 text-xs">
                        {canOpenDeclaration && <Button asChild size="sm" className="[@media(pointer:coarse)]:min-h-8"><a href={"https://politicsandwar.com/nation/war/declare/id=" + row.id} target="_blank" rel="noreferrer" aria-label="Open declaration in P&W">Declare in P&amp;W <ExternalLink className="size-3" aria-hidden="true" /></a></Button>}
                        {canRemind && <CommandLauncherButton commandPath={["alerts", "beige", "beigealert"]} initialValues={{ targets: "nation:" + row.id }} variant="default" size="sm" className="[@media(pointer:coarse)]:min-h-8" aria-label="Set beige reminder"><Bell className="size-3.5" aria-hidden="true" />Beige reminder</CommandLauncherButton>}
                        {hasGuild && <Button variant="outline" size="sm" onClick={() => { setDnrNeedsRecheck(false); run(); }} disabled={isPending} className="[@media(pointer:coarse)]:min-h-8">
                            <Shield className="size-3.5" aria-hidden="true" />{isPending ? "Checking DNR…" : latestResult ? "Recheck DNR" : "Check DNR"}
                        </Button>}
                        {hasGuild && row.alliance_id > 0 && <CoalitionPolicyButton id={row.alliance_id} name={row.alliance} onPolicyReadback={onPolicyReadback} />}
                        <div className="[@media(pointer:coarse)]:[&>button]:min-h-8"><AttackEstimateButton actor={self} enemy={row} /></div>
                        <FinderNationInspect id={row.id} nation={row.nation} triggerLabel="Nation report" />
                        <a className="inline-flex items-center gap-1 rounded-sm px-1 text-xs text-primary underline-offset-2 hover:underline focus-visible:underline [@media(pointer:coarse)]:min-h-8" href={nationUrl(row.id)} target="_blank" rel="noreferrer" aria-label={"Nation in P&W: " + row.nation}>P&amp;W profile <ExternalLink className="size-3" aria-hidden="true" /></a>
                    </div>
                    {hasGuild && (isPending || messages.length > 0 || latestResult) && <div className="border-l-2 border-border pl-2">
                        {dnrNeedsRecheck && !isPending && <span className="text-xs text-muted-foreground">Previous DNR check</span>}
                        <RenderResponse key={generation + ":" + runId} jsonArr={messages} showDialog={showDialog} pending={isPending} result={latestResult} generation={generation} />
                    </div>}
                    <dl className="flex flex-wrap gap-x-2.5 gap-y-0.5 text-xs">
                        {stats.map(([label, value]) => <div key={label} className="flex items-baseline gap-1"><dt className="text-muted-foreground">{label}</dt><dd className="tabular-nums">{value}</dd></div>)}
                    </dl>
                </div>
            </div>
        </section>
    );
}


const ROW_ID = 0, RANK = 1, NATION = 2, PRIMARY = 3, SECONDARY = 4, DEFENSE = 5, ALLIANCE = 6, CITIES = 7, ACTIVE = 8, SOLDIERS = 9, ALLIANCE_ID = 13, TERTIARY = 14, PROTECTION = 15, PROTECTION_DETAIL = 16, PROTECTION_SORT = 17, PROTECTION_ACTIVE = 18;
const RANK_SORT: OrderIdx = { idx: RANK, dir: "asc" };
const getRowId = (row: JSONValue[]) => Number(row[ROW_ID]);


function numericColumn(index: number, key: string, title: string, width: number,
    format: (n: number) => string = amount, kind: "number" | "money" = "number", exportValue: (n: number) => string = String): ConfigColumns {
    return {
        index, key, title, source: "client", width, type: "number", align: "end",
        cell: (v): TableCellModel => known(v)
            ? { view: {kind, value: v, text: format(v)}, sortValue: v, exportText: exportValue(v), inspectText: exportValue(v), align: "end" }
            : { view: {kind: "empty"}, sortValue: null, exportText: "", align: "end" },
    };
}

function metricColumn(index: number, key: string, metric: Metric): ConfigColumns {
    const title = metric.label === "Largest city's infra" ? "Max city infra" : metric.label === "Treasure bonus" ? "Treasure %" : metric.label === "Est. beige damage" ? "Beige dmg" : metric.label;
    const width = title === "Est. profit" || title === "Treasure %" || title === "Beige dmg" ? 88 : title === "Total bounty" ? 108 : title === "Treasures" || title === "Bounties" ? 80 : 96;
    const headerTitle = metric.label === "Max by type" ? "Highest summed bounty for one selected war type" : metric.label === "Total bounty" ? "Total bounty across selected war types" : metric.label === "Treasure bonus" ? "Combined income bonus of treasures held" : metric.label === "Login by reset" ? "Estimated chance of login by reset" : metric.label === "Est. profit" ? "Estimated raid profit after win chance and costs" : metric.label;
    return {...numericColumn(index, key, title, width, v => metricText(metric,v),
        metric.kind === "money" ? "money" : "number", v => metric.kind === "money" && v === 2147483647 ? ">=" + v : metric.kind === "percent" ? v + "%" : String(v)), headerTitle};
}

function allianceLabel(row: WebTarget) {
    return row.alliance_id ? row.alliance + (COMMANDS.options.Rank.options[row.position] === "APPLICANT" ? " · Applicant" : "") : "No alliance";
}

/** Native materialized endpoint rows: no TABLE/placeholder query or per-row enrichment. */
export function adaptFinderRows(targets: WebTarget[], endpoint: string, args: DefinedEndpointArgValues, includeStrength: boolean, now: number, choose?: (id: TableRowId) => void) {
    const {primary, secondary, tertiary} = finderMetric(endpoint, args, includeStrength);
    const showSecondary = secondary && (endpoint === "treasure" || endpoint === "bounty" || includeStrength || (endpoint === "raid" && targets.some(row => row.expected !== row.actual)));
    const columns: ConfigColumns[] = [
        { index: NATION, key: "nation", title: "Nation", source: "client", width: 112, draggable: false, pinIdentity: true,
            onCellAction: choose ? (_action, id) => choose(id) : undefined,
            cell: v => ({ view: {kind: "action", actionId: "choose-target", text: String(v), title: "Select " + v, controlsRowDetails: true}, sortValue: String(v), exportText: String(v), filterText: String(v), inspectText: String(v) }) },
        { index: DEFENSE, key: "defense", title: "Free D", headerTitle: "Free defensive war slots (out of 3)", headerCellClassName: "px-0.5", source: "client", width: 48, type: "number", align: "center",
            cell: v => known(v) ? { view: {kind: "number", text: v + "/3", value: v, tone: v === 0 ? "danger" : "default"}, sortValue: v, exportText: String(v), inspectText: v + " of 3 defensive slots open", align: "center" }
                : { view: {kind: "text", text: "?", tone: "muted"}, sortValue: null, exportText: "", inspectText: "Defensive slots unknown", align: "center" } },
        { index: PROTECTION, key: "protection", title: "Beige/VM", headerTitle: "Beige and vacation mode", source: "client", width: 76, type: "number",
            cell: (v, context) => {
                const label = String(v);
                const detail = String(context.row[PROTECTION_DETAIL]);
                return { view: context.row[PROTECTION_ACTIVE] === true ? {kind: "badge", text: label, tone: "warning"} : {kind: "text", text: label, tone: "muted"},
                    sortValue: raw(context.row[PROTECTION_SORT]), filterText: detail, exportText: detail, inspectText: detail };
            } },
        metricColumn(PRIMARY, "primary:" + primary.label, primary),
        ...(showSecondary && secondary ? [metricColumn(SECONDARY, "secondary:" + secondary.label, secondary)] : []),
        ...(tertiary ? [metricColumn(TERTIARY, "tertiary:" + tertiary.label, tertiary)] : []),
        { index: ALLIANCE, key: "alliance", title: "Alliance", source: "client", width: 160, customCellRenderers: {
            "finder:alliance": ({id, label}) => {
                const name = String(label).replace(/ · Applicant$/, "");
                return <GridEntityIdentity kind="alliance" id={Number(id)} name={String(label)} inspect={Number(id) > 0 ? <EntityReportInspect key={Number(id)} kind="alliance" id={Number(id)} name={name} displayName={String(label)} /> : undefined} />;
            },
        }, cell: (v, context) => ({view: {kind: "custom", rendererKey: "finder:alliance", props: {id: context.row[ALLIANCE_ID], label: v}}, sortValue: String(v), filterText: String(v), exportText: String(v)}) },
        numericColumn(CITIES, "cities", "Cities", 50),
        { index: ACTIVE, key: "active", title: "Last active", source: "client", width: 83, type: "number", align: "end",
            cell: v => known(v) && v > 0 ? {view: {kind: "date", value: v, text: inactiveSince(v, now)}, sortValue: v, exportText: new Date(v).toISOString(), inspectText: new Date(v).toLocaleString(), align: "end"} : {view: {kind: "empty"}, sortValue: null, exportText: "", align: "end"} },
        ...units.map(([unit, , label], idx) => ({ ...numericColumn(SOLDIERS + idx, label.toLowerCase(), label, label === "Aircraft" ? 72 : 66, v => compact.format(v)), headerTitle: label + " (" + MILITARY_UNIT_EMOJI_BY_NAME[unit] + ")" })),
        numericColumn(RANK, "rank", "Rank", 66),
    ];
    const rows: JSONValue[][] = targets.map((row, i) => {
        const protection = finderProtection(row);
        return [row.id, i + 1, row.nation, raw(row[primary.field]), secondary ? raw(row[secondary.field]) : null,
            protection.slots, allianceLabel(row), raw(row.cities), raw(row.active_ms), ...units.map(([,field]) => raw(row[field])), row.alliance_id,
            tertiary ? raw(row[tertiary.field]) : null, protection.status, protection.detail, protection.sortProtection, protection.protected];
    });
    return {columns, rows};
}

export default function WarFinderResults({ output, endpoint, args, ownNationId, hasGuild, reload, isRefetching }: {
    output: WebTargets; endpoint: string; args: DefinedEndpointArgValues; ownNationId?: number; hasGuild: boolean;
    reload: () => void; isRefetching: boolean;
}) {
    const { self } = output;
    const generation = useScopeGeneration();
    const ownActor = self.id === ownNationId;
    const [expanded, setExpanded] = useState<TableRowId[]>([]);
    const [filter, setFilter] = useState("");
    const changeFilter = useCallback((event: React.ChangeEvent<HTMLInputElement>) => setFilter(event.target.value), []);
    const choose = useCallback((id: TableRowId) => setExpanded(prior => prior.includes(id) ? [] : [id]), []);
    const targets = useMemo(() => output.targets.filter(row => row.id !== self.id), [output.targets, self.id]);
    const lookup = useMemo(() => new Map(targets.map(row => [row.id, row])), [targets]);
    const adapted = useMemo(() => adaptFinderRows(targets, endpoint, args, output.include_strength, Date.now(), choose), [targets, endpoint, args, output.include_strength, choose]);
    const visible = useMemo(() => {
        const search = filter.trim().toLowerCase();
        return adapted.rows.filter(row => (row[NATION] + " " + row[ALLIANCE] + " " + row[ROW_ID]).toLowerCase().includes(search));
    }, [adapted.rows, filter]);
    const selectRow = useCallback((next: TableRowId[]) => setExpanded(next.slice(-1)), []);
    const renderDetails = useCallback(({row}: DataTableRowDetailsRenderContext) => {
        const target = lookup.get(Number(row.id));
        return target ? <TargetDetails key={generation + ":" + self.id + ":" + target.id} row={target} self={self} ownActor={ownActor} hasGuild={hasGuild} protection={finderProtection(target)} /> : null;
    }, [lookup, self, ownActor, hasGuild, generation]);

    const rowClassName = useCallback((row: JSONValue[]) => expanded.includes(getRowId(row)) ? "bg-primary/10" : undefined, [expanded]);
    const controls = <>
        <h2 className="shrink-0 text-sm font-semibold tabular-nums">{filter.trim() ? visible.length + " / " : ""}{targets.length} {targets.length === 1 ? "target" : "targets"}</h2>
        {(targets.length > 1 || filter !== "") && <Input aria-label="Filter returned targets" placeholder="Filter…" value={filter} onChange={changeFilter} className="min-w-16 flex-1 sm:max-w-48" />}
        <Button variant="ghost" size="icon" className="h-7 w-7 shrink-0" aria-label="Refresh targets" title="Refresh targets" onClick={reload} disabled={isRefetching}><RefreshCw className={"size-4" + (isRefetching ? " animate-spin" : "")} aria-hidden="true" /></Button>

    </>;

    return (
        <div className="@container min-w-0 space-y-1.5">
            {targets.length === 0 ? <>
                <div className="flex flex-wrap items-center gap-2">{controls}</div>
                <p className="rounded-md border border-border px-3 py-5 text-sm text-muted-foreground">No targets found. Try another preset or widen the search.</p>
            </> : <InMemoryDataTable columnsInfo={adapted.columns} data={visible} getRowId={getRowId} sort={RANK_SORT}
                density="default" showIndexColumn={false} showExports showCustomize toolbarLeadingActions={controls} rowDetailsMode="client" renderRowDetails={renderDetails}
                rowClassName={rowClassName} expandedRowIds={expanded} onExpandedRowIdsChange={selectRow} />}
        </div>
    );
}
