import React, { useCallback, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, Copy, Pin, FilterX, Play, Pause, CircleHelp, Settings2 } from "lucide-react";

import { AnchoredInspection, AnchoredInspectionClose } from "@/components/ui/anchored-inspection";
import ArgInput from "@/components/cmd/ArgInput";
import { Button } from "@/components/ui/button";
import { CompactSegmentedControl } from "@/components/ui/compact-segmented-control";
import { DropdownActionButton } from "@/components/ui/dropdown-action-button";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CM, getTypeBreakdown } from "@/utils/Command";

import { BLITZ_OBJECTIVE_LABELS, BLITZ_REBUY_MODE_LABELS, BLITZ_SIDE_MODE_LABELS, labelFromOrdinal, type BlitzMilitaryRules } from "./blitzApi";
import { BLITZ_EXACT_OVERRIDE_UNITS, BLITZ_DISPLAY_UNITS, type BlitzMilitaryUnitMeta } from "./blitzMilitaryUnits";
import type { BlitzForceActiveValue } from "./blitzState";

const NATION_SET_BREAKDOWN = getTypeBreakdown(CM, "Set<DBNation>");
const PROJECT_SET_BREAKDOWN = getTypeBreakdown(CM, "Set<Project>");
const RESEARCH_MAP_BREAKDOWN = getTypeBreakdown(CM, "Map<Research,Integer>");
const DOUBLE_BREAKDOWN = getTypeBreakdown(CM, "double");
const INTEGER_BREAKDOWN = getTypeBreakdown(CM, "Integer");
const MMR_DOUBLE_BREAKDOWN = getTypeBreakdown(CM, "MMRDouble");
const WAR_POLICY_BREAKDOWN = getTypeBreakdown(CM, "WarPolicy");

export type BulkOverrideValues = {
  warPolicy: string;
  avgInfra: string;
  resetHour: string;
  projects: string;
  research: string;
  unitMmr: string;
  buyMmr: string;
  unitCounts: Partial<Record<number, string>>;
  unitsBoughtToday: Partial<Record<number, string>>;
  clearBeige: boolean;
  clearVacationMode: boolean;
};

function FieldShell({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">{label}</Label>
      {children}
    </div>
  );
}

function ExactUnitOverrideField({
  unit,
  unitValue,
  buyValue,
  onUnitChange,
  onBuyChange,
}: {
  unit: BlitzMilitaryUnitMeta;
  unitValue: string;
  buyValue: string;
  onUnitChange: (ordinal: number, value: string) => void;
  onBuyChange: (ordinal: number, value: string) => void;
}) {
  const setUnitValue = useCallback((_key: string, value: string) => onUnitChange(unit.ordinal, value), [onUnitChange, unit.ordinal]);
  const setBuyValue = useCallback((_key: string, value: string) => onBuyChange(unit.ordinal, value), [onBuyChange, unit.ordinal]);

  return (
    <div className="grid gap-1">
      <div className="flex items-center gap-1.5 font-medium" title={unit.label}>
        <span aria-hidden="true">{unit.emoji}</span>
        <span>{unit.label}</span>
      </div>
      <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">Units</span>
      <ArgInput
        argName={`unit-count-${unit.ordinal}`}
        breakdown={INTEGER_BREAKDOWN}
        initialValue={unitValue}
        setOutputValue={setUnitValue}
        displayMode="focus-pane"
      />
      <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">Buys used</span>
      <ArgInput
        argName={`unit-buy-${unit.ordinal}`}
        breakdown={INTEGER_BREAKDOWN}
        initialValue={buyValue}
        setOutputValue={setBuyValue}
        displayMode="focus-pane"
      />
    </div>
  );
}

export type BlitzSelectRowsBandProps = {
  visibleCount: number;
  selectedCount: number;
  selectedAttackerCount: number;
  selectedDefenderCount: number;
  onDeclareOffensive: () => void;
  onDeclareDefensive: () => void;
  allRowsExpanded: boolean;
  rowMatchQuery: string;
  onRowMatchQueryChange: (value: string) => void;
  onSelectVisible: () => void;
  onClearSelected: () => void;
  onSelectMatched: () => void;
  onToggleAllRowsExpanded: () => void;
  overridesOpen: boolean;
  onToggleOverrides: () => void;
};

export function BlitzSelectRowsBand(props: BlitzSelectRowsBandProps) {
  const [matchOpen, setMatchOpen] = useState(false);
  const setMatch = useCallback((_key: string, value: string) => props.onRowMatchQueryChange(value), [props.onRowMatchQueryChange]);
  const pairCount = props.selectedAttackerCount * props.selectedDefenderCount;
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
        {props.selectedCount > 0 && <span className="text-xs font-medium tabular-nums">
          {props.selectedAttackerCount} {props.selectedAttackerCount === 1 ? "attacker" : "attackers"} · {props.selectedDefenderCount} {props.selectedDefenderCount === 1 ? "defender" : "defenders"} selected
        </span>}
        {props.selectedCount > 0 && <DropdownActionButton
          label={pairCount ? `Add ${pairCount} ${pairCount === 1 ? "opening" : "openings"}` : "Add openings"}
          dropdownLabel="Opening direction"
          contentClassName="w-52"
          disabled={!pairCount}
          onDefaultAction={props.onDeclareOffensive}
        >
          <DropdownMenuItem onClick={props.onDeclareOffensive}>Attackers → Defenders</DropdownMenuItem>
          <DropdownMenuItem onClick={props.onDeclareDefensive}>Defenders → Attackers</DropdownMenuItem>
        </DropdownActionButton>}
        {props.selectedCount > 0 && <Button size="sm" variant={props.overridesOpen ? "secondary" : "outline"} className="h-7 px-2" aria-expanded={props.overridesOpen} onClick={props.onToggleOverrides}>Edit selected</Button>}
        <Button size="sm" variant="ghost" className="h-7 px-2" onClick={props.onSelectVisible} disabled={!props.visibleCount || props.selectedCount === props.visibleCount}>Select all</Button>
        {props.selectedCount > 0 && <Button size="sm" variant="ghost" className="h-7 px-2" onClick={props.onClearSelected}>Clear</Button>}
        <Button size="sm" variant={matchOpen ? "secondary" : "ghost"} className="h-7 px-2" aria-expanded={matchOpen} onClick={() => setMatchOpen(open => !open)}>Select by filter<ChevronDown className={matchOpen ? "size-3 rotate-180" : "size-3"}/></Button>
        <Button size="sm" variant="ghost" className="h-7 px-2 ml-auto" onClick={props.onToggleAllRowsExpanded} disabled={!props.visibleCount}>{props.allRowsExpanded ? "Collapse rows" : "Expand rows"}</Button>
      </div>
      {matchOpen && <div className="flex flex-wrap items-center gap-1.5">
        <div className="min-w-40 flex-1">
          <ArgInput argName="match" breakdown={NATION_SET_BREAKDOWN} initialValue={props.rowMatchQuery} setOutputValue={setMatch} displayMode="focus-pane" forceMountAll/>
        </div>
        <Button size="sm" variant="outline" className="h-7 px-2" onClick={props.onSelectMatched} disabled={!props.visibleCount}>Select matches</Button>
      </div>}
    </div>
  );
}

export type BlitzBulkOverrideBandProps = {
  selectedCount: number;
  editLocked: boolean;
  onApply: (values: BulkOverrideValues) => void;
  onForceActive: (value: BlitzForceActiveValue) => void;
  onMaxUnits: () => void;
  onResetSelectedOverrides: () => void;
};

export function BlitzBulkOverrideBand(props: BlitzBulkOverrideBandProps) {
  const [warPolicy, setWarPolicy] = useState("");
  const [avgInfra, setAvgInfra] = useState("");
  const [resetHour, setResetHour] = useState("");
  const [projects, setProjects] = useState("");
  const [research, setResearch] = useState("");
  const [unitMmr, setUnitMmr] = useState("");
  const [buyMmr, setBuyMmr] = useState("");
  const [unitCounts, setUnitCounts] = useState<Partial<Record<number, string>>>({});
  const [unitsBoughtToday, setUnitsBoughtToday] = useState<Partial<Record<number, string>>>({});
  const [clearBeige, setClearBeige] = useState(false);
  const [clearVacationMode, setClearVacationMode] = useState(false);

  const setWarPolicyValue = useCallback((_k: string, v: string) => setWarPolicy(v), []);
  const setAvgInfraValue = useCallback((_k: string, v: string) => setAvgInfra(v), []);
  const setResetHourValue = useCallback((_k: string, v: string) => setResetHour(v), []);
  const setProjectsValue = useCallback((_k: string, v: string) => setProjects(v), []);
  const setResearchValue = useCallback((_k: string, v: string) => setResearch(v), []);
  const setUnitMmrValue = useCallback((_k: string, v: string) => setUnitMmr(v), []);
  const setBuyMmrValue = useCallback((_k: string, v: string) => setBuyMmr(v), []);
  const handleClearBeigeChange = useCallback((event: React.ChangeEvent<HTMLInputElement>) => setClearBeige(event.target.checked), []);
  const handleClearVacationModeChange = useCallback((event: React.ChangeEvent<HTMLInputElement>) => setClearVacationMode(event.target.checked), []);

  const handleActivityMenuClick = useCallback((event: React.MouseEvent<HTMLDivElement>) => {
    const next = event.currentTarget.dataset.forceActive as BlitzForceActiveValue | undefined;
    if (next) props.onForceActive(next);
  }, [props]);
  const handleForceActiveDefault = useCallback(() => props.onForceActive("TRUE"), [props]);

  const handleApply = useCallback(() => {
    props.onApply({ warPolicy, avgInfra, resetHour, projects, research, unitMmr, buyMmr, unitCounts, unitsBoughtToday, clearBeige, clearVacationMode });
  }, [props, warPolicy, avgInfra, resetHour, projects, research, unitMmr, buyMmr, unitCounts, unitsBoughtToday, clearBeige, clearVacationMode]);

  const handleExactUnitChange = useCallback((ordinal: number, value: string) => {
    setUnitCounts((current) => ({ ...current, [ordinal]: value }));
  }, []);
  const handleExactBuyChange = useCallback((ordinal: number, value: string) => {
    setUnitsBoughtToday((current) => ({ ...current, [ordinal]: value }));
  }, []);

  const noSelection = props.selectedCount === 0;
  const activityDisabled = noSelection || props.editLocked;
  return (
    <div className="border-l-2 border-l-amber-500 bg-muted/10 px-2 py-1.5">
      <div className="mb-1.5 text-xs font-medium">Edit {props.selectedCount} selected nations</div>
      <div className="grid gap-x-3 gap-y-1.5 md:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_8rem]">
        <FieldShell label="Activity">
          <DropdownActionButton
            label="Force active"
            dropdownLabel="Activity actions"
            variant="outline"
            className="w-full"
            contentClassName="w-44"
            disabled={activityDisabled}
            onDefaultAction={handleForceActiveDefault}
          >
            <DropdownMenuItem data-force-active="TRUE" onClick={handleActivityMenuClick} disabled={activityDisabled}>Force active</DropdownMenuItem>
            <DropdownMenuItem data-force-active="FALSE" onClick={handleActivityMenuClick} disabled={activityDisabled}>Force inactive</DropdownMenuItem>
            <DropdownMenuItem data-force-active="AUTO" onClick={handleActivityMenuClick} disabled={activityDisabled}>Unset override</DropdownMenuItem>
          </DropdownActionButton>
        </FieldShell>

        <FieldShell label="War Policy">
          <ArgInput argName="policy" breakdown={WAR_POLICY_BREAKDOWN} initialValue={warPolicy} setOutputValue={setWarPolicyValue} displayMode="focus-pane" />
        </FieldShell>

        <FieldShell label="Avg Infra">
          <ArgInput argName="infra" breakdown={DOUBLE_BREAKDOWN} initialValue={avgInfra} setOutputValue={setAvgInfraValue} displayMode="focus-pane" />
        </FieldShell>

        <FieldShell label="Reset Hour (UTC)">
          <ArgInput argName="reset-hour" breakdown={INTEGER_BREAKDOWN} initialValue={resetHour} setOutputValue={setResetHourValue} displayMode="focus-pane" />
        </FieldShell>

        <FieldShell label="Projects">
          <ArgInput argName="projects" breakdown={PROJECT_SET_BREAKDOWN} initialValue={projects} setOutputValue={setProjectsValue} displayMode="focus-pane" />
        </FieldShell>

        <FieldShell label="Research">
          <ArgInput argName="research" breakdown={RESEARCH_MAP_BREAKDOWN} initialValue={research} setOutputValue={setResearchValue} displayMode="focus-pane" />
        </FieldShell>

        <FieldShell label="Set Unit MMR">
          <ArgInput argName="unit-mmr" breakdown={MMR_DOUBLE_BREAKDOWN} initialValue={unitMmr} setOutputValue={setUnitMmrValue} displayMode="focus-pane" />
        </FieldShell>

        <FieldShell label="Set Buys Used MMR">
          <ArgInput argName="buy-mmr" breakdown={MMR_DOUBLE_BREAKDOWN} initialValue={buyMmr} setOutputValue={setBuyMmrValue} displayMode="focus-pane" />
        </FieldShell>

        <div className="md:col-span-2 xl:col-span-4">
          <FieldShell label="Missile / nuke overrides">
            <div className="grid gap-1.5 rounded-sm border border-border/70 bg-background/60 p-2 text-xs sm:grid-cols-2 xl:grid-cols-4">
              {BLITZ_EXACT_OVERRIDE_UNITS.map((unit) => (
                <ExactUnitOverrideField
                  key={unit.ordinal}
                  unit={unit}
                  unitValue={unitCounts[unit.ordinal] ?? ""}
                  buyValue={unitsBoughtToday[unit.ordinal] ?? ""}
                  onUnitChange={handleExactUnitChange}
                  onBuyChange={handleExactBuyChange}
                />
              ))}
            </div>
          </FieldShell>
        </div>

        <FieldShell label="State">
          <div className="flex flex-wrap gap-2">
            <label className="flex items-center gap-2 rounded-sm border border-border/70 px-2 py-1 text-sm">
              <Input type="checkbox" checked={clearBeige} onChange={handleClearBeigeChange} />
              Clear beige
            </label>
            <label className="flex items-center gap-2 rounded-sm border border-border/70 px-2 py-1 text-sm">
              <Input type="checkbox" checked={clearVacationMode} onChange={handleClearVacationModeChange} />
              Clear VM
            </label>
          </div>
        </FieldShell>
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <Button size="sm" variant="outline" onClick={props.onMaxUnits} disabled={noSelection || props.editLocked}>Max units</Button>
          <Button size="sm" variant="outline" onClick={props.onResetSelectedOverrides} disabled={noSelection || props.editLocked}>Reset selected overrides</Button>
        </div>
        <Button size="sm" onClick={handleApply} disabled={noSelection || props.editLocked}>Apply overrides</Button>
      </div>
    </div>
  );
}

const SIDE_MODE_CONTROL_OPTIONS = BLITZ_SIDE_MODE_LABELS.map((label, index) => ({ value: String(index), label }));
const REBUY_MODE_CONTROL_OPTIONS = BLITZ_REBUY_MODE_LABELS.map((label, index) => ({ value: String(index), label }));
const OBJECTIVE_CONTROL_OPTIONS = BLITZ_OBJECTIVE_LABELS.map((label, index) => ({ value: String(index), label }));

export type BlitzPlanRunSettingsBandProps = {
  children?: React.ReactNode;
  sideModeOrdinal: number;
  rebuyModeOrdinal: number;
  objectiveOrdinal: number;
  horizonTurns: string;
  assume5553Buildings: boolean;
  captureTrace: boolean;
  turn1CounterEnabled: boolean;
  showTurn1CounterToggle: boolean;
  onSideModeChange: (value: string) => void;
  onRebuyModeChange: (value: string) => void;
  onObjectiveChange: (value: string) => void;
  onHorizonTurnsChange: (key: string, value: string) => void;
  onAssume5553Change: (event: React.ChangeEvent<HTMLInputElement>) => void;
  onCaptureTraceChange: (event: React.ChangeEvent<HTMLInputElement>) => void;
  onTurn1CounterChange: (event: React.ChangeEvent<HTMLInputElement>) => void;
};

export function BlitzPlanRunSettingsBand(props: BlitzPlanRunSettingsBandProps) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const sideLabel = SIDE_MODE_CONTROL_OPTIONS.find(option => option.value === String(props.sideModeOrdinal))?.label;
  const goalLabel = OBJECTIVE_CONTROL_OPTIONS.find(option => option.value === String(props.objectiveOrdinal))?.label;
  const rebuyLabel = REBUY_MODE_CONTROL_OPTIONS.find(option => option.value === String(props.rebuyModeOrdinal))?.label;
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        {props.children}
        <Button variant={settingsOpen ? "secondary" : "ghost"} size="sm" className="h-auto min-h-7 min-w-0 max-w-full justify-start gap-1 px-1.5 text-left whitespace-normal" aria-expanded={settingsOpen} aria-label="Run settings" onClick={() => setSettingsOpen(open => !open)}>
          <Settings2 className="size-3.5 shrink-0"/>
          <span className="min-w-0 flex flex-wrap gap-x-1 text-xs font-normal text-muted-foreground">
            <span>{sideLabel} · {goalLabel} · {props.horizonTurns}t</span><span className="hidden sm:inline">·</span>
            <span>{rebuyLabel}{props.assume5553Buildings ? " · 5553" : ""}{props.turn1CounterEnabled && props.showTurn1CounterToggle ? " · counters" : ""}{props.captureTrace ? " · replay" : ""}</span>
          </span>
          <ChevronDown className={settingsOpen ? "size-3.5 rotate-180" : "size-3.5"} />
        </Button>
      </div>
      {settingsOpen && <div className="space-y-1 border-l border-border pl-2">
      <div className="grid gap-x-2 gap-y-1.5 md:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_8rem]">
        <FieldShell label="Side Mode">
          <CompactSegmentedControl ariaLabel="Blitz side mode" value={String(props.sideModeOrdinal)} options={SIDE_MODE_CONTROL_OPTIONS} onChange={props.onSideModeChange} />
        </FieldShell>
        <FieldShell label="Initial Rebuy">
          <CompactSegmentedControl ariaLabel="Initial rebuy" value={String(props.rebuyModeOrdinal)} options={REBUY_MODE_CONTROL_OPTIONS} onChange={props.onRebuyModeChange} />
        </FieldShell>
        {OBJECTIVE_CONTROL_OPTIONS.length > 1 ? (
          <FieldShell label="War Goal">
            <select aria-label="War goal" value={String(props.objectiveOrdinal)} onChange={event => props.onObjectiveChange(event.target.value)} className="h-8 w-full rounded-md border border-input bg-background px-2 text-sm">{OBJECTIVE_CONTROL_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select>
          </FieldShell>
        ) : null}
        <FieldShell label="Simulate turns">
          <ArgInput argName="turns" breakdown={INTEGER_BREAKDOWN} initialValue={props.horizonTurns} setOutputValue={props.onHorizonTurnsChange} displayMode="focus-pane" />
        </FieldShell>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
        <label className="flex items-center gap-1.5">
          <Input type="checkbox" checked={props.assume5553Buildings} onChange={props.onAssume5553Change} />
          Assume 5553 buildings
        </label>
        <label className="flex items-center gap-1.5">
          <Input type="checkbox" checked={props.captureTrace} onChange={props.onCaptureTraceChange} />
          Include replay when optimizing
        </label>
        {props.showTurn1CounterToggle ? (
          <label className="flex items-center gap-1.5">
            <Input type="checkbox" checked={props.turn1CounterEnabled} onChange={props.onTurn1CounterChange} />
            Allow turn 1 counters
          </label>
        ) : null}
      </div>
      </div>}
    </div>
  );
}

export type BlitzExecuteBandProps = {
  editLocked: boolean;
  attackerDeclaredWarCount: number;
  defenderDeclaredWarCount: number;
  running: boolean;
  runMode: "optimizing" | "simulating" | null;
  showCopyTsv: boolean;
  historyControl?: React.ReactNode;
  onDiscardRun?: () => void;
  discardedRun?: boolean;
  pinnedCount?: number;
  excludedOpeningPairs?: ReadonlyArray<{ key: string; declarer: string; target: string }>;
  onAllowOpening?: (key: string) => void;
  onClearOpeningExclusions?: () => void;
  onClearAttackerDeclaredWars: () => void;
  onClearDefenderDeclaredWars: () => void;
  onRunPlanner: () => void;
  onSimulatePlan: () => void;
  onOpenCopyTsv: () => void;
};

function clearWarButtonLabel(count: number, side: "attacker" | "defender"): string {
  return `Remove ${count} ${side} ${count === 1 ? "opening" : "openings"}`;
}

export function BlitzExecuteBand(props: BlitzExecuteBandProps) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
        <Button size="sm" variant={props.showCopyTsv ? "outline" : "default"} onClick={props.onRunPlanner} disabled={props.running || props.editLocked}>
          {props.runMode === "optimizing" && !props.discardedRun ? "Optimizing…" : "Optimize"}
        </Button>
        <Button size="sm" variant={props.showCopyTsv ? "default" : "outline"} onClick={props.onSimulatePlan} disabled={props.running || props.editLocked}>
          {props.runMode === "simulating" && !props.discardedRun ? "Simulating…" : "Simulate plan"}
        </Button>
        {props.showCopyTsv ? (
          <Button size="sm" variant="outline" onClick={props.onOpenCopyTsv}>
            <Copy className="h-3.5 w-3.5 shrink-0" />
            Copy TSV
          </Button>
        ) : null}
        {props.historyControl}
        {props.attackerDeclaredWarCount + props.defenderDeclaredWarCount > 0 && <AnchoredInspection
          subjectKey="draft-openings" label="Remove openings" className="w-52"
          trigger={<Button size="sm" variant="ghost" className="tabular-nums h-7 px-1.5">{props.attackerDeclaredWarCount + props.defenderDeclaredWarCount} openings<ChevronDown className="size-3"/></Button>}
        >
          <div className="grid gap-1">
            {props.attackerDeclaredWarCount > 0 && <AnchoredInspectionClose asChild><Button size="sm" variant="ghost" className="justify-start" onClick={props.onClearAttackerDeclaredWars} disabled={props.editLocked || props.running}>{clearWarButtonLabel(props.attackerDeclaredWarCount,"attacker")}</Button></AnchoredInspectionClose>}
            {props.defenderDeclaredWarCount > 0 && <AnchoredInspectionClose asChild><Button size="sm" variant="ghost" className="justify-start" onClick={props.onClearDefenderDeclaredWars} disabled={props.editLocked || props.running}>{clearWarButtonLabel(props.defenderDeclaredWarCount,"defender")}</Button></AnchoredInspectionClose>}
          </div>
        </AnchoredInspection>}
        {props.runMode && (props.discardedRun ? <span role="status" className="text-xs text-muted-foreground">Discarded · waiting for server</span> : <Button size="sm" variant="ghost" onClick={props.onDiscardRun}>Discard result</Button>)}
        {!!props.pinnedCount && <span className="inline-flex items-center gap-1 px-1 text-xs text-muted-foreground" title="Fixed declarations preserved when optimizing"><Pin className="size-3.5" />{props.pinnedCount} pinned</span>}
        {!!props.excludedOpeningPairs?.length && <OpeningExclusions pairs={props.excludedOpeningPairs} disabled={props.running || props.editLocked} onAllow={props.onAllowOpening} onAllowAll={props.onClearOpeningExclusions} />}
      <AnchoredInspection subjectKey="blitz-relationship-key" label="Relationship key" trigger={<Button variant="ghost" size="icon" className="size-7 text-muted-foreground" title="Relationship key" aria-label="Relationship key"><CircleHelp className="size-4"/></Button>} className="w-48 p-2">
        <div className="grid gap-1.5 text-xs">
          <span className="border-l-4 border-l-red-500 pl-1">Outgoing war</span>
          <span className="border-l-4 border-l-blue-500 pl-1">Incoming war</span>
          <span className="border-l-4 border-l-fuchsia-500 pl-1">Both wars</span>
          <span className="border-l-4 border-dashed border-l-amber-400 pl-1">Can declare</span>
          <span className="border-l-4 border-dashed border-l-sky-400 pl-1">Can receive declaration</span>
          <span className="border-l-4 border-dashed border-l-violet-400 pl-1">Both ranges</span>
          <span className="flex flex-wrap items-center gap-1 border-t pt-1"><span className="h-1 w-3 rounded bg-muted-foreground/70"/> Existing <span className="h-1 w-3 rounded bg-sky-500"/> Opening</span>
        </div>
      </AnchoredInspection>
    </div>
  );
}

function OpeningExclusions({ pairs, disabled, onAllow, onAllowAll }: {
  pairs: NonNullable<BlitzExecuteBandProps["excludedOpeningPairs"]>;
  disabled: boolean;
  onAllow?: (key: string) => void;
  onAllowAll?: () => void;
}) {
  const [query, setQuery] = useState("");
  const filtered = pairs.filter(({ key, declarer, target }) => `${declarer} ${target} ${key}`.toLowerCase().includes(query.toLowerCase().trim()));
  return <AnchoredInspection subjectKey="blitz-exclusions" label="Excluded openings" className="w-[23rem]" trigger={
    <Button size="sm" variant="outline" disabled={disabled}><FilterX className="size-3.5" />{pairs.length} excluded</Button>
  }>
    <div className="flex items-center justify-between gap-2">
      <span className="font-medium">Excluded openings</span>
      <Button variant="ghost" size="sm" className="h-7" disabled={disabled} onClick={onAllowAll}>Allow all</Button>
    </div>
    <p className="mb-2 text-xs text-muted-foreground">Allow a pair in the next optimization. This does not add a declaration to the current draft.</p>
    <Input aria-label="Find excluded opening" placeholder="Find nation or ID" value={query} onChange={e => setQuery(e.target.value)} className="h-8" />
    <div className="mt-1 max-h-56 overflow-y-auto divide-y divide-border">
      {filtered.slice(0, 50).map(pair => <div key={pair.key} className="flex items-center justify-between gap-2 py-1">
        <span className="min-w-0 break-words text-xs">{pair.declarer} <span className="text-muted-foreground">→</span> {pair.target}</span>
        <Button variant="ghost" size="sm" className="h-7 shrink-0 px-2" aria-label={`Allow ${pair.declarer} → ${pair.target}`} disabled={disabled} onClick={() => onAllow?.(pair.key)}>Allow</Button>
      </div>)}
      {!filtered.length && <p className="p-2 text-xs text-muted-foreground">No matching exclusions.</p>}
      {filtered.length > 50 && <p className="p-1 text-xs text-muted-foreground">Showing 50 of {filtered.length}; narrow your search.</p>}
    </div>
  </AnchoredInspection>;
}

export type BlitzTraceSliderProps = {
  frameCount: number;
  frameIndex: number;
  label: string;
  activeWarCount: number;
  declaredWarCount: number;
  concludedWarCount: number;
  playing: boolean;
  canStepBack: boolean;
  canStepForward: boolean;
  stepMode: "turn" | "action";
  canSkipActions: boolean;
  focusedActions: boolean;
  onStepModeChange: (mode: "turn" | "action") => void;
  onPlayToggle: () => void;
  onChange: (event: React.ChangeEvent<HTMLInputElement>) => void;
  onStep: (direction: -1 | 1) => void;
  onSeek: (frame: number) => void;
  onReturnToPlan: () => void;
};

export function BlitzTraceSlider(props: BlitzTraceSliderProps) {
  const last = Math.max(0, props.frameCount - 1);
  const canPlay = props.playing && props.canStepForward;
  if (props.frameCount === 0) return null;
  return (
    <section aria-label="Replay navigation" className="border-t border-border/60 pt-2 text-xs">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <Label htmlFor="blitz-trace-turn" className="font-semibold">Replay</Label>
        <Button type="button" size="sm" variant="ghost" aria-label={canPlay ? "Pause replay" : "Play replay"} title={canPlay ? "Pause replay" : "Play replay"} disabled={!props.canStepForward} onClick={props.onPlayToggle} className="h-7 w-7 px-0">
          {canPlay ? <Pause className="size-4"/> : <Play className="size-4"/>}
        </Button>
        <Button type="button" size="sm" variant="ghost" aria-label={props.stepMode === "action" ? "Previous action turn" : "Previous replay turn"} disabled={!props.canStepBack} onClick={() => props.onStep(-1)} className="h-7 w-7 px-0"><ChevronLeft className="size-4" /></Button>
        <Input id="blitz-trace-turn" className="h-7 min-w-16 flex-1 max-w-72 cursor-pointer" type="range" min={0} max={last}
          value={Math.min(props.frameIndex, last)} aria-valuetext={props.frameIndex === 0 ? "Plan" : props.label}
          onChange={props.onChange} />
        <Button type="button" size="sm" variant="ghost" aria-label={props.stepMode === "action" ? "Next action turn" : "Next replay turn"} disabled={!props.canStepForward} onClick={() => props.onStep(1)} className="h-7 w-7 px-0"><ChevronRight className="size-4" /></Button>
        <span className="font-medium tabular-nums min-w-12">{props.frameIndex === 0 ? "Plan" : props.label}</span>
        {props.canSkipActions && <select aria-label="Replay step mode" value={props.stepMode} onChange={event => props.onStepModeChange(event.target.value === "action" ? "action" : "turn")}
          className="h-7 max-w-full rounded border border-input bg-background px-1.5 text-xs">
          <option value="turn">Every turn</option>
          <option value="action">{props.focusedActions ? "Focused actions" : "Action turns"}</option>
        </select>}
        <Button type="button" size="sm" variant="ghost" onClick={() => props.onSeek(1)} disabled={last < 1 || props.frameIndex === 1}>Opening</Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => props.onSeek(last)} disabled={last < 1 || props.frameIndex === last}>End</Button>
        {props.frameIndex > 0 && <Button type="button" size="sm" variant="outline" onClick={props.onReturnToPlan}>Return to plan</Button>}
        {props.frameIndex > 0 && <span className="ml-auto text-muted-foreground tabular-nums">
          {props.activeWarCount} active · {props.declaredWarCount} declared · {props.concludedWarCount} concluded
        </span>}
      </div>
    </section>
  );
}
