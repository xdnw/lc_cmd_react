import { useCallback, useMemo, useState, type ChangeEvent } from "react";
import { ExternalLink } from "lucide-react";
import { useParams, useSearchParams } from "react-router-dom";

import { useSession } from "@/components/api/SessionContext";
import { COMMANDS } from "@/lib/commands";
import type { DefinedEndpointArgValues } from "@/components/api/endpointArgValues";
import { Input } from "@/components/ui/input";
import { MilitaryUnitIcon } from "@/components/ui/military-presentation";
import Color from "@/components/renderer/Color";
import type { WebSpyTarget, WebSpyTargets } from "@/lib/apitypes";
import type { JSONValue } from "@/lib/internaltypes";
import type { ConfigColumns, OrderIdx } from "@/pages/custom_table/DataTable";
import type { TableCellModel } from "@/pages/custom_table/grid/types";
import { InMemoryDataTable } from "@/pages/custom_table/InMemoryDataTable";
import FinderNationInspect from "@/pages/war_finder/FinderNationInspect";
import { parseWarFinderSearchParamState } from "@/pages/war_finder/warFinderState";

const operations: readonly string[] = COMMANDS.options.Operation.options;
const safetyLabels = ["Quick", "Normal", "Covert"] as const; // Safety.ordinal(), not Safety.id.
const operationLabels: Record<string, string> = {
    SPIES: "Assassinate spies", SOLDIER: "Sabotage soldiers", TANKS: "Sabotage tanks",
    AIRCRAFT: "Sabotage aircraft", SHIPS: "Sabotage ships", MISSILE: "Sabotage missiles",
    NUKE: "Sabotage nukes", INTEL: "Gather intel",
};
const whole = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 2 });
const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", notation: "compact", maximumFractionDigits: 2 });
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const nonnegative = (value: unknown) => finite(value) && value >= 0 ? value : null;

const ID = 0, RANK = 1, NATION = 2, ALLIANCE = 3, ALLIANCE_ID = 4, OP = 5,
    SAFETY = 6, ODDS = 7, KILLS = 8, DAMAGE = 9, USED = 10, ENEMY = 11,
    ACTIVE = 12, SCORE = 13, COLOR = 14;
const RANK_SORT: OrderIdx = { idx: RANK, dir: "asc" };
const getRowId = (row: JSONValue[]) => Number(row[ID]);

function operationName(value: JSONValue): string {
    return finite(value) ? operationLabels[operations[value]] ?? `Unknown (${value})` : "Unknown";
}
function safetyName(value: JSONValue): string {
    return finite(value) ? safetyLabels[value] ?? `Unknown (${value})` : "Unknown";
}
function colorName(value: JSONValue): string {
    const name = finite(value) ? COMMANDS.options.NationColor.options[value] : undefined;
    return name ? name[0] + name.slice(1).toLowerCase() : "Unknown";
}
function elapsed(ms: number, now: number) {
    const minutes = Math.max(0, Math.floor((now - ms) / 60000));
    return minutes >= 1440 ? Math.floor(minutes / 1440) + "d" : minutes >= 60 ? Math.floor(minutes / 60) + "h" : minutes === 0 ? "<1m" : minutes + "m";
}
function numeric(index: number, key: string, title: string, width: number,
    format: (n: number) => string = n => whole.format(n), kind: "money" | "number" = "number",
    exact: (n: number) => string = String): ConfigColumns {
    return {
        index, key, title, width, source: "client", type: "number", align: "end",
        cell: (v): TableCellModel => finite(v)
            ? { view: { kind, value: v, text: format(v), ...(kind === "money" && v < 0 ? { tone: "danger" as const } : {}) },
                sortValue: v, exportText: exact(v), inspectText: exact(v), align: "end" }
            : { view: { kind: "empty" }, sortValue: null, exportText: "", align: "end" },
    };
}
function labelColumn(index: number, key: string, title: string, width: number, label: (v: JSONValue) => string): ConfigColumns {
    return { index, key, title, width, source: "client", type: "string",
        cell: v => ({ view: { kind: "text", text: label(v) }, sortValue: label(v), filterText: label(v), exportText: label(v) }) };
}

// SpyOpsService.getBestOp excludes INTEL (no military unit). INTEL endpoint
// alone creates INTEL recommendations, with zero placeholder operation metrics.
export function isIntelTarget(target: WebSpyTarget) {
    return operations[target.operation] === "INTEL";
}
export function espionageHref(id: number) {
    return `https://politicsandwar.com/nation/espionage/eid=${id}`;
}

const identityRenderer = { "spy:nation": (props: Readonly<Record<string, JSONValue>>) => {
    const id = Number(props.id), nation = String(props.name);
    return <div className="flex min-w-0 items-center gap-1.5">
        <FinderNationInspect id={id} nation={nation} />
        {props.canSpy === true && <a href={espionageHref(id)} target="_blank" rel="noreferrer"
            className="ml-auto inline-flex shrink-0 items-center gap-0.5 rounded-sm px-1 py-0.5 text-xs font-medium text-primary hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring [@media(pointer:coarse)]:min-h-8"
            aria-label={`Open espionage on ${nation} in P&W`} title="Open espionage in P&W">
            <MilitaryUnitIcon unit="SPIES" /> <ExternalLink className="size-2.5" aria-hidden="true" />
        </a>}
    </div>;
} };

/** Materialize only the returned population; no lookup per row, no raid eligibility rules. */
export function adaptSpyRows(targets: WebSpyTarget[], ownActor: boolean, now: number, actorId?: number, args: DefinedEndpointArgValues = {}, endpoint?: string) {
    const intel = endpoint === "intel" || (targets.length > 0 && targets.every(isIntelTarget));
    // Single-unit searches make expected kills directly comparable. Mixed ops
    // rank estimated monetary damage; prioritizeKills selects gross, NOT raw kills.
    const requestedOps = String(args.operations ?? "*").toUpperCase().split(",").map(op => op.trim());
    const oneOperation = requestedOps.length === 1 && requestedOps[0] !== "INTEL" && operations.includes(requestedOps[0])
        && targets.every(target => operations[target.operation] === requestedOps[0]);
    const gross = String(args.prioritizeKills).toLowerCase() === "true";
    const kills = numeric(KILLS, "kills", "Est. kills", 81);
    const damage = { ...numeric(DAMAGE, "damage-value", gross ? "Est. gross dmg" : "Est. net dmg", 105, n => money.format(n), "money"),
        headerTitle: gross ? "Estimated gross damage value" : "Estimated net damage value" };
    const success = numeric(ODDS, "success", "Success", 72, n => whole.format(n) + "%", "number", n => n + "%");
    const operation = labelColumn(OP, "operation", "Operation", 134, operationName);
    const columns: ConfigColumns[] = [
        { index: NATION, key: "nation", title: "Nation", source: "client", width: ownActor ? 150 : 128, draggable: false, pinIdentity: true,
            customCellRenderers: identityRenderer,
            cell: (v, context) => ({ view: { kind: "custom", rendererKey: "spy:nation", props: { id: context.row[ID], name: v, canSpy: ownActor && context.row[ID] !== actorId } },
                sortValue: String(v), filterText: String(v), exportText: String(v), inspectText: String(v) }) },
        ...(intel ? [
            { ...numeric(DAMAGE, "intel-priority", "Intel priority", 112, n => compact.format(n)),
                headerTitle: "Intel priority score" },
        ] : [
            oneOperation ? kills : damage,
            success,
            ...(!oneOperation ? [operation] : []),
            labelColumn(SAFETY, "safety", "Safety", 72, safetyName),
            numeric(USED, "spies-used", "Use spies", 76),
            oneOperation ? damage : kills,
            { ...numeric(ENEMY, "enemy-spies", "Est. enemy spies", 112), headerTitle: "Estimated enemy spies" },
            ...(oneOperation ? [operation] : []),
        ]),
        { index: ALLIANCE, key: "alliance", title: "Alliance", width: 138, source: "client",
            cell: (v, context) => {
                const name = String(v); const id = context.row[ALLIANCE_ID];
                return { view: finite(id) && id > 0 ? { kind: "link", text: name, href: `https://politicsandwar.com/alliance/id=${id}`, external: true } : { kind: "text", text: name },
                    sortValue: name, filterText: name, exportText: name };
            } },
        { index: ACTIVE, key: "active", title: "Last active", width: 86, source: "client", type: "number",
            align: "end",
            cell: v => finite(v) && v > 0 && Number.isFinite(new Date(v).getTime())
                ? { view: { kind: "date", value: v, text: elapsed(v, now) }, sortValue: v,
                    exportText: new Date(v).toISOString(), inspectText: new Date(v).toLocaleString(), align: "end" }
                : { view: { kind: "empty" }, sortValue: null, exportText: "", align: "end" } },
        numeric(SCORE, "score", "Score", 85, n => whole.format(n)),
        { index: COLOR, key: "color", title: "Color", width: 60, source: "client", align: "center",
            customCellRenderers: { "spy:color": ({name}) => name === "Unknown" ? <span className="text-muted-foreground">—</span> :
                <span role="img" aria-label={String(name)}><Color colorId={String(name).toUpperCase()} /></span> },
            cell: v => ({ view: { kind: "custom", rendererKey: "spy:color", props: { name: colorName(v) } },
                sortValue: colorName(v), exportText: colorName(v), filterText: colorName(v), align: "center" }) },
        numeric(RANK, "rank", "Rank", 52),
    ];
    const rows: JSONValue[][] = targets.map((target, i) => {
        const placeholder = isIntelTarget(target);
        return [target.id, i + 1, target.nation, target.alliance_id === 0 ? "No alliance" : target.alliance, target.alliance_id,
            target.operation, placeholder ? null : nonnegative(target.safety),
            placeholder ? null : nonnegative(target.odds), placeholder ? null : nonnegative(target.kills),
            finite(target.damage) ? target.damage : null, placeholder ? null : nonnegative(target.attacker_spies),
            placeholder ? null : nonnegative(target.enemy_spies), nonnegative(target.active_ms), nonnegative(target.score), nonnegative(target.color_id)];
    });
    return { columns, rows, intel };
}

export default function SpyFinderResults({ output, args, endpoint }: { output: WebSpyTargets; args?: DefinedEndpointArgValues; endpoint?: string }) {
    const { session } = useSession();
    const { nation: routeNation } = useParams<{ nation: string }>();
    const [searchParams] = useSearchParams();
    const requestedActor = routeNation ?? parseWarFinderSearchParamState(searchParams).nation;
    const requestedId = requestedActor ? (/^(?:nation:)?\d+$/.test(requestedActor) ? Number(requestedActor.replace(/^nation:/, "")) : undefined) : session?.nation;
    const ownActor = output.self.id === session?.nation;
    const [filter, setFilter] = useState("");
    const changeFilter = useCallback((event: ChangeEvent<HTMLInputElement>) => setFilter(event.target.value), []);
    const adapted = useMemo(() => adaptSpyRows(output.targets, ownActor, Date.now(), output.self.id, args, endpoint), [output.targets, ownActor, output.self.id, args, endpoint]);
    const visible = useMemo(() => {
        const search = filter.trim().toLowerCase();
        return search ? adapted.rows.filter(row => (row[NATION] + " " + row[ALLIANCE] + " " + row[ID]).toLowerCase().includes(search)) : adapted.rows;
    }, [adapted.rows, filter]);
    if (requestedId !== undefined && requestedId !== output.self.id) return <p role="alert" className="text-sm text-destructive">Wrong acting nation returned. Select the nation again.</p>;
    const actorSpies = nonnegative(output.self.spies);
    const count = output.targets.length;
    const controls = <>
        <h2 className="shrink-0 text-sm font-semibold tabular-nums">{filter.trim() ? visible.length + " / " : ""}{count} {count === 1 ? "target" : "targets"}</h2>
        {(count > 1 || filter !== "") && <Input aria-label="Filter returned targets" placeholder="Filter…" value={filter} onChange={changeFilter}
            className="min-w-16 flex-1 sm:max-w-48" />}
        <span className="ml-auto inline-flex items-center gap-1 text-xs text-muted-foreground" title={output.self.nation + " spies"}><MilitaryUnitIcon unit="SPIES" label={output.self.nation + " spies"} /><span className="tabular-nums">{actorSpies ?? "—"}</span></span>
    </>;
    return <div className="@container min-w-0 space-y-1.5">
        {count ? <>
            {output.message && <p className="text-sm text-muted-foreground">{output.message}</p>}
            <InMemoryDataTable columnsInfo={adapted.columns} data={visible} getRowId={getRowId} sort={RANK_SORT}
                density="default" showIndexColumn={false} showExports showCustomize toolbarLeadingActions={controls} />
        </> : <>
            <div className="flex flex-wrap items-center gap-2">{controls}</div>
            <p className="rounded-md border border-border px-3 py-5 text-sm text-muted-foreground">{output.message || "No targets found. Try another operation or widen the search."}</p>
        </>}
    </div>;
}
