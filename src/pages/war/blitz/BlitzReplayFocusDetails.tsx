import { useMemo } from "react";
import { Anchor, Plane, Shield, Swords } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { WAR_STATUS_LABELS, labelFromOrdinal, type BlitzWarReplayState, type BlitzNationReplayState } from "./blitzApi";
import { BLITZ_COMPACT_TABLE_UNITS } from "./blitzMilitaryUnits";
import type { BlitzReplayFrameView } from "./blitzState";
import type { BlitzReplayFocus } from "./BlitzReplayActions";

const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
function Amount({current, initial}: {current?: number; initial?: number}) {
  if (current == null) return <span className="text-muted-foreground">—</span>;
  const change = initial == null ? null : current - initial;
  return <span className="inline-flex items-baseline gap-1 whitespace-nowrap tabular-nums">
    <span>{number.format(current)}</span>
    {change != null && change !== 0 && <span className={cn("text-[10px]", change < 0 ? "text-rose-500" : "text-emerald-500")}>{change > 0 ? "+" : ""}{number.format(change)}</span>}
  </span>;
}
function Control({war, id}: {war: BlitzWarReplayState; id: number}) {
  const side = id === war.declarerNationId ? 1 : 2;
  return <span className="inline-flex gap-1 text-muted-foreground">
    {war.groundControlOwnerOrdinal === side && <Swords aria-label="Ground control" className="size-3.5" />}
    {war.airSuperiorityOwnerOrdinal === side && <Plane aria-label="Air superiority" className="size-3.5" />}
    {war.blockadeOwnerOrdinal === side && <Anchor aria-label="Blockade" className="size-3.5" />}
    {(side === 1 ? war.attackerFortified : war.defenderFortified) && <Shield aria-label="Fortified" className="size-3.5" />}
  </span>;
}
type Props = {
  focus: BlitzReplayFocus;
  frame: BlitzReplayFrameView;
  initial: BlitzReplayFrameView | null;
  nationLabels: ReadonlyMap<number, {nationName: string}>;
  nationSides: ReadonlyMap<number, number>;
  onFocusChange: (focus: BlitzReplayFocus | null) => void;
};

/** End-of-turn inspection of the same entities as the ordered action grid. */
export function BlitzReplayFocusDetails({focus, frame, initial, nationLabels, nationSides, onFocusChange}: Props) {
  const current = useMemo(() => new Map(frame.nations.map(n => [n.nationId, n])), [frame.nations]);
  const baseline = useMemo(() => new Map(initial?.nations.map(n => [n.nationId, n]) ?? []), [initial]);
  const name = (id: number) => nationLabels.get(id)?.nationName ?? `Nation ${id}`;
  const active = focus.kind === "war" ? frame.wars.find(w => w.warIndex === focus.id) : undefined;
  const ended = focus.kind === "war" ? frame.actions?.find(a => a.kind === "conclude" && a.war.warIndex === focus.id)?.war : undefined;
  const war = active ?? ended;
  const related = focus.kind === "nation" ? frame.wars.filter(w => w.declarerNationId === focus.id || w.targetNationId === focus.id) : [];
  const ids = war ? [war.declarerNationId, war.targetNationId] : focus.nationIds;
  const status = focus.kind === "war" ? active ? "Active" : ended ? labelFromOrdinal(WAR_STATUS_LABELS, ended.statusOrdinal, "Ended") : "Not active this turn" : null;
  const displayNation = (id: number, state: BlitzNationReplayState | undefined, start: BlitzNationReplayState | undefined) => (
    <tr key={id} className="border-t border-border/70">
      <th scope="row" className="sticky left-0 bg-background p-1 text-left font-medium">
        <button type="button" className="flex max-w-44 items-center gap-1.5 truncate text-left hover:text-primary" onClick={() => onFocusChange({kind:"nation", id, label:name(id), nationIds:[id]})}>
          <span className={cn("h-3 w-0.5 shrink-0", nationSides.get(id) === 0 ? "bg-sky-500" : nationSides.get(id) === 1 ? "bg-rose-500" : "bg-muted-foreground")} />
          {name(id)}
        </button>
      </th>
      {war && <td className="p-1 tabular-nums whitespace-nowrap">{id === war.declarerNationId ? war.attackerResistance : war.defenderResistance} · {id === war.declarerNationId ? war.attackerMaps : war.defenderMaps}</td>}
      {war && <td className="p-1"><Control war={war} id={id} /></td>}
      {BLITZ_COMPACT_TABLE_UNITS.map(u => <td key={u.ordinal} className="p-1 text-right"><Amount current={state?.unitsByMilitaryUnitOrdinal[u.ordinal]} initial={start?.unitsByMilitaryUnitOrdinal[u.ordinal]} /></td>)}
      <td className="p-1 text-right"><Amount current={state && state.avgInfraCents / 100} initial={start && start.avgInfraCents / 100}/></td>
      <td className="p-1 whitespace-nowrap text-right">{state ? state.vmTurns > 0 ? `VM ${state.vmTurns}` : state.beigeTurns > 0 ? `Beige ${state.beigeTurns}` : "—" : "—"}</td>
    </tr>
  );
  return <section id="blitz-replay-focus" aria-label="Focused replay state" className="min-w-0 border-y border-border/70 py-1.5">
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
      <span className="font-medium">{focus.label}</span>
      <span className="text-muted-foreground">{frame.label} · {status ?? `${related.length} active wars`}</span>
      <Button variant="ghost" size="sm" className="ml-auto h-7 px-2" onClick={() => onFocusChange(null)}>All actions</Button>
    </div>
    <div className="overflow-x-auto">
      <table className="w-full whitespace-nowrap text-xs" aria-label="End of turn military compared with initial">
        <thead className="text-muted-foreground"><tr><th className="sticky left-0 bg-background p-1 text-left font-normal">End of turn</th>
          {war && <th className="p-1 text-left font-normal" title="Resistance and MAP">R · MAP</th>}
          {war && <th className="p-1 text-left font-normal">Control</th>}
          {BLITZ_COMPACT_TABLE_UNITS.map(u => <th key={u.ordinal} className="p-1 text-right font-normal" title={u.label}>{u.emoji}</th>)}
          <th className="p-1 text-right font-normal">Infra</th><th className="p-1 text-right font-normal">Protection</th>
        </tr></thead>
        <tbody>{ids.map(id => displayNation(id,current.get(id),baseline.get(id)))}</tbody>
      </table>
    </div>
    {related.length > 0 && <div className="mt-1 flex flex-wrap items-center gap-1 text-xs">
      {related.map(w => {const other = w.declarerNationId === focus.id ? w.targetNationId : w.declarerNationId; return <Button key={w.warIndex} variant="outline" size="sm" className="h-6 px-1.5" onClick={() => onFocusChange({kind:"war", id:w.warIndex, label:`${name(w.declarerNationId)} ↔ ${name(w.targetNationId)}`, nationIds:[w.declarerNationId,w.targetNationId]})}>
        {w.declarerNationId === focus.id ? "→" : "←"} {name(other)} <span className="ml-1 text-muted-foreground tabular-nums">{w.declarerNationId === focus.id ? w.attackerResistance : w.defenderResistance}/{w.declarerNationId === focus.id ? w.defenderResistance : w.attackerResistance}</span>
      </Button>;})}
    </div>}
  </section>;
}
