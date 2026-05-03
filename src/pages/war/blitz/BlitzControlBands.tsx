import React, { useCallback, useState } from "react";
import { Copy } from "lucide-react";

import ArgInput from "@/components/cmd/ArgInput";
import { Button } from "@/components/ui/button";
import { CompactSegmentedControl } from "@/components/ui/compact-segmented-control";
import { DropdownActionButton } from "@/components/ui/dropdown-action-button";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CM, getTypeBreakdown } from "@/utils/Command";

import { ATTACK_TYPE_LABELS, BLITZ_OBJECTIVE_LABELS, BLITZ_REBUY_MODE_LABELS, BLITZ_SIDE_MODE_LABELS, WAR_TYPE_LABELS, labelFromOrdinal, SUCCESS_TYPE_LABELS, type BlitzMilitaryRules } from "./blitzApi";
import { BLITZ_EXACT_OVERRIDE_UNITS, BLITZ_DISPLAY_UNITS, type BlitzMilitaryUnitMeta } from "./blitzMilitaryUnits";
import type { BlitzForceActiveValue, BlitzTraceSideSummary, BlitzTraceSummary } from "./blitzState";
import { formatSi } from "@/utils/StringUtil";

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
  allRowsExpanded: boolean;
  rowMatchQuery: string;
  onRowMatchQueryChange: (value: string) => void;
  onSelectVisible: () => void;
  onClearSelected: () => void;
  onSelectMatched: () => void;
  onToggleAllRowsExpanded: () => void;
};

export function BlitzSelectRowsBand(props: BlitzSelectRowsBandProps) {
  const setMatch = useCallback((_key: string, value: string) => props.onRowMatchQueryChange(value), [props]);
  return (
    <div className="border-l-2 border-l-sky-500 bg-muted/10 px-2 py-1.5">
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
        <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-sky-700 dark:text-sky-300">Select rows</div>
        <div className="text-[11px] text-muted-foreground">{props.selectedCount}/{props.visibleCount} selected</div>
      </div>
      <div className="mb-1.5 rounded-sm border border-sky-300/80 bg-sky-50/85 px-2 py-1 text-xs text-sky-900 dark:border-sky-700/70 dark:bg-sky-950/35 dark:text-sky-100">
        Select manually, or enter a selector (including a Google Sheet URL) and click Select matches.
      </div>
      <div className="grid items-end gap-2 lg:grid-cols-[auto_minmax(18rem,1fr)_auto]">
        <div className="flex flex-wrap gap-1.5">
          <div className="inline-flex overflow-hidden rounded-sm border border-border/70">
            <Button size="sm" variant="ghost" className="rounded-none px-2.5" onClick={props.onSelectVisible} disabled={props.visibleCount === 0}>Select visible</Button>
            <Button size="sm" variant="ghost" className="rounded-none border-l border-border/70 px-2.5" onClick={props.onClearSelected} disabled={props.selectedCount === 0}>Clear selected</Button>
          </div>
          <Button size="sm" variant="outline" onClick={props.onToggleAllRowsExpanded} disabled={props.visibleCount === 0}>{props.allRowsExpanded ? "Collapse rows" : "Expand rows"}</Button>
        </div>
        <div className="min-w-0">
          <FieldShell label="Nation / alliance / id">
            <ArgInput argName="match" breakdown={NATION_SET_BREAKDOWN} initialValue={props.rowMatchQuery} setOutputValue={setMatch} displayMode="focus-pane" forceMountAll />
          </FieldShell>
        </div>
        <Button size="sm" variant="outline" onClick={props.onSelectMatched} disabled={props.visibleCount === 0}>Select matches</Button>
      </div>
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
      <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.16em] text-amber-700 dark:text-amber-300">Override selected rows</div>
      <div className="mb-1.5 rounded-sm border border-amber-300/80 bg-amber-50/85 px-2 py-1 text-xs text-amber-900 dark:border-amber-700/70 dark:bg-amber-950/35 dark:text-amber-100">
        Overrides affect selected rows only. Click Apply overrides to commit changes.
      </div>
      <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-4">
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
  return (
    <div className="border-l-2 border-l-violet-500 bg-muted/10 px-2 py-1.5">
      <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.16em] text-violet-700 dark:text-violet-300">Plan run settings</div>
      <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-4">
        <FieldShell label="Side Mode">
          <CompactSegmentedControl ariaLabel="Blitz side mode" value={String(props.sideModeOrdinal)} options={SIDE_MODE_CONTROL_OPTIONS} onChange={props.onSideModeChange} />
        </FieldShell>
        <FieldShell label="Initial Rebuy">
          <CompactSegmentedControl ariaLabel="Initial rebuy" value={String(props.rebuyModeOrdinal)} options={REBUY_MODE_CONTROL_OPTIONS} onChange={props.onRebuyModeChange} />
        </FieldShell>
        {OBJECTIVE_CONTROL_OPTIONS.length > 1 ? (
          <FieldShell label="War Goal">
            <CompactSegmentedControl ariaLabel="War goal" value={String(props.objectiveOrdinal)} options={OBJECTIVE_CONTROL_OPTIONS} onChange={props.onObjectiveChange} />
          </FieldShell>
        ) : null}
        <FieldShell label="Simulate turns">
          <ArgInput argName="turns" breakdown={INTEGER_BREAKDOWN} initialValue={props.horizonTurns} setOutputValue={props.onHorizonTurnsChange} displayMode="focus-pane" />
        </FieldShell>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
        <label className="flex items-center gap-2 rounded-sm border border-border/70 px-2 py-1">
          <Input type="checkbox" checked={props.assume5553Buildings} onChange={props.onAssume5553Change} />
          Assume 5553 buildings
        </label>
        <label className="flex items-center gap-2 rounded-sm border border-border/70 px-2 py-1">
          <Input type="checkbox" checked={props.captureTrace} onChange={props.onCaptureTraceChange} />
          Generate replay
        </label>
        {props.showTurn1CounterToggle ? (
          <label className="flex items-center gap-2 rounded-sm border border-border/70 px-2 py-1">
            <Input type="checkbox" checked={props.turn1CounterEnabled} onChange={props.onTurn1CounterChange} />
            Allow turn 1 counters
          </label>
        ) : null}
      </div>
    </div>
  );
}

export type BlitzExecuteBandProps = {
  editLocked: boolean;
  attackerOutgoingWarCount: number;
  attackerIncomingWarCount: number;
  defenderOutgoingWarCount: number;
  defenderIncomingWarCount: number;
  running: boolean;
  showCopyTsv: boolean;
  onDeclareOffensive: () => void;
  onDeclareDefensive: () => void;
  onClearAttackerOffWars: () => void;
  onClearAttackerDefWars: () => void;
  onClearDefenderOffWars: () => void;
  onClearDefenderDefWars: () => void;
  onRunPlanner: () => void;
  onOpenCopyTsv: () => void;
};

function clearWarButtonLabel(count: number, side: "attacker" | "defender", direction: "off" | "def"): string {
  return `Clear ${count} ${side} ${direction} ${count === 1 ? "war" : "wars"}`;
}

export function BlitzExecuteBand(props: BlitzExecuteBandProps) {
  const handleDeclareMenuClick = useCallback((event: React.MouseEvent<HTMLDivElement>) => {
    if (event.currentTarget.dataset.direction === "defensive") {
      props.onDeclareDefensive();
    } else {
      props.onDeclareOffensive();
    }
  }, [props]);
  return (
    <div className="border-l-2 border-l-emerald-500 bg-muted/10 px-2 py-1.5">
      <div className="mb-1.5">
        <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-emerald-700 dark:text-emerald-300">Add or simulate declarations</div>
        <div className="mt-1 rounded-sm border border-emerald-300/80 bg-emerald-50/85 px-2 py-1 text-xs text-emerald-900 dark:border-emerald-700/70 dark:bg-emerald-950/35 dark:text-emerald-100">
          Check rows on both sides, then Declare for manual pairs or Run planner for auto assignment.
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <DropdownActionButton
          label="Declare"
          dropdownLabel="Declaration actions"
          contentClassName="w-44"
          disabled={props.editLocked}
          onDefaultAction={props.onDeclareOffensive}
        >
            <DropdownMenuItem data-direction="offensive" onClick={handleDeclareMenuClick}>Offensive declarations</DropdownMenuItem>
            <DropdownMenuItem data-direction="defensive" onClick={handleDeclareMenuClick}>Defensive declarations</DropdownMenuItem>
        </DropdownActionButton>
        <Button size="sm" variant="outline" onClick={props.onClearAttackerOffWars} disabled={props.editLocked || props.attackerOutgoingWarCount === 0}>{clearWarButtonLabel(props.attackerOutgoingWarCount, "attacker", "off")}</Button>
        <Button size="sm" variant="outline" onClick={props.onClearAttackerDefWars} disabled={props.editLocked || props.attackerIncomingWarCount === 0}>{clearWarButtonLabel(props.attackerIncomingWarCount, "attacker", "def")}</Button>
        <Button size="sm" variant="outline" onClick={props.onClearDefenderOffWars} disabled={props.editLocked || props.defenderOutgoingWarCount === 0}>{clearWarButtonLabel(props.defenderOutgoingWarCount, "defender", "off")}</Button>
        <Button size="sm" variant="outline" onClick={props.onClearDefenderDefWars} disabled={props.editLocked || props.defenderIncomingWarCount === 0}>{clearWarButtonLabel(props.defenderIncomingWarCount, "defender", "def")}</Button>
        <Button size="sm" onClick={props.onRunPlanner} disabled={props.running}>{props.running ? "Running..." : "Run planner"}</Button>
        {props.showCopyTsv ? (
          <Button size="sm" variant="outline" onClick={props.onOpenCopyTsv}>
            <Copy className="h-3.5 w-3.5 shrink-0" />
            Copy TSV
          </Button>
        ) : null}
      </div>
      <div className="mt-1.5 flex flex-wrap gap-2 text-[11px] text-muted-foreground">
        <span className="border-l-4 border-l-red-500 pl-1">off war</span>
        <span className="border-l-4 border-l-blue-500 pl-1">def war</span>
        <span className="border-l-4 border-l-fuchsia-500 pl-1">both wars</span>
        <span className="border-l-4 border-dashed border-l-amber-400 pl-1">off range</span>
        <span className="border-l-4 border-dashed border-l-sky-400 pl-1">def range</span>
        <span className="border-l-4 border-dashed border-l-violet-400 pl-1">both range</span>
      </div>
    </div>
  );
}

export type BlitzTraceSliderProps = {
  frameCount: number;
  frameIndex: number;
  label: string;
  activeWarCount: number;
  declaredWarCount: number;
  concludedWarCount: number;
  summary?: BlitzTraceSummary;
  rules?: BlitzMilitaryRules | null;
  onChange: (event: React.ChangeEvent<HTMLInputElement>) => void;
};

function topOrdinalCounts(values: readonly number[], labels: readonly string[], fallbackPrefix: string, limit = 3): string {
  const parts = values
    .map((count, ordinal) => ({ count, ordinal }))
    .filter((item) => item.count > 0)
    .sort((left, right) => right.count - left.count || left.ordinal - right.ordinal)
    .slice(0, limit)
    .map((item) => `${labelFromOrdinal(labels, item.ordinal, `${fallbackPrefix} ${item.ordinal}`)} ${item.count}`);
  return parts.length ? parts.join(", ") : "none";
}

function attackBreakdownLine(outcomes: readonly number[]): string {
  const successCount = SUCCESS_TYPE_LABELS.length;
  const attackCount = ATTACK_TYPE_LABELS.length;
  const parts: string[] = [];
  for (let at = 0; at < attackCount; at++) {
    const successes: string[] = [];
    for (let st = 0; st < successCount; st++) {
      const count = outcomes[at * successCount + st] ?? 0;
      if (count > 0) successes.push(`${labelFromOrdinal(SUCCESS_TYPE_LABELS, st, `S${st}`)} ${count}`);
    }
    if (successes.length > 0) {
      parts.push(`${labelFromOrdinal(ATTACK_TYPE_LABELS, at, `A${at}`)}: ${successes.join("/")}`);
    }
  }
  return parts.length ? parts.join(" · ") : "none";
}

function unitLossLine(unitLosses: readonly number[], baseCosts: readonly number[] | undefined): string {
  const parts: string[] = [];
  for (const unit of BLITZ_DISPLAY_UNITS) {
    const count = unitLosses[unit.ordinal] ?? 0;
    if (count <= 0) continue;
    const cost = baseCosts?.[unit.ordinal];
    const value = cost != null ? ` ($${formatSi(count * cost)})` : "";
    parts.push(`${unit.emoji}${formatSi(count)}${value}`);
  }
  return parts.length ? parts.join(" ") : "none";
}

function traceSideLine(label: string, summary: BlitzTraceSideSummary, rules?: BlitzMilitaryRules | null): string {
  const warLine = `wars ${summary.warsDeclared} dec, ${summary.warsWon} won, ${summary.warsLost} lost, ${summary.warsExpired} exp`;
  const typeLine = topOrdinalCounts(summary.warDeclarationsByTypeOrdinal, WAR_TYPE_LABELS, "Type");
  const attackLine = attackBreakdownLine(summary.attackOutcomesByTypeAndSuccess);
  const unitLine = unitLossLine(summary.unitLossesByMilitaryUnitOrdinal, rules?.unitBaseCostByOrdinal);
  const infraLine = `$${formatSi(summary.infraLost)} infra`;
  return `${label}: ${warLine} · types ${typeLine} · attacks ${attackLine} · losses ${unitLine}, ${infraLine}`;
}

export function BlitzTraceSlider(props: BlitzTraceSliderProps) {
  if (props.frameCount === 0) return null;
  return (
    <div className="border-t border-border/60 pt-3 text-sm">
      <div className="flex flex-wrap items-center gap-3">
        <Label htmlFor="blitz-trace-turn">Trace</Label>
        <Input
          id="blitz-trace-turn"
          className="h-8 w-64"
          type="range"
          min={0}
          max={Math.max(0, props.frameCount - 1)}
          value={Math.min(props.frameIndex, Math.max(0, props.frameCount - 1))}
          onChange={props.onChange}
        />
        <span className="text-muted-foreground">
          {props.label} · active {props.activeWarCount} · declared {props.declaredWarCount} · concluded {props.concludedWarCount}
        </span>
      </div>
      {props.summary ? (
        <div className="mt-2 grid gap-1 text-xs text-muted-foreground lg:grid-cols-2">
          <div className="min-w-0 rounded-sm border border-border/70 px-2 py-1">{traceSideLine("Attackers", props.summary.attackers, props.rules)}</div>
          <div className="min-w-0 rounded-sm border border-border/70 px-2 py-1">{traceSideLine("Defenders", props.summary.defenders, props.rules)}</div>
        </div>
      ) : null}
    </div>
  );
}
