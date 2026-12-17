import { useCallback, useMemo, useState, type ReactNode } from "react";
import { MessageSquare } from "lucide-react";
import { Button } from "@/components/ui/button";
import GridEntityIdentity from "@/components/ui/grid-entity-identity";
import { MilitaryQuantity, MilitaryUnitIcon } from "@/components/ui/military-presentation";
import type { CommandActionResult } from "@/components/cmd/useCommandExecution";
import type { JSONValue } from "@/lib/internaltypes";
import { InMemoryDataTable } from "@/pages/custom_table/InMemoryDataTable";
import type { ConfigColumns, TableRowSelection, OrderIdx } from "@/pages/custom_table/DataTable";
import type { TableRowId } from "@/pages/custom_table/grid/types";
import FinderNationInspect from "@/pages/war_finder/FinderNationInspect";
import { parseCounterResult, type CounterNation, type CounterResult } from "./counterResult";
import type { RoomParticipantSeed } from "@/pages/guild_member/WarRoomContinuation";

const ID = 0, NAME = 1, RANK = 2, AIR = 3, TANKS = 4, SOLDIERS = 5, SHIPS = 6,
    OFF = 7, DEF = 8, CITIES = 9, SCORE = 10, ACTIVE = 11, ACTIVE_SECONDS = 12,
    ALLIANCE = 13, INFRA = 14, SPIES = 15, DISCORD = 16;
const rankSort: OrderIdx = { idx: RANK, dir: "asc" };
const getRowId = (row: JSONValue[]) => Number(row[ID]);
const numberFormat = new Intl.NumberFormat("en-US");
const identityRenderers = {
    "counter:nation": ({ id, name }: Readonly<Record<string, JSONValue>>) =>
        <GridEntityIdentity kind="nation" id={Number(id)} name={String(name)}
            inspect={<FinderNationInspect id={Number(id)} nation={String(name)} />} gameLinkInInspection />,
};

function numeric(index: number, key: string, title: string, width: number, headerTitle?: string): ConfigColumns {
    return { index, key, title, width, headerTitle, source: "client", type: "number", align: "end",
        cell: v => typeof v === "number"
            ? { view: { kind: "number", value: v, text: numberFormat.format(v) }, sortValue: v,
                exportText: String(v), inspectText: numberFormat.format(v), align: "end" }
            : { view: { kind: "empty" }, sortValue: null, exportText: "", align: "end" } };
}

function adapt(result: CounterResult) {
    const columns: ConfigColumns[] = [
        { index: NAME, key: "nation", title: "Nation", width: 150, source: "client", pinIdentity: true, draggable: false,
            customCellRenderers: identityRenderers,
            cell: (v, ctx) => ({ view: { kind: "custom", rendererKey: "counter:nation", props: { id: ctx.row[ID], name: v } },
                sortValue: String(v), filterText: String(v), exportText: String(v), inspectText: String(v) }) },
        numeric(RANK, "rank", "Rank", 64, "Locutus recommendation order"),
        numeric(AIR, "aircraft", "Aircraft", 78),
        numeric(TANKS, "tanks", "Tanks", 74),
        numeric(SOLDIERS, "soldiers", "Soldiers", 86),
        numeric(SHIPS, "ships", "Ships", 65),
        numeric(OFF, "off", "Off", 48, "Occupied offensive war slots"),
        numeric(DEF, "def", "Def", 48, "Occupied defensive war slots"),
        numeric(CITIES, "cities", "Cities", 58),
        numeric(SCORE, "score", "Score", 76),
        { index: ACTIVE, key: "active", title: "Last active", width: 88, source: "client",
            cell: (v, ctx) => ({ view: { kind: "text", text: String(v) }, sortValue: ctx.row[ACTIVE_SECONDS] as number | null,
                filterText: String(v), exportText: String(v), align: "end" }) },
        { index: ALLIANCE, key: "alliance", title: "Alliance", width: 146, source: "client" },
        numeric(INFRA, "infra", "Avg. infra", 88),
        numeric(SPIES, "spies", "Spies", 62, "Reported spies; zero or unknown is not distinguished by Locutus"),
        ...(result.candidates.some(candidate => candidate.discord) ? [{ index: DISCORD, key: "discord", title: "Discord", width: 170, source: "client" as const }] : []),
    ];
    const rows: JSONValue[][] = result.candidates.map((n, index) => [n.id, n.name, index + 1,
        n.aircraft, n.tanks, n.soldiers, n.ships, n.off, n.def, n.cities, n.score, n.active, n.activeSeconds,
        n.alliance, n.infra, n.spies, n.discord ?? null]);
    return { columns, rows };
}

function EnemyStrength({ enemy }: { enemy: CounterNation }) {
    return <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs tabular-nums border-b border-border/60 pb-1.5">
        <span className="font-medium">Enemy</span>
        <span>{enemy.cities ?? "—"} cities · {enemy.score === null ? "—" : numberFormat.format(enemy.score)} score</span>
        {([["AIRCRAFT", enemy.aircraft, "Aircraft"], ["TANK", enemy.tanks, "Tanks"],
            ["SOLDIER", enemy.soldiers, "Soldiers"], ["SHIP", enemy.ships, "Ships"]] as const).map(([unit, value, label]) =>
            <span key={unit} className="inline-flex items-center gap-0.5"><MilitaryUnitIcon unit={unit} label={label} /><MilitaryQuantity value={value} label={label} /></span>)}
        <span title="Occupied offensive / defensive war slots">{enemy.off ?? "—"} off · {enemy.def ?? "—"} def</span>
    </div>;
}

function Recommendations({ output, openRoom, children }: { output: CounterResult; openRoom: (seed: RoomParticipantSeed) => void; children: ReactNode }) {
    const [selected, setSelected] = useState<Set<TableRowId>>(() => new Set());
    const [review, setReview] = useState(false);
    const adapted = useMemo(() => adapt(output), [output]);
    const candidates = useMemo(() => new Map(output.candidates.map(n => [n.id, n])), [output]);
    const chosen = useMemo(() => output.candidates.filter(n => selected.has(n.id)), [output.candidates, selected]);
    const useSelection = useCallback(() => openRoom(chosen.map(({id, name}) => ({id, name}))), [chosen, openRoom]);
    const getLabel = useCallback((id: TableRowId) => "Select " + (candidates.get(Number(id))?.name ?? id), [candidates]);
    const rowSelection = useMemo<TableRowSelection>(() => ({
        getRowId, selectedIds: selected, onSelectedIdsChange: setSelected, getLabel, showRowNumber: false,
    }), [selected, getLabel]);
    const matching = useMemo(() => review ? [...selected] : undefined, [review, selected]);
    const toggleReview = useCallback(() => setReview(previous => !previous), []);
    return <section aria-label="Recommended counters" className="min-w-0 space-y-1.5">
        <EnemyStrength enemy={output.enemy} />
        {output.candidates.length ? <InMemoryDataTable data={adapted.rows} columnsInfo={adapted.columns}
            sort={rankSort} getRowId={getRowId} rowSelection={rowSelection} showFilters showCustomize showExports
            searchLabel="Filter counters" matchingRowIds={matching}
            selectionReview={{ active: review, toggle: toggleReview, returnLabel: "Back to counters" }}
            toolbarLeadingActions={<h3 className="text-sm font-semibold whitespace-nowrap">{output.candidates.length} recommended</h3>}
            selectionActions={<Button type="button" size="sm" disabled={!chosen.length || chosen.length !== selected.size}
                onClick={useSelection}><MessageSquare className="size-3.5" aria-hidden="true" />Review in war room</Button>} />
            : <p className="text-sm text-muted-foreground">No recommended counters.</p>}
        {output.notes.length > 0 && <ul className="text-xs text-muted-foreground list-disc pl-4">
            {output.notes.map((note, i) => <li key={i}>{note.replace(/`/g, "")}</li>)}
        </ul>}
        <details><summary className="cursor-pointer text-xs text-muted-foreground pointer-coarse:py-2">Original result</summary>{children}</details>
    </section>;
}

export default function CounterRecommendations({ result, enemyId, openRoom, children }: {
    result: CommandActionResult; enemyId: number; openRoom: (participants: RoomParticipantSeed) => void; children: ReactNode;
}) {
    const output = useMemo(() => parseCounterResult(result.messages, enemyId), [result.messages, enemyId]);
    return output ? <Recommendations output={output} openRoom={openRoom}>{children}</Recommendations> : children;
}
