import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowLeftRight, History } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { BlitzNationRunComparison } from "./BlitzNationRunComparison";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import type { ConfigColumns } from "@/pages/custom_table/DataTable";
import { InMemoryDataTable } from "@/pages/custom_table/InMemoryDataTable";
import type { JSONValue } from "@/lib/internaltypes";
import { assignments, BLITZ_OBJECTIVE_LABELS, BLITZ_SIDE_MODE_LABELS, BLITZ_REBUY_MODE_LABELS, labelFromOrdinal, participantLabelByNationId, plannerNationRows, WAR_TYPE_LABELS } from "./blitzApi";
import { BLITZ_DISPLAY_UNITS } from "./blitzMilitaryUnits";
import { summarizeBlitzReplay, type BlitzTraceSideSummary } from "./blitzState";
import { compareBlitzOpenings, sameVisibleBlitzScenario, type AcceptedBlitzRun } from "./blitzRunComparison";

const format = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
const scoreFormat = new Intl.NumberFormat(undefined, { maximumSignificantDigits: 4 });
const changeId = (row: JSONValue[]) => String(row[3]);

function changeColumns(width: number): ConfigColumns[] {
  const nameWidth = Math.max(100, Math.floor((width - 144) / 2));
  return [
    { title: "Declarer", index: 0, width: nameWidth, sortable: true, draggable: true, pinIdentity: true },
    { title: "Target", index: 1, width: nameWidth, sortable: true, draggable: true },
    { title: "Change", index: 2, width: 140, sortable: true, draggable: true },
  ];
}

function runCaption(run: AcceptedBlitzRun) {
  return [
    labelFromOrdinal(BLITZ_SIDE_MODE_LABELS, run.request.sideModeOrdinal, "Side"),
    labelFromOrdinal(BLITZ_OBJECTIVE_LABELS, run.request.objectiveOrdinal ?? -1, "Goal"),
    labelFromOrdinal(BLITZ_REBUY_MODE_LABELS, run.request.rebuyModeOrdinal, "Rebuy"),
  ].join(" · ");
}

function overview(run: AcceptedBlitzRun) {
  const response = run.response;
  const rows = plannerNationRows(response);
  const sides = new Map(rows.map(n => [n.nationId, n.sideOrdinal]));
  const opening = assignments(response);
  const counts = [0, 1].map(side => {
    const wars = opening.filter(war => sides.get(war.declarerNationId) === side);
    return { wars: wars.length, targets: new Set(wars.map(war => war.targetNationId)).size, targetPopulation: rows.filter(row => row.sideOrdinal === 1 - side).length };
  });
  return { counts, totals: summarizeBlitzReplay(response.trace) };
}

function RunComparison({ runs, current, disabled, onRestore, onClose }: {
  runs: readonly AcceptedBlitzRun[];
  current: AcceptedBlitzRun | null;
  disabled: boolean;
  onRestore: (run: AcceptedBlitzRun) => void;
  onClose: () => void;
}) {
  const [restoreId, setRestoreId] = useState<number | null>(null);
  const ordered = useMemo(() => [...runs].reverse(), [runs]);
  const data = useMemo(() => ordered.map(overview), [ordered]);
  const previous = runs[1], latest = runs[0];
  const comparable = previous ? sameVisibleBlitzScenario(previous, latest) : false;
  const changes = useMemo(() => previous ? compareBlitzOpenings(previous.response, latest.response) : [], [previous, latest]);
  const changeRows = useMemo(() => {
    if (!previous) return [];
    const labels = new Map([...participantLabelByNationId(previous.response), ...participantLabelByNationId(latest.response)]);
    const name = (id: number) => labels.get(id)?.nationName ?? `#${id}`;
    return changes.map(c => {
      const before = c.previous && labelFromOrdinal(WAR_TYPE_LABELS, c.previous.warTypeOrdinal, "War");
      const after = c.latest && labelFromOrdinal(WAR_TYPE_LABELS, c.latest.warTypeOrdinal, "War");
      const change = before && after ? `${before} → ${after}` : after ? `Added · ${after}` : `Removed · ${before}`;
      return [name(c.declarerId), name(c.targetId), change, c.key] as JSONValue[];
    }).sort((a, b) => String(a[0]).localeCompare(String(b[0])) || String(a[1]).localeCompare(String(b[1])));
  }, [changes, latest, previous]);
  const gridRef = useRef<HTMLDivElement>(null);
  const [gridWidth, setGridWidth] = useState(480);
  const hasChanges = changeRows.length > 0;
  useLayoutEffect(() => {
    const node = gridRef.current;
    if (!node || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => setGridWidth(Math.floor(entry.contentRect.width)));
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasChanges]);
  const columns = useMemo(() => changeColumns(gridWidth), [gridWidth]);
  const value = (n: number | undefined | null) => n == null ? "—" : format.format(n);
  const sideRows: { label: string; render: (s: BlitzTraceSideSummary | undefined) => string }[] = [
    { label: "Wars won", render: s => value(s?.warsWon) },
    { label: "Wars lost", render: s => value(s?.warsLost) },
    { label: "Infra lost", render: s => value(s?.infraLost) },
    ...BLITZ_DISPLAY_UNITS.filter(unit => data.some(d => (d.totals?.attackers.unitLossesByMilitaryUnitOrdinal[unit.ordinal] ?? 0) > 0 || (d.totals?.defenders.unitLossesByMilitaryUnitOrdinal[unit.ordinal] ?? 0) > 0)).map(unit => ({
      label: `${unit.emoji} lost`,
      render: (s: BlitzTraceSideSummary | undefined) => value(s?.unitLossesByMilitaryUnitOrdinal[unit.ordinal] ?? (s ? 0 : null)),
    })),
  ];
  const metricCell = "border-b border-border/60 px-1 py-1 text-right tabular-nums sm:px-2";
  const restoring = runs.find(run => run.id === restoreId);
  return <Tabs defaultValue="summary" className="flex min-w-0 min-h-0 flex-col gap-2">
    {previous && <TabsList aria-label="Run comparison details" className="w-full"><TabsTrigger value="summary">Summary</TabsTrigger><TabsTrigger value="opening" aria-label="Opening changes"><span className="sm:hidden">Openings</span><span className="hidden sm:inline">Opening changes</span></TabsTrigger><TabsTrigger value="nations" aria-label="Nation outcomes" disabled={!previous.response.trace || !latest.response.trace}><span className="sm:hidden">Nations</span><span className="hidden sm:inline">Nation outcomes</span></TabsTrigger></TabsList>}
    <TabsContent value="summary" className="min-w-0 space-y-2">
    <div className="min-w-0 overflow-x-auto">
      <table className="w-full min-w-[21rem] border-collapse text-xs">
        <thead>
          <tr><th className="w-[23%] text-left" />
            {ordered.map((run, i) => <th key={run.id} colSpan={2} className="border-b border-border px-1 pb-1.5 text-left align-top sm:px-2">
              <div className="flex flex-wrap items-center justify-between gap-1">
                <span className="text-sm font-semibold">{ordered.length === 1 ? "Latest run" : i === 0 ? "Previous run" : "Latest run"} #{run.id}{current?.id === run.id ? " · Loaded" : ""}</span>
                <Button size="sm" variant="outline" disabled={disabled} onClick={() => setRestoreId(run.id)} aria-label={`Restore run #${run.id}`}>Restore</Button>
              </div>
              <div className="font-normal text-muted-foreground">Turn {run.response.currentTurn} · {run.response.horizonTurns} turns · {run.request.runAssignment ? "Optimized" : "Simulated"}</div>
              <div className="font-normal text-muted-foreground">{runCaption(run)}</div>
            </th>)}
          </tr>
          <tr><th className="px-1 py-1 text-left font-medium">Mean score</th>{ordered.map(run => <td key={run.id} colSpan={2} className="px-2 py-1 text-right tabular-nums">{run.response.objective ? scoreFormat.format(run.response.objective.scoreMean) : "—"}</td>)}</tr>
          {previous && !comparable && <tr><td colSpan={1 + ordered.length * 2} className="pb-1 text-xs text-amber-600 dark:text-amber-400">Scenario or goal changed between runs; scores are not directly comparable.</td></tr>}
          <tr><th className="border-b border-border py-1 text-left font-normal text-muted-foreground" />{ordered.flatMap(run => ["Attackers", "Defenders"].map((side, i) => <th key={`${run.id}:${i}`} className={`border-b border-border px-1 py-1 text-right font-medium sm:px-2 ${i === 0 ? "text-sky-500" : "text-rose-500"}`}><span className="hidden sm:inline">{side}</span><span className="sm:hidden" aria-label={side}>{i === 0 ? "Atk" : "Def"}</span></th>))}</tr>
        </thead>
        <tbody>
          {(["wars", "targets"] as const).map(which => <tr key={which}><th className="border-b border-border/60 px-1 py-1 text-left font-normal">{which === "wars" ? "Opening wars" : "Targets covered"}</th>{data.flatMap((d, i) => d.counts.map((v, side) => <td key={`${i}:${side}`} className={metricCell}>{which === "targets" ? `${value(v.targets)}/${value(v.targetPopulation)}` : value(v.wars)}</td>))}</tr>)}
          <tr><th colSpan={1 + ordered.length * 2} className="px-1 pt-2 pb-0.5 text-left font-medium text-muted-foreground">Captured replay totals</th></tr>
          {sideRows.map(row => <tr key={row.label}><th className="border-b border-border/60 px-1 py-1 text-left font-normal">{row.label}</th>{data.flatMap((d, i) => [d.totals?.attackers, d.totals?.defenders].map((side, j) => <td className={metricCell} key={`${i}:${j}`}>{row.render(side)}</td>))}</tr>)}
          {data.some(d => !d.totals) && <tr><td colSpan={1 + 2 * ordered.length} className="pt-1 text-muted-foreground">— No captured replay totals</td></tr>}
        </tbody>
      </table>
    </div>
    {restoring && <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-border bg-muted/30 p-2 text-xs">
      <span>Restore run #{restoring.id}? Replaces the current draft, settings and pins.</span>
      <div className="flex gap-1"><Button size="sm" variant="ghost" onClick={() => setRestoreId(null)}>Keep draft</Button>
        <Button size="sm" disabled={disabled} onClick={() => { onRestore(restoring); onClose(); }}>Restore draft</Button></div>
    </div>}
    </TabsContent>
    {previous && <><TabsContent value="opening" className="min-w-0 min-h-0">
      <div className="mb-1 flex flex-wrap items-baseline justify-between gap-2">
        
        <span className="text-xs tabular-nums text-muted-foreground">{changes.filter(c => !c.previous).length} added · {changes.filter(c => !c.latest).length} removed · {changes.filter(c => c.previous && c.latest).length} war type changed</span>
      </div>
      {changeRows.length ? <div ref={gridRef} className={changeRows.length > 10 ? "h-64 min-w-0 min-h-0 sm:h-80" : ""}>
        <InMemoryDataTable columnsInfo={columns} data={changeRows} getRowId={changeId} density="compact" showIndexColumn={false}
          showFilters showExports={false} showCustomize={false} searchLabel="Find changed nation" preferVirtualized={changeRows.length > 10} fillAvailableHeight={changeRows.length > 10} shortTableRowThreshold={10}/>
      </div> : <div className="py-2 text-xs text-muted-foreground">Same opening wars and types.</div>}
      </TabsContent>
      <TabsContent value="nations"><BlitzNationRunComparison previous={previous.response} latest={latest.response}/></TabsContent>
    </>}
  </Tabs>;
}

export function BlitzRunHistory({ runs, currentResponse, disabled, onRestore }: {
  runs: readonly AcceptedBlitzRun[];
  currentResponse: AcceptedBlitzRun["response"] | null;
  disabled: boolean;
  onRestore: (run: AcceptedBlitzRun) => void;
}) {
  const [open, setOpen] = useState(false);
  if (!runs.length) return null;
  return <Dialog open={open} onOpenChange={setOpen}>
    <DialogTrigger asChild><Button size="sm" variant="outline">{runs.length > 1 ? <ArrowLeftRight className="size-3.5" /> : <History className="size-3.5" />}{runs.length > 1 ? "Compare runs" : "Run results"}</Button></DialogTrigger>
    <DialogContent aria-describedby={undefined} className="max-h-[90dvh] min-w-0 overflow-y-auto p-3 sm:w-[calc(100%-2rem)] sm:max-w-[50rem] sm:overflow-y-auto sm:p-4">
      <DialogTitle className="text-base">{runs.length > 1 ? "Compare runs" : "Run results"}</DialogTitle>
      {open && <RunComparison runs={runs} current={runs.find(run => run.response === currentResponse) ?? null} disabled={disabled} onRestore={onRestore} onClose={() => setOpen(false)} />}
    </DialogContent>
  </Dialog>;
}
