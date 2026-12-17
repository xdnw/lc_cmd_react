import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ConfigColumns } from "@/pages/custom_table/DataTable";
import { InMemoryDataTable } from "@/pages/custom_table/InMemoryDataTable";
import type { JSONValue } from "@/lib/internaltypes";
import { participantLabelByNationId, plannerNationRows, type BlitzPlanResponse } from "./blitzApi";
import { buildReplayTimeline } from "./blitzState";
import { BLITZ_DISPLAY_UNITS } from "./blitzMilitaryUnits";

const metrics = [
  ...BLITZ_DISPLAY_UNITS.map(u => ({ key: String(u.ordinal), label: u.label, ordinal: u.ordinal })),
  { key: "infra", label: "Average infra", ordinal: null },
];
const rowId = (r: JSONValue[]) => String(r[4]);
function columns(width:number):ConfigColumns[] {
  const identity=Math.max(105,Math.min(260,Math.floor(width*0.34)));
  const numberWidth=Math.max(62,Math.floor((width-identity-12)/3));
  return [
    { title: "Nation", index: 0, width: identity, sortable: true, draggable: true, pinIdentity: true },
    { title: "Previous", index: 1, width: numberWidth, sortable: true, draggable: true },
    { title: "Latest", index: 2, width: numberWidth, sortable: true, draggable: true },
    { title: "Change", index: 3, width: numberWidth, sortable: true, draggable: true },
  ];
}

export function terminalNationComparison(previous: BlitzPlanResponse, latest: BlitzPlanResponse) {
  if (!previous.trace || !latest.trace) return null;
  const a = buildReplayTimeline(previous), b = buildReplayTimeline(latest);
  const x = a.getFrame(a.frameCount - 1), y = b.getFrame(b.frameCount - 1);
  if (!x || !y || x.absoluteTurn !== y.absoluteTurn || previous.currentTurn !== latest.currentTurn) return null;
  const before = new Map(x.nations.map(n => [n.nationId, n]));
  const oldSides = new Map(plannerNationRows(previous).map(n => [n.nationId,n.sideOrdinal]));
  const sides = new Map(plannerNationRows(latest).map(n => [n.nationId,n.sideOrdinal]));
  const names = participantLabelByNationId(latest);
  const rows = y.nations.flatMap(n => {
    const old = before.get(n.nationId), side = sides.get(n.nationId);
    if (!old || side === undefined || oldSides.get(n.nationId) !== side) return [];
    return [{ id:n.nationId, name:names.get(n.nationId)?.nationName || `#${n.nationId}`, side, before:old, after:n }];
  });
  return {turn:y.absoluteTurn, rows};
}

/** Compare actual captured ending stocks, not losses or the optimizer's
 * score. Materialize only when the officer opens the nation comparison. */
export function BlitzNationRunComparison({previous,latest}:{previous:BlitzPlanResponse;latest:BlitzPlanResponse}) {
  const comparison = useMemo(() => terminalNationComparison(previous,latest),[previous,latest]);
  const tableRef=useRef<HTMLDivElement>(null);
  const [width,setWidth]=useState(480);
  useLayoutEffect(()=>{
    const node=tableRef.current;
    if(!node)return;
    setWidth(Math.floor(node.clientWidth));
    if(typeof ResizeObserver==="undefined")return;
    const observer=new ResizeObserver(([entry])=>setWidth(Math.floor(entry.contentRect.width)));
    observer.observe(node);
    return ()=>observer.disconnect();
  },[comparison]);
  const cols=useMemo(()=>columns(width),[width]);
  const [side,setSide] = useState("0");
  const [metricKey,setMetricKey] = useState(metrics.find(m=>m.label.toLowerCase()==="aircraft")?.key ?? metrics[0]?.key ?? "infra");
  const metric = metrics.find(m=>m.key===metricKey) ?? metrics[0];
  const data = useMemo(() => {
    const value = (n: NonNullable<typeof comparison>["rows"][number]["before"]) => metric.ordinal===null?n.avgInfraCents/100:n.unitsByMilitaryUnitOrdinal[metric.ordinal] ?? 0;
    return (comparison?.rows ?? []).filter(n=>n.side===Number(side)).map(n=>{
      const a=value(n.before),b=value(n.after);
      return [n.name,a,b,Math.round((b-a)*100)/100,n.id] as JSONValue[];
    }).sort((a,b)=>Math.abs(Number(b[3]))-Math.abs(Number(a[3]))||String(a[0]).localeCompare(String(b[0])));
  },[comparison,side,metric]);
  if (!comparison) return <p className="py-2 text-xs text-muted-foreground">Both runs need a captured replay with the same starting and ending turns.</p>;
  return <section aria-label="Nation outcome comparison" className="min-w-0 space-y-2">
    <div className="flex flex-wrap items-center gap-2">
      <select aria-label="Compare nations from side" value={side} onChange={e=>setSide(e.target.value)} className="h-7 rounded border border-input bg-background px-1.5 text-xs"><option value="0">Attackers</option><option value="1">Defenders</option></select>
      <select aria-label="Compare remaining military or infra" value={metricKey} onChange={e=>setMetricKey(e.target.value)} className="h-7 rounded border border-input bg-background px-1.5 text-xs">{metrics.map(m=><option key={m.key} value={m.key}>{m.label}</option>)}</select>
      <span className="ml-auto text-xs text-muted-foreground tabular-nums">{data.length} shared nations · end turn {comparison.turn}</span>
    </div>
    <div ref={tableRef} className={data.length>10?"h-[min(52dvh,32rem)] min-h-0 min-w-0 sm:h-[min(54dvh,32rem)]":"min-w-0"}>
      <InMemoryDataTable columnsInfo={cols} data={data} getRowId={rowId} density="compact" showIndexColumn={false}
       showFilters showExports={false} showCustomize={false} searchLabel="Find nation" preferVirtualized={data.length>10} fillAvailableHeight={data.length>10} shortTableRowThreshold={10}/>
    </div>
  </section>;
}
