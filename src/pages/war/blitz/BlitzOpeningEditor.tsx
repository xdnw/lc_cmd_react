import React, { createContext, useContext, useMemo, useRef, useState } from "react";
import { ArrowDownLeft, ArrowUpRight, Pencil, Pin, Plus, X } from "lucide-react";
import { AnchoredInspection } from "@/components/ui/anchored-inspection";
import { Button } from "@/components/ui/button";
import { CompactSegmentedControl } from "@/components/ui/compact-segmented-control";
import { Input } from "@/components/ui/input";
import { formatDecimal, formatWholeNumber, formatInactiveMinutes } from "@/lib/utils";
import { WAR_TYPE_LABELS, BLITZ_DECLARATION_WAR_TYPE_ORDINALS, labelFromOrdinal } from "./blitzApi";
import { BLITZ_COMPACT_TABLE_UNITS } from "./blitzMilitaryUnits";
import { type DirectedWarFact } from "./blitzLegality";
import { prepareManualDeclarations, type ManualDeclarationContext } from "./blitzManualDeclare";

export type BlitzOpeningEditorModel = {
  validation: ManualDeclarationContext;
  onCommit: (declarerId: number, targetId: number, warTypeOrdinal: number, replacingKey?: string) => string | null;
  onRemove: (declarerId: number, targetId: number) => void;
  onPin: (declarerId: number, targetId: number, warTypeOrdinal: number, pinned: boolean) => void;
};
export const BlitzOpeningEditorContext = createContext<BlitzOpeningEditorModel | null>(null);

type Direction = "outgoing" | "incoming";
const typeLabel = (ordinal: number) => {
  const label = labelFromOrdinal(WAR_TYPE_LABELS, ordinal, "War");
  return label === "Ord" ? "Ordinary" : label === "Att" ? "Attrition" : label;
};

export function BlitzOpeningEditorButton({ nationId, label }: { nationId: number; label: string }) {
  const model = useContext(BlitzOpeningEditorContext);
  if (!model) return null;
  return <AnchoredInspection subjectKey={nationId} label={`Edit openings for ${label}`} className="w-[26rem] p-2"
    trigger={<button type="button" aria-label={`Edit openings for ${label}`} title="Add or change an opening"
      className="inline-flex size-5 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-primary focus-visible:ring-1 focus-visible:ring-ring pointer-coarse:size-7">
      <Plus className="size-3.5"/>
    </button>}>
    <OpeningEditor nationId={nationId} model={model}/>
  </AnchoredInspection>;
}

function OpeningEditor({ nationId, model }: { nationId: number; model: BlitzOpeningEditorModel }) {
  const subject = model.validation.nationRows.find(row => row.nationId === nationId);
  const [direction, setDirection] = useState<Direction>(() => {
    // In a normal attackers-first run, start at the outgoing assignment on the
    // left and at the incoming reinforcement on the right. If that direction
    // currently has no choices, use the converse when it is available.
    const preferred = subject?.sideOrdinal === 1 ? "incoming" : "outgoing";
    const counts = model.validation.legality.countsByNationId.get(nationId);
    const preferredCount = preferred === "outgoing" ? counts?.outgoing : counts?.incoming;
    const otherCount = preferred === "outgoing" ? counts?.incoming : counts?.outgoing;
    return !preferredCount && otherCount
      ? preferred === "outgoing" ? "incoming" : "outgoing" : preferred;
  });
  const [replacingKey, setReplacingKey] = useState<string | undefined>();
  const [warType, setWarType] = useState(1);
  const [search, setSearch] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [showUnavailable, setShowUnavailable] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const rowFacts = useMemo(() => model.validation.warFacts.filter(fact => fact.declarerNationId === nationId || fact.targetNationId === nationId), [model.validation.warFacts, nationId]);
  const replacing = rowFacts.find(fact => fact.key === replacingKey && (fact.source === "assignment" || fact.source === "manual"));
  const current = useMemo(() => prepareManualDeclarations(model.validation), [model.validation]);
  const replacementKey = replacing?.key;
  const prepared = useMemo(() => replacementKey ? prepareManualDeclarations(model.validation, replacementKey) : current, [model.validation, replacementKey, current]);
  const choices = useMemo(() => model.validation.nationRows.filter(row => (row.sideOrdinal === 0 || row.sideOrdinal === 1) && row.sideOrdinal !== subject?.sideOrdinal).map(row => {
    const [declarerId, targetId] = direction === "outgoing" ? [nationId, row.nationId] : [row.nationId, nationId];
    const reasons = prepared.reasons(declarerId, targetId);
    return { row, declarerId, targetId, reasons, free: prepared.slots(row.nationId)[direction === "outgoing" ? "defensive" : "offensive"] };
  }).sort((a, b) => Number(!!a.reasons.length) - Number(!!b.reasons.length) || a.row.nationName.localeCompare(b.row.nationName)), [model.validation.nationRows, subject?.sideOrdinal, direction, nationId, prepared]);
  const eligible = choices.filter(choice => !choice.reasons.length);
  const query = search.trim().toLocaleLowerCase();
  const filtered = (showUnavailable ? choices : eligible).filter(({ row }) =>
    !query || `${row.nationName} ${row.allianceName} ${row.nationId}`.toLocaleLowerCase().includes(query));
  const slots = current.slots(nationId);
  const labelFor = (id: number) => model.validation.lookupByNationId.get(id)?.nationName ?? `Nation ${id}`;
  if (!subject) return null;
  const edit = (fact: DirectedWarFact) => {
    setReplacingKey(fact.key);
    setDirection(fact.declarerNationId === nationId ? "outgoing" : "incoming");
    setWarType(fact.warTypeOrdinal);
    setSearch("");
    setError(null);
  };
  const resetReplacement = () => { setReplacingKey(undefined); setError(null); setSearch(""); };
  const commit = (declarerId: number, targetId: number, keyboard: boolean) => {
    const failure = model.onCommit(declarerId, targetId, warType, replacing?.key);
    setError(failure);
    if (!failure) {
      if (replacing) resetReplacement();
      if (keyboard) searchRef.current?.focus({ preventScroll: true });
    }
  };
  const selectedDirection = direction === "outgoing" ? "offensive" : "defensive";
  return <div className="space-y-2 text-xs">
    <div className="flex items-center justify-between gap-2">
      <span className="truncate text-sm font-semibold">{subject.nationName}</span>
      <span className="flex shrink-0 gap-2 text-muted-foreground tabular-nums"><span title="Free offensive slots">{slots.offensive} off</span><span title="Free defensive slots">{slots.defensive} def</span></span>
    </div>
    {rowFacts.length > 0 && <div className="max-h-32 overflow-y-auto divide-y border-y">
      {rowFacts.map(fact => {
        const outgoing = fact.declarerNationId === nationId;
        const other = outgoing ? fact.targetNationId : fact.declarerNationId;
        const Icon = outgoing ? ArrowUpRight : ArrowDownLeft;
        const planned = fact.source === "assignment" || fact.source === "manual";
        const directionLabel = `${labelFor(fact.declarerNationId)} → ${labelFor(fact.targetNationId)}`;
        return <div key={fact.key} className={`flex items-center gap-1 min-w-0 py-0.5 ${replacing?.key === fact.key ? "bg-primary/10" : ""}`}>
          <Icon className={`size-3.5 shrink-0 ${planned ? "text-sky-500" : "text-muted-foreground"}`} aria-label={outgoing ? "Outgoing" : "Incoming"}/>
          <span className="min-w-0 flex-1 truncate" title={directionLabel}>{labelFor(other)}</span>
          <span className="text-muted-foreground">{typeLabel(fact.warTypeOrdinal)}</span>
          {planned ? <>
            {fact.source === "assignment" ? <Button size="icon" variant="ghost" aria-label={`${fact.manualWarId ? "Unpin" : "Pin"} ${directionLabel}`} aria-pressed={!!fact.manualWarId}
              className="size-6 pointer-coarse:size-8" onClick={() => model.onPin(fact.declarerNationId, fact.targetNationId, fact.warTypeOrdinal, !fact.manualWarId)}><Pin className={`size-3.5 ${fact.manualWarId ? "fill-current text-primary" : "text-muted-foreground"}`}/></Button>
              : <Pin className="size-3.5 mx-1.5 fill-current text-primary" aria-label="Pinned opening"/>}
            <Button size="icon" variant="ghost" aria-label={`Replace ${directionLabel}`} className="size-6 pointer-coarse:size-8" onClick={() => edit(fact)}><Pencil className="size-3.5"/></Button>
            <Button size="icon" variant="ghost" aria-label={`Exclude ${directionLabel}`} className="size-6 pointer-coarse:size-8" onClick={() => { model.onRemove(fact.declarerNationId, fact.targetNationId); if (replacing?.key === fact.key) resetReplacement(); }}><X className="size-3.5"/></Button>
          </> : <span className="text-muted-foreground text-[10px]">Existing</span>}
        </div>;
      })}
    </div>}
    {replacing ? <div className="flex items-center justify-between gap-1 text-primary">
      <span className="truncate">Replace {labelFor(replacing.declarerNationId)} → {labelFor(replacing.targetNationId)}</span>
      <Button size="sm" variant="ghost" onClick={resetReplacement}>Cancel</Button>
    </div> : <CompactSegmentedControl<Direction> ariaLabel="Opening direction" value={direction} onChange={value => {setDirection(value);setError(null);}}
      options={[{ value:"outgoing",label:"Declare on" },{ value:"incoming",label:"Assign attacker" }]}/>}
    <div className="flex gap-1.5">
      <Input ref={searchRef} aria-label="Search opposing nations" placeholder="Nation, alliance or ID" value={search} onChange={e=>setSearch(e.target.value)} className="min-w-0 flex-1 h-7 pointer-coarse:h-9 text-xs"/>
      <select aria-label="Opening war type" value={warType} onChange={e=>setWarType(Number(e.target.value))} className="max-w-[8rem] rounded border border-input bg-background px-1.5 text-xs">
        {BLITZ_DECLARATION_WAR_TYPE_ORDINALS.map(ordinal=><option key={ordinal} value={ordinal}>{typeLabel(ordinal)}</option>)}
      </select>
    </div>
    <div className="flex items-center justify-between gap-2 text-muted-foreground">
      <span>{eligible.length} available{slots[selectedDirection] === 0 && !replacing ? " · No free slot" : ""}</span>
      <label className="flex items-center gap-1"><input type="checkbox" checked={showUnavailable} onChange={e=>setShowUnavailable(e.target.checked)}/> Show unavailable</label>
    </div>
    <div className="max-h-60 min-h-10 overflow-auto rounded border">
      {filtered.length ? filtered.map(({row,declarerId,targetId,reasons,free})=>{
        const effective = model.validation.effectiveNationById.get(row.nationId);
        return <button type="button" key={row.nationId} disabled={!!reasons.length} aria-label={`${replacing ? "Replace with" : "Add"} ${row.nationName}`}
          onClick={event=>commit(declarerId,targetId,event.detail===0)} className="flex w-full flex-col gap-0.5 border-b px-2 py-1 text-left last:border-b-0 enabled:hover:bg-muted enabled:focus-visible:bg-muted disabled:opacity-60 pointer-coarse:py-2">
          <span className="flex w-full min-w-0 items-baseline gap-1.5">
            <span className="min-w-0 flex-1 truncate font-medium" title={row.nationName}>{row.nationName}</span>
            <span className="shrink-0 text-muted-foreground tabular-nums">{row.cities}c · {formatDecimal(effective?.effectiveScore ?? 0)} NS</span>
            <span className="shrink-0 tabular-nums font-medium">{free}{direction==="outgoing"?" def":" off"}</span>
            {!reasons.length && <Plus className="size-3.5 shrink-0 text-primary"/>}
          </span>
          <span className="flex w-full items-center gap-1.5 text-[10px] text-muted-foreground tabular-nums">
            {BLITZ_COMPACT_TABLE_UNITS.map(unit=><span key={unit.ordinal} title={unit.label}>{unit.emoji} {formatWholeNumber(effective?.unitsByMilitaryUnitOrdinal[unit.ordinal] ?? 0)}</span>)}
            <span className="ml-auto truncate" title="Last active">{effective?.activeOrdinal === 1 ? "Inactive" : formatInactiveMinutes(row.inactiveMinutes)}</span>
          </span>
          {reasons.length>0 && <span className="text-[10px] text-muted-foreground" title={reasons.join("; ")}>{reasons[0]}</span>}
        </button>;
      }) : <p className="px-2 py-3 text-muted-foreground">{query ? "No matching nations" : "No available matchup"}</p>}
    </div>
    {error && <div role="alert" className="text-destructive">{error}</div>}
  </div>;
}

