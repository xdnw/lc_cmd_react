import { useCallback, useMemo, useState } from "react";
import { Anchor, Crosshair, Plane, Shield, Swords } from "lucide-react";

import { Input } from "@/components/ui/input";
import type { JSONValue } from "@/lib/internaltypes";
import { cn } from "@/lib/utils";
import type { ConfigColumns, TableCustomCellRenderers } from "@/pages/custom_table/DataTable";
import { InMemoryDataTable } from "@/pages/custom_table/InMemoryDataTable";
import { ATTACK_TYPE_LABELS, MILITARY_UNIT_LABELS, SUCCESS_TYPE_LABELS, WAR_STATUS_LABELS, WAR_TYPE_LABELS, labelFromOrdinal, type BlitzReplayAction } from "./blitzApi";
import { BLITZ_DISPLAY_UNITS } from "./blitzMilitaryUnits";

const numberFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
const compactFormat = new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 });
const ROW_THRESHOLD = 12;
const CONTROL_ICONS = [Swords, Plane, Anchor, Shield, Shield] as const;
const CONTROL_NAMES = ["Ground control", "Air superiority", "Blockade", "Fortified", "Fortified"] as const;
const enum C {
  Sequence, Actor, Target, Action, Outcome, ActorLoss, TargetLoss, Infra, ActorState, TargetState, Control,
  RowId, ActorId, TargetId, War, ActorSide, TargetSide, Success,
}
export type BlitzReplayFocus = { kind: "nation" | "war"; id: number; label: string; nationIds: readonly number[] };
type Props = {
  actions: readonly BlitzReplayAction[] | null;
  frameKey: string;
  nationLabels: ReadonlyMap<number, { nationName: string }>;
  nationSides: ReadonlyMap<number, number>;
  replayIdentity: object | null;
  focus: BlitzReplayFocus | null;
  onFocusChange: (focus: BlitzReplayFocus | null) => void;
};

function lossText(losses: readonly number[]) {
  return losses.flatMap((count, ordinal) => {
    if (count <= 0) return [];
    const name = labelFromOrdinal(MILITARY_UNIT_LABELS, ordinal, `unit ${ordinal}`).toLowerCase();
    const label = count !== 1 && name !== "aircraft" && !name.endsWith("s") ? `${name}s` : name;
    return [`${numberFormat.format(count)} ${label}`];
  }).join(", ");
}
function numbers(value: JSONValue): number[] { return Array.isArray(value) ? value.map(Number) : []; }
function warTypeName(ordinal: number) {
  const label = labelFromOrdinal(WAR_TYPE_LABELS, ordinal, "War");
  return label === "Ord" ? "Ordinary war" : label === "Attr" ? "Attrition war" : label;
}
const sideTone = (side: number) => side === 0 ? "bg-sky-500" : side === 1 ? "bg-rose-500" : "bg-muted-foreground/50";

function toRow(action: BlitzReplayAction, sequence: number, frameKey: string, name: (id: number) => string, sides: ReadonlyMap<number, number>): JSONValue[] {
  const war = action.war;
  const isAttack = action.kind === "attack";
  const actor = isAttack ? action.actorNationId : war.declarerNationId;
  const target = isAttack ? action.targetNationId : war.targetNationId;
  const originalActor = actor === war.declarerNationId;
  const status = labelFromOrdinal(WAR_STATUS_LABELS, war.statusOrdinal, "War ended");
  const variant = isAttack && action.groundVariantOrdinal === 1 ? " · infantry" : isAttack && action.groundVariantOrdinal === 2 ? " · no munitions" : "";
  const actionTitle = isAttack ? labelFromOrdinal(ATTACK_TYPE_LABELS, action.attackTypeOrdinal, "Attack") + variant
    : action.kind === "declare" ? warTypeName(war.warTypeOrdinal) : "War ended";
  const outcome = isAttack ? action.outcomeOrdinal == null ? "" : labelFromOrdinal(SUCCESS_TYPE_LABELS, action.outcomeOrdinal, "Unknown")
    : action.kind === "declare" ? "Declared"
    : status === "Attacker Victory" ? `${name(war.declarerNationId)} wins` : status === "Defender Victory" ? `${name(war.targetNationId)} wins` : status;
  const relativeOwner = (owner: number) => owner === 1 || owner === 2 ? (owner === 1) === originalActor ? 1 : 2 : 0;
  return [
    sequence, name(actor), name(target), actionTitle, outcome,
    isAttack ? action.actorLossesByMilitaryUnitOrdinal : [], isAttack ? action.targetLossesByMilitaryUnitOrdinal : [],
    isAttack ? action.infraLossCents / 100 : null,
    originalActor ? [war.attackerResistance, war.attackerMaps] : [war.defenderResistance, war.defenderMaps],
    originalActor ? [war.defenderResistance, war.defenderMaps] : [war.attackerResistance, war.attackerMaps],
    war.statusOrdinal === 0 ? [
      relativeOwner(war.groundControlOwnerOrdinal), relativeOwner(war.airSuperiorityOwnerOrdinal), relativeOwner(war.blockadeOwnerOrdinal),
      war.attackerFortified ? relativeOwner(1) : 0, war.defenderFortified ? relativeOwner(2) : 0,
    ] : [],
    `${frameKey}:${sequence}`, actor, target, war.warIndex, sides.get(actor) ?? -1, sides.get(target) ?? -1,
    isAttack ? action.outcomeOrdinal ?? -1 : -1,
  ];
}
const rowId = (row: JSONValue[]) => String(row[C.RowId]);

function createColumns(focusOn: (focus: BlitzReplayFocus) => void): ConfigColumns[] {
  const renderers: TableCustomCellRenderers = {
    "replay-nation": props => (
      <button type="button" className="flex w-full min-w-0 items-center gap-1.5 text-left font-medium hover:text-primary focus-visible:outline focus-visible:outline-1"
        title={`Filter actions involving ${props.name}`} aria-label={`Filter actions involving ${props.name}`}
        onClick={() => focusOn({ kind: "nation", id: Number(props.id), label: String(props.name), nationIds: [Number(props.id)] })}>
        <span aria-hidden className={cn("h-3.5 w-0.5 shrink-0 rounded-sm", sideTone(Number(props.side)))} />
        <span className="truncate">{String(props.name)}</span>
      </button>
    ),
    "replay-action": props => (
      <button type="button" className="group flex w-full min-w-0 items-center gap-1 text-left hover:text-primary focus-visible:outline focus-visible:outline-1"
        title={`Filter actions in this war: ${props.pair}`} aria-label={`${props.text}; filter actions in this war`}
        onClick={() => focusOn({ kind: "war", id: Number(props.war), label: String(props.pair), nationIds: numbers(props.nationIds) })}>
        <span className="truncate">{String(props.text)}</span><Crosshair aria-hidden className="ml-auto size-3 shrink-0 text-muted-foreground opacity-40 group-hover:opacity-100 group-focus-visible:opacity-100" />
      </button>
    ),
    "replay-outcome": props => {
      const result = Number(props.success);
      return <span title={String(props.text)} className={cn("truncate font-medium", result === 0 ? "text-red-600 dark:text-red-400" : result === 3 ? "text-emerald-600 dark:text-emerald-400" : result === 1 ? "text-amber-600 dark:text-amber-400" : undefined)}>{String(props.text)}</span>;
    },
    "replay-loss": props => {
      const values = numbers(props.values);
      if (!values.some(x => x > 0)) return <span className="text-muted-foreground/60">—</span>;
      return <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 tabular-nums" title={String(props.text)}>
        <span className="sr-only">{String(props.text)}</span>
        {values.map((count, ordinal) => count > 0 && <span key={ordinal} aria-hidden className="inline-flex items-center gap-0.5 whitespace-nowrap">
          <span className="text-[11px]">{BLITZ_DISPLAY_UNITS.find(unit => unit.ordinal === ordinal)?.emoji ?? labelFromOrdinal(MILITARY_UNIT_LABELS, ordinal, "?")}</span><span>{compactFormat.format(count)}</span>
        </span>)}
      </span>;
    },
    "replay-state": props => {
      const res = Number(props.res), maps = Number(props.maps);
      return <span className="flex items-center gap-1 tabular-nums" title={`Resistance ${res}, MAP ${maps}`} aria-label={`Resistance ${res}, MAP ${maps}`}>
        <span className="relative inline-flex h-4 min-w-9 items-center justify-center overflow-hidden rounded-sm bg-muted">
          <span aria-hidden className={cn("absolute inset-y-0 left-0", res <= 25 ? "bg-red-500/35" : res <= 50 ? "bg-amber-500/30" : "bg-emerald-500/25")} style={{ width: `${Math.max(0, Math.min(100, res))}%` }} />
          <span className="relative font-medium">{res}</span>
        </span><span className="min-w-4 text-right text-muted-foreground">{maps}</span>
      </span>;
    },
    "replay-control": props => {
      const owners = numbers(props.owners);
      if (!owners.some(Boolean)) return <span className="text-muted-foreground/60">—</span>;
      return <span className="inline-flex flex-wrap gap-1">
        {owners.map((owner, i) => {
          const Icon = CONTROL_ICONS[i];
          if (!owner || !Icon) return null;
          const label = `${CONTROL_NAMES[i]}: ${owner === 1 ? props.actor : props.target}`;
          const side = Number(owner === 1 ? props.actorSide : props.targetSide);
          return <span key={i} title={label} className={cn("inline-flex items-center gap-px", side === 0 ? "text-sky-600 dark:text-sky-400" : side === 1 ? "text-rose-600 dark:text-rose-400" : "text-muted-foreground")}>
            <Icon aria-hidden className="size-3.5" /><span aria-hidden className="text-[11px]">{owner === 1 ? "←" : "→"}</span><span className="sr-only">{label}</span>
          </span>;
        })}
      </span>;
    },
  };
  const custom = (index: C, title: string, width: number, rendererKey: string,
      build: (value: JSONValue, row: JSONValue[]) => { text: string; props: Record<string, JSONValue>; sortValue?: string | number },
      sortable = false, headerTitle?: string): ConfigColumns => ({
    index, title, headerTitle, width, sortable, draggable: true, customCellRenderers: renderers,
    cell: (value, { row }) => {
      const { text, props, sortValue } = build(value, row);
      return { view: { kind: "custom", rendererKey, props }, sortValue, filterText: text, exportText: text, inspectText: text };
    },
  });
  const nation = (index: C.Actor | C.Target, title: string, id: C, side: C) =>
    custom(index, title, 120, "replay-nation", (value, row) => ({
      text: String(value), props: { name: value, id: row[id], side: row[side] }, sortValue: String(value),
    }), true);
  const loss = (index: C, title: string, width: number) => custom(index, title, width, "replay-loss", value => {
    const text = lossText(numbers(value)); return { text, props: { values: value, text } };
  });
  const state = (index: C, title: string, headerTitle: string) => custom(index, title, 90, "replay-state", value => {
    const [res, maps] = numbers(value); return { text: `${res} resistance, ${maps} MAP`, props: { res, maps }, sortValue: res };
  }, true, headerTitle);
  return [
    { title: "#", headerTitle: "Execution order", index: C.Sequence, type: "number", sortable: true, draggable: true, width: 38, pinIdentity: true },
    { ...nation(C.Actor, "Actor", C.ActorId, C.ActorSide), pinIdentity: true }, nation(C.Target, "Target", C.TargetId, C.TargetSide),
    custom(C.Action, "Action", 145, "replay-action", (value, row) => ({
      text: String(value), props: { text: value, war: row[C.War], nationIds: [row[C.ActorId], row[C.TargetId]], pair: [String(row[C.Actor]), String(row[C.Target])].sort().join(" ↔ ") }, sortValue: String(value),
    }), true),
    custom(C.Outcome, "Outcome", 120, "replay-outcome", (value, row) => ({
      text: String(value), props: { text: value, success: row[C.Success] }, sortValue: String(value),
    }), true),
    loss(C.ActorLoss, "Actor losses", 108), loss(C.TargetLoss, "Target losses", 118),
    { title: "Infra", headerTitle: "Target infrastructure destroyed", index: C.Infra, type: "number", sortable: true, draggable: true, width: 62 },
    state(C.ActorState, "Actor R · MAP", "Actor resistance and military action points after action"),
    state(C.TargetState, "Target R · MAP", "Target resistance and military action points after action"),
    custom(C.Control, "Control", 118, "replay-control", (value, row) => ({
      text: numbers(value).flatMap((owner, i) => owner ? [`${CONTROL_NAMES[i]}: ${owner === 1 ? row[C.Actor] : row[C.Target]}`] : []).join(", "),
      props: { owners: value, actor: row[C.Actor], target: row[C.Target], actorSide: row[C.ActorSide], targetSide: row[C.TargetSide] },
    }), false, "Tactical control after action; arrows indicate actor (left) or target (right) ownership"),
  ];
}

/** Row state belongs to that event, not the end-of-turn roster. */
export function BlitzReplayActions({ actions, frameKey, nationLabels, nationSides, replayIdentity, focus, onFocusChange }: Props) {
  const [query, setQuery] = useState("");
  const [previousReplay, setPreviousReplay] = useState(replayIdentity);
  if (previousReplay !== replayIdentity) {
    setPreviousReplay(replayIdentity); setQuery("");
  }
  const [previousFocus, setPreviousFocus] = useState(focus);
  if (previousFocus !== focus) {
    setPreviousFocus(focus); setQuery("");
  }
  const focusOn = useCallback((next: BlitzReplayFocus) => {
    onFocusChange(focus?.kind === next.kind && focus.id === next.id ? null : next);
  }, [focus, onFocusChange]);
  const columns = useMemo(() => createColumns(focusOn), [focusOn]);
  const rows = useMemo(() => {
    const nationName = (id: number) => nationLabels.get(id)?.nationName || `Nation ${id}`;
    return (actions ?? []).map((action, i) => toRow(action, i + 1, frameKey, nationName, nationSides));
  }, [actions, frameKey, nationLabels, nationSides]);
  const filtered = useMemo(() => {
    const search = query.trim().toLowerCase();
    return rows.filter(row => {
      if (focus?.kind === "war" && row[C.War] !== focus.id) return false;
      if (focus?.kind === "nation" && row[C.ActorId] !== focus.id && row[C.TargetId] !== focus.id) return false;
      return !search || [C.Actor, C.Target, C.ActorId, C.TargetId].some(i => String(row[i]).toLowerCase().includes(search));
    });
  }, [rows, focus, query]);
  const large = filtered.length > ROW_THRESHOLD;
  const tools = <div className="flex min-w-0 flex-wrap items-center gap-2">
    <Input aria-label="Filter actions by nation" placeholder="Find nation" value={query} onChange={event => setQuery(event.target.value)} className="h-7 w-36 sm:w-48" />
    {filtered.length !== rows.length && <span className="text-xs text-muted-foreground tabular-nums">{filtered.length} of {rows.length} actions</span>}
  </div>;
  return <section aria-label="Actions this turn" className="min-w-0">
    {actions === null ? <p className="text-xs text-muted-foreground">Action history unavailable for this replay.</p> : filtered.length === 0 ? <div className="space-y-2">{tools}<p className="py-2 text-sm text-muted-foreground">{actions.length === 0 ? "No actions." : "No matching actions."}</p></div> : null}
      <div className="min-w-0" hidden={filtered.length === 0} style={large ? { height: `min(45vh, ${Math.min(420, 80 + filtered.length * 30)}px)`, minHeight: 130 } : undefined}>
        <InMemoryDataTable columnsInfo={columns} data={filtered} getRowId={rowId} showIndexColumn={false}
          showExports showCustomize density="compact" shortTableRowThreshold={ROW_THRESHOLD}
          preferVirtualized={large} fillAvailableHeight={large} toolbarLeadingActions={filtered.length > 0 ? tools : undefined}
          virtualizationTuning={{ defaultItemHeight: 30, overscan: 8, increaseViewportBy: { top: 80, bottom: 120 } }} />
      </div>
  </section>;
}
