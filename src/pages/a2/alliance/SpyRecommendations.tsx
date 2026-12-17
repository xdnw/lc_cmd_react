import { useMemo, type ReactNode } from "react";
import type { CommandActionResult } from "@/components/cmd/useCommandExecution";
import GridEntityIdentity from "@/components/ui/grid-entity-identity";
import { MilitaryQuantity, MilitaryUnitIcon } from "@/components/ui/military-presentation";
import { formatResourceQuantity } from "@/components/ui/resourceQuantity";
import type { JSONValue } from "@/lib/internaltypes";
import { InMemoryDataTable } from "@/pages/custom_table/InMemoryDataTable";
import type { ConfigColumns, OrderIdx } from "@/pages/custom_table/DataTable";
import FinderNationInspect from "@/pages/war_finder/FinderNationInspect";
import { SPY_OPERATIONS } from "@/pages/war/assignments/spySheetGeneration";
import { exactSpyEnemy, parseSpyCounterResult, SPY_OPERATION_UNITS, type SpyCounterResult, type SpyOperation } from "./spyCounterResult";

const ID = 0, NAME = 1, OP = 2, SAFETY = 3, ODDS = 4, DAMAGE = 5, OWNED = 6, KILLS = 7, UNIT = 8, ALLIANCE = 9, ALLIANCE_ID = 10, RANK = 11;
const rankSort: OrderIdx = { idx: RANK, dir: "asc" };
const getRowId = (row: JSONValue[]) => Number(row[ID]);
const operationLabels = new Map<string, string>(SPY_OPERATIONS);
const displayUnit = (unit: unknown) => unit === "navy" ? "ships" : String(unit);

function Nation({ id, name }: { id: number; name: string }) {
    return <GridEntityIdentity kind="nation" id={id} name={name}
        inspect={<FinderNationInspect id={id} nation={name} />} gameLinkInInspection />;
}
const renderers = {
    "spy:nation": ({ id, name }: Readonly<Record<string, JSONValue>>) => <Nation id={Number(id)} name={String(name)} />,
    "spy:alliance": ({ id, name }: Readonly<Record<string, JSONValue>>) => Number(id) > 0
        ? <GridEntityIdentity kind="alliance" id={Number(id)} name={String(name)} />
        : <span className="text-muted-foreground">Unaffiliated</span>,
    "spy:operation": ({ op, safety }: Readonly<Record<string, JSONValue>>) => {
        const operation = op as SpyOperation;
        return <span className="inline-flex items-center gap-1 whitespace-nowrap">
            <MilitaryUnitIcon unit={SPY_OPERATION_UNITS[operation].icon} /><span>{operationLabels.get(operation)}</span>
            <span className="text-muted-foreground text-xs capitalize">{String(safety)}</span>
        </span>;
    },
};

function numeric(index: number, key: string, title: string, width: number, headerTitle?: string): ConfigColumns {
    return { index, key, title, width, headerTitle, source: "client", type: "number", align: "end",
        cell: (value, ctx) => {
            if (typeof value !== "number") return { view: { kind: "empty" }, sortValue: null, align: "end" };
            const base = formatResourceQuantity(index === DAMAGE ? "MONEY" : "quantity", value);
            const text = index === ODDS ? base + "%" : index === KILLS ? base + " " + displayUnit(ctx.row[UNIT]) : base;
            return { view: { kind: index === DAMAGE ? "money" : "number", value, text }, sortValue: value,
                exportText: text, inspectText: text, align: "end" };
        },
    };
}

function adapt(output: SpyCounterResult) {
    const columns: ConfigColumns[] = [
        { index: NAME, key: "nation", title: "Candidate", width: 124, source: "client", pinIdentity: true, draggable: false,
            customCellRenderers: renderers, cell: (v, ctx) => ({ view: { kind: "custom", rendererKey: "spy:nation", props: { id: ctx.row[ID], name: v } },
                sortValue: String(v), filterText: String(v), exportText: String(v), inspectText: String(v) }) },
        { index: OP, key: "operation", title: "Operation · Safety", width: 128, source: "client", customCellRenderers: renderers,
            cell: (v, ctx) => {
                const label = operationLabels.get(String(v)) ?? String(v);
                const text = label + " · " + String(ctx.row[SAFETY]);
                return { view: { kind: "custom", rendererKey: "spy:operation", props: { op: v, safety: ctx.row[SAFETY] } },
                    sortValue: text, filterText: text, exportText: text, inspectText: text };
            } },
        numeric(ODDS, "odds", "Odds", 68, "Estimated success chance"),
        numeric(DAMAGE, "damage", "Net damage", 126, "Estimated net damage from Locutus"),
        numeric(OWNED, "owned", "Owned spies", 98, "Candidate's reported spy inventory"),
        numeric(KILLS, "kills", "Est. kills", 125),
        { index: ALLIANCE, key: "alliance", title: "Alliance", width: 148, source: "client", customCellRenderers: renderers,
            cell: (v, ctx) => {
                const text = Number(ctx.row[ALLIANCE_ID]) > 0 ? String(v) : "Unaffiliated";
                return { view: { kind: "custom", rendererKey: "spy:alliance", props: { id: ctx.row[ALLIANCE_ID], name: v } },
                    sortValue: text, filterText: text, exportText: text, inspectText: text };
            } },
        numeric(RANK, "rank", "Rank", 60, "Locutus recommendation order"),
    ];
    const rows: JSONValue[][] = output.candidates.map((c, i) => [
        c.id, c.name, c.operation, c.safety, c.odds, c.netDamage, c.ownedSpies, c.kills, c.unit, c.alliance, c.allianceId, i + 1,
    ]);
    return { columns, rows };
}

type Values = Record<string, string | string[]>;
const value = (values: Values, key: string) => {
    const arg = values[key];
    return Array.isArray(arg) ? arg.join(",") : arg ?? "";
};

function AppliedCriteria({ values }: { values: Values }) {
    const population = value(values, "counterWith") || "Registered alliance nations";
    const operations = value(values, "operations");
    const ops = operations.split(",").map(op => op.trim());
    const targets = operations === "*" || ops.length === SPY_OPERATIONS.length && SPY_OPERATIONS.every(([op]) => ops.includes(op))
        ? "All sabotage targets" : ops.map(op => operationLabels.get(op) ?? op).join(", ");
    const minimum = value(values, "minSuccess");
    return <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs text-muted-foreground [overflow-wrap:anywhere]" aria-label="Applied spy criteria">
        <span>{population}</span><span aria-hidden="true">·</span><span>{targets}</span><span aria-hidden="true">·</span>
        <span>{minimum !== "" ? "Odds > " + minimum + "%" : "Any odds"}</span>
    </div>;
}

function Recommendations({ output, values, showAppliedCriteria, children }: { output: SpyCounterResult; values: Values; showAppliedCriteria: boolean; children: ReactNode }) {
    const adapted = useMemo(() => adapt(output), [output]);
    const { enemy, candidates } = output;
    return <section aria-label="Spy recommendations" className="@container/spy min-w-0 space-y-1.5">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs border-b border-border/60 pb-1">
            <span className="text-muted-foreground">Enemy</span>
            <div className="min-w-0 max-w-48"><Nation id={enemy.id} name={enemy.name} /></div>
            <span className="inline-flex items-center gap-1 font-medium" aria-label="Enemy spies"><MilitaryUnitIcon unit="SPIES" /> <MilitaryQuantity value={enemy.spies} label="Enemy spies" /> spies</span>
            <span className="text-muted-foreground">{enemy.allianceId ? enemy.alliance : "Unaffiliated"}</span>
        </div>
        {showAppliedCriteria && <AppliedCriteria values={values} />}
        {candidates.length ? <InMemoryDataTable columnsInfo={adapted.columns} data={adapted.rows}
            sort={rankSort} getRowId={getRowId} showIndexColumn={false} showFilters showCustomize showExports
            searchLabel="Filter spy recommendations"
            toolbarLeadingActions={<div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5"><h3 className="text-sm font-semibold whitespace-nowrap">{candidates.length} recommended</h3><span className="text-xs text-muted-foreground @min-[880px]/spy:hidden">Scroll for more columns →</span></div>} />
            : <p className="text-sm text-muted-foreground">No recommended operations.</p>}
        <details><summary className="cursor-pointer text-xs text-muted-foreground pointer-coarse:py-2">Original result</summary>{children}</details>
    </section>;
}

export default function SpyRecommendations({ result, values, expectedEnemy, showAppliedCriteria, children }: { result: CommandActionResult; values: Values; expectedEnemy?: number; showAppliedCriteria: boolean; children: ReactNode }) {
    const expected = expectedEnemy ?? exactSpyEnemy(value(values, "enemy"));
    const output = useMemo(() => parseSpyCounterResult(result.messages, expected), [result.messages, expected]);
    return output ? <Recommendations output={output} values={values} showAppliedCriteria={showAppliedCriteria}>{children}</Recommendations> : children;
}
