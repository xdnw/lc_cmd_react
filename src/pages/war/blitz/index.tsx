import React, { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";

import { ApiFormInputs } from "@/components/api/apiform";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { CompactSegmentedControl } from "@/components/ui/compact-segmented-control";
import CopyToClipboard, { CopyToClipboardTextArea } from "@/components/ui/copytoclipboard";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import Badge from "@/components/ui/badge";
import { TABLE } from "@/lib/endpoints";
import type { JSONValue } from "@/lib/internaltypes";
import { bulkQueryOptions } from "@/lib/queries";
import { cn } from "@/lib/utils";
import {
  DataTable,
  type ConfigColumns,
  type DataTableHandle,
  type OrderIdx,
  type TableRowSelection,
} from "@/pages/custom_table/DataTable";
import { createInMemoryDataTableModel } from "@/pages/custom_table/inMemoryTableModel";

import {
  ACTIVE_OVERRIDE_OPTION_LABELS,
  BLITZPLAN,
  BLITZ_ASSIGNED_SOURCE_LABELS,
  BLITZ_REBUY_MODE_LABELS,
  BLITZ_SIDE_MODE_LABELS,
  EDITABLE_MILITARY_UNIT_ORDINALS,
  MILITARY_UNIT_LABELS,
  WAR_POLICY_LABELS,
  WAR_STATUS_LABELS,
  WAR_TYPE_LABELS,
  createBlitzNationLookupArgs,
  labelFromOrdinal,
  parseBlitzNationLookupTable,
  type BlitzNationLookupRow,
  type BlitzNationRow,
  type BlitzPlanResponse,
  type BlitzWarning,
  type PlannerDiagnostic,
} from "./blitzApi";
import {
  blitzPlannerReducer,
  buildBlitzPlanRequest,
  buildBlitzSheetTsv,
  buildReplayFrameViews,
  createInitialBlitzPlannerState,
  getActiveBlitzResponse,
  getMatchingBlitzNationIds,
  getLegalManualWarDeclarerIds,
  getLegalManualWarTargetIds,
  type BlitzManualWarDraft,
  type BlitzPlannerState,
  type BlitzReplayFrameView,
} from "./blitzState";

const EMPTY_SEARCH_SET = new Set<number>();
const EMPTY_NATION_ROWS: BlitzNationRow[] = [];
const CONTROL_INPUT_CLASS = "border-white/15 bg-white/5 text-sm text-white placeholder:text-stone-400";
const LIGHT_INPUT_CLASS = "border-border/70 bg-background text-sm";

function hasNationEdit(state: BlitzPlannerState, nationId: number): boolean {
  const edit = state.nationEditsById[nationId];
  if (!edit) {
    return false;
  }

  return edit.forceActive !== "AUTO"
    || edit.policyOrdinal.trim() !== ""
    || edit.avgInfraCents.trim() !== ""
    || edit.resetHour.trim() !== ""
    || Object.values(edit.unitCounts).some((value) => value?.trim())
    || Object.values(edit.unitsBoughtToday).some((value) => value?.trim());
}

function formatDecimal(value: number): string {
  return Number.isFinite(value) ? value.toFixed(2).replace(/\.00$/, "") : "";
}

function formatActivityBp(value: number): string {
  return Number.isFinite(value) ? formatDecimal(value / 100) : "";
}

function formatInactiveMinutes(value: number): string {
  if (!Number.isFinite(value) || value <= 0) {
    return "0m";
  }

  if (value >= 1440 && value % 1440 === 0) {
    return `${Math.trunc(value / 1440)}d`;
  }

  if (value >= 60 && value % 60 === 0) {
    return `${Math.trunc(value / 60)}h`;
  }

  return `${Math.trunc(value)}m`;
}

function formatNationLabel(nationId: number, lookupByNationId: Map<number, BlitzNationLookupRow>): string {
  return lookupByNationId.get(nationId)?.nationName ?? `Nation ${nationId}`;
}

function formatAllianceLabel(allianceId: number, lookupByNationId: Map<number, BlitzNationLookupRow>, nationId?: number): string {
  const nationLookup = nationId ? lookupByNationId.get(nationId) : undefined;
  if (nationLookup?.allianceName) {
    return nationLookup.allianceName;
  }

  return allianceId > 0 ? `Alliance ${allianceId}` : "No Alliance";
}

function useInMemoryTable(options: {
  data: JSONValue[][];
  columnsInfo: ConfigColumns[];
  getRowId: (row: JSONValue[], rowIdx: number) => string | number;
}) {
  const tableRef = useRef<DataTableHandle | null>(null);
  const [columns, setColumns] = useState<ConfigColumns[]>(options.columnsInfo);
  const [sort, setSort] = useState<OrderIdx | OrderIdx[] | undefined>(undefined);

  useEffect(() => {
    setColumns(options.columnsInfo);
  }, [options.columnsInfo]);

  const model = useMemo(() => createInMemoryDataTableModel({
    data: options.data,
    columnsInfo: columns,
    getRowId: options.getRowId,
  }), [columns, options.data, options.getRowId]);

  return {
    tableRef,
    model,
    setColumns,
    sort,
    setSort,
  };
}

function FieldShell({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label className="text-[11px] font-semibold uppercase tracking-[0.18em] text-stone-300">{label}</Label>
      {children}
    </div>
  );
}

function SummaryChip({ label, value, tone = "default" }: { label: string; value: string; tone?: "default" | "success" | "warning" }) {
  return (
    <div className={cn(
      "rounded-2xl border px-3 py-2",
      tone === "success" ? "border-emerald-400/25 bg-emerald-400/10 text-emerald-50" : undefined,
      tone === "warning" ? "border-amber-300/25 bg-amber-300/10 text-amber-50" : undefined,
      tone === "default" ? "border-white/10 bg-white/5 text-stone-100" : undefined,
    )}>
      <div className="text-[10px] uppercase tracking-[0.22em] text-stone-300">{label}</div>
      <div className="mt-1 text-lg font-semibold">{value}</div>
    </div>
  );
}

function NationEditDetails({
  nation,
  lookup,
  state,
  onEditField,
  onUnitField,
  onClear,
}: {
  nation: BlitzNationRow;
  lookup: BlitzNationLookupRow | undefined;
  state: BlitzPlannerState;
  onEditField: (nationId: number, field: "forceActive" | "policyOrdinal" | "avgInfraCents" | "resetHour", value: string) => void;
  onUnitField: (nationId: number, bucket: "unitCounts" | "unitsBoughtToday", ordinal: number, value: string) => void;
  onClear: (nationId: number) => void;
}) {
  const edit = state.nationEditsById[nation.nationId];

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1.5fr),minmax(0,1fr)]">
      <div className="space-y-3 rounded-2xl border border-border/70 bg-background/70 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className="text-sm font-semibold text-foreground">{lookup?.nationName ?? `Nation ${nation.nationId}`}</div>
          <Badge variant="outline">{lookup?.allianceName ?? `Alliance ${nation.allianceId}`}</Badge>
          {hasNationEdit(state, nation.nationId) ? <Badge className="bg-amber-500/15 text-amber-700">Edited</Badge> : null}
        </div>
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          <FieldShell label="Force Active">
            <select
              className={cn("h-8 w-full rounded-md border px-2", LIGHT_INPUT_CLASS)}
              value={edit?.forceActive ?? "AUTO"}
              onChange={(event) => onEditField(nation.nationId, "forceActive", event.target.value)}
            >
              <option value="AUTO">{ACTIVE_OVERRIDE_OPTION_LABELS[2]}</option>
              <option value="TRUE">{ACTIVE_OVERRIDE_OPTION_LABELS[0]}</option>
              <option value="FALSE">{ACTIVE_OVERRIDE_OPTION_LABELS[1]}</option>
            </select>
          </FieldShell>
          <FieldShell label="War Policy">
            <select
              className={cn("h-8 w-full rounded-md border px-2", LIGHT_INPUT_CLASS)}
              value={edit?.policyOrdinal ?? ""}
              onChange={(event) => onEditField(nation.nationId, "policyOrdinal", event.target.value)}
            >
              <option value="">Live policy</option>
              {WAR_POLICY_LABELS.map((label, index) => <option key={label} value={String(index)}>{label}</option>)}
            </select>
          </FieldShell>
          <FieldShell label="Avg Infra Cents">
            <Input
              className={LIGHT_INPUT_CLASS}
              value={edit?.avgInfraCents ?? ""}
              placeholder={String(nation.avgInfraCents)}
              onChange={(event) => onEditField(nation.nationId, "avgInfraCents", event.target.value)}
            />
          </FieldShell>
          <FieldShell label="Reset Hour">
            <Input
              className={LIGHT_INPUT_CLASS}
              value={edit?.resetHour ?? ""}
              placeholder="Optional"
              onChange={(event) => onEditField(nation.nationId, "resetHour", event.target.value)}
            />
          </FieldShell>
        </div>

        <div className="grid gap-3 xl:grid-cols-2">
          <div className="rounded-2xl border border-border/60 bg-muted/20 p-3">
            <div className="mb-2 text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">Unit Counts</div>
            <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
              {EDITABLE_MILITARY_UNIT_ORDINALS.map((ordinal) => (
                <label key={`unit-${ordinal}`} className="space-y-1">
                  <span className="text-xs text-muted-foreground">{MILITARY_UNIT_LABELS[ordinal]}</span>
                  <Input
                    className={LIGHT_INPUT_CLASS}
                    value={edit?.unitCounts[ordinal] ?? ""}
                    placeholder={String(nation.unitsByMilitaryUnitOrdinal[ordinal] ?? 0)}
                    onChange={(event) => onUnitField(nation.nationId, "unitCounts", ordinal, event.target.value)}
                  />
                </label>
              ))}
            </div>
          </div>
          <div className="rounded-2xl border border-border/60 bg-muted/20 p-3">
            <div className="mb-2 text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">Units Bought Today</div>
            <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
              {EDITABLE_MILITARY_UNIT_ORDINALS.map((ordinal) => (
                <label key={`bought-${ordinal}`} className="space-y-1">
                  <span className="text-xs text-muted-foreground">{MILITARY_UNIT_LABELS[ordinal]}</span>
                  <Input
                    className={LIGHT_INPUT_CLASS}
                    value={edit?.unitsBoughtToday[ordinal] ?? ""}
                    placeholder={String(nation.unitsBoughtTodayByMilitaryUnitOrdinal[ordinal] ?? 0)}
                    onChange={(event) => onUnitField(nation.nationId, "unitsBoughtToday", ordinal, event.target.value)}
                  />
                </label>
              ))}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => onClear(nation.nationId)}>Clear Edit</Button>
          <span className="text-xs text-muted-foreground">Lookup activity: {lookup?.weeklyActivityText || formatActivityBp(nation.activityBp)}</span>
        </div>
      </div>

      <div className="grid gap-3 rounded-2xl border border-border/70 bg-background/70 p-4">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-[0.2em] text-muted-foreground">Live Snapshot</div>
          <div className="mt-2 grid gap-2 text-sm text-foreground/85">
            <div>Activity: {formatActivityBp(nation.activityBp)}</div>
            <div>Free off slots: {nation.freeOffensiveSlots}/{nation.maxOffensiveSlots}</div>
            <div>Free def slots: {nation.freeDefensiveSlots}</div>
            <div>Inactive: {lookup?.inactiveText || formatInactiveMinutes(nation.inactiveMinutes)}</div>
            <div>Beige turns: {nation.beigeTurns}</div>
            <div>VM turns: {nation.vmTurns}</div>
            <div>Policy: {labelFromOrdinal(WAR_POLICY_LABELS, nation.policyOrdinal, `Policy ${nation.policyOrdinal}`)}</div>
          </div>
        </div>
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-[0.2em] text-muted-foreground">Lookup Data</div>
          <div className="mt-2 grid gap-2 text-sm text-foreground/85">
            <div>Score: {lookup?.scoreText || "Unavailable"}</div>
            <div>Login chance: {lookup?.loginChanceText || formatActivityBp(nation.activityBp)}</div>
            <div>Weekly activity: {lookup?.weeklyActivityText || formatActivityBp(nation.activityBp)}</div>
          </div>
        </div>
      </div>
    </div>
  );
}

function ManualWarEditor({
  state,
  lookupByNationId,
  nationOptions,
  legalEdges,
  onAdd,
  onClear,
  onUpdate,
  onRemove,
}: {
  state: BlitzPlannerState;
  lookupByNationId: Map<number, BlitzNationLookupRow>;
  nationOptions: BlitzNationRow[];
  legalEdges: BlitzPlanResponse["legalEdges"];
  onAdd: () => void;
  onClear: () => void;
  onUpdate: (war: BlitzManualWarDraft, field: keyof Omit<BlitzManualWarDraft, "id">, value: string | number | boolean) => void;
  onRemove: (id: string) => void;
}) {
  const nationById = useMemo(() => new Map(nationOptions.map((nation) => [nation.nationId, nation])), [nationOptions]);
  const legalDeclarerIds = useMemo(() => getLegalManualWarDeclarerIds(legalEdges), [legalEdges]);
  const declarerOptions = legalEdges.length > 0
    ? legalDeclarerIds.map((nationId) => nationById.get(nationId)).filter((nation): nation is BlitzNationRow => Boolean(nation))
    : nationOptions;

  return (
    <Card className="shadow-sm shadow-stone-950/5">
      <CardHeader>
        <CardTitle>Manual Declarations</CardTitle>
        <CardDescription>These draft wars round-trip into plannedWars and become fixed edges for preview and run.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={onAdd}>Add Declaration</Button>
          <Button size="sm" variant="outline" onClick={onClear} disabled={state.manualWars.length === 0}>Clear Drafts</Button>
        </div>
        {state.manualWars.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border/70 bg-muted/20 px-4 py-5 text-sm text-muted-foreground">
            No manual declarations staged yet.
          </div>
        ) : state.manualWars.map((war) => {
          const legalTargetIds = getLegalManualWarTargetIds(legalEdges, war.declarerNationId);
          const targetOptions = legalEdges.length > 0
            ? legalTargetIds.map((nationId) => nationById.get(nationId)).filter((nation): nation is BlitzNationRow => Boolean(nation))
            : nationOptions;
          const currentTargetId = Number(war.targetNationId);
          const targetIsLegal = legalEdges.length === 0 || legalTargetIds.includes(currentTargetId);
          const targetSelectDisabled = legalEdges.length > 0 && legalTargetIds.length === 0;

          return (
            <div key={war.id} className="grid gap-3 rounded-2xl border border-border/70 bg-muted/20 p-3 lg:grid-cols-[minmax(0,1fr),minmax(0,1fr),12rem,9rem,auto]">
              <label className="space-y-1">
                <span className="text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">Declarer</span>
                {declarerOptions.length > 0 ? (
                  <select className={cn("h-8 w-full rounded-md border px-2", LIGHT_INPUT_CLASS)} value={war.declarerNationId} onChange={(event) => {
                    const nextDeclarerId = event.target.value;
                    onUpdate(war, "declarerNationId", nextDeclarerId);
                    if (legalEdges.length > 0 && war.targetNationId) {
                      const nextTargets = getLegalManualWarTargetIds(legalEdges, nextDeclarerId);
                      if (!nextTargets.includes(Number(war.targetNationId))) {
                        onUpdate(war, "targetNationId", "");
                      }
                    }
                  }}>
                    <option value="">Select nation</option>
                    {declarerOptions.map((nation) => <option key={`decl-${nation.nationId}`} value={String(nation.nationId)}>{formatNationLabel(nation.nationId, lookupByNationId)} #{nation.nationId}</option>)}
                  </select>
                ) : (
                  <Input className={LIGHT_INPUT_CLASS} value={war.declarerNationId} onChange={(event) => onUpdate(war, "declarerNationId", event.target.value)} placeholder="Nation id" />
                )}
              </label>
              <label className="space-y-1">
                <span className="text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">Target</span>
                {targetOptions.length > 0 || targetSelectDisabled ? (
                  <select className={cn("h-8 w-full rounded-md border px-2", LIGHT_INPUT_CLASS)} value={targetIsLegal ? war.targetNationId : ""} disabled={targetSelectDisabled} onChange={(event) => onUpdate(war, "targetNationId", event.target.value)}>
                    <option value="">{targetSelectDisabled ? "No legal targets" : "Select legal target"}</option>
                    {targetOptions.map((nation) => <option key={`target-${nation.nationId}`} value={String(nation.nationId)}>{formatNationLabel(nation.nationId, lookupByNationId)} #{nation.nationId}</option>)}
                  </select>
                ) : (
                  <Input className={LIGHT_INPUT_CLASS} value={war.targetNationId} onChange={(event) => onUpdate(war, "targetNationId", event.target.value)} placeholder="Nation id" />
                )}
              </label>
              <label className="space-y-1">
                <span className="text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">War Type</span>
                <select className={cn("h-8 w-full rounded-md border px-2", LIGHT_INPUT_CLASS)} value={String(war.warTypeOrdinal)} onChange={(event) => onUpdate(war, "warTypeOrdinal", Number(event.target.value))}>
                  {WAR_TYPE_LABELS.map((label, index) => <option key={label} value={String(index)}>{label}</option>)}
                </select>
              </label>
              <label className="flex items-center gap-2 rounded-2xl border border-border/60 px-3 py-2 text-sm text-foreground">
                <Input type="checkbox" checked={war.userPinned} onChange={(event) => onUpdate(war, "userPinned", event.target.checked)} />
                User pinned
              </label>
              <div className="flex items-end justify-end">
                <Button variant="outline" size="sm" onClick={() => onRemove(war.id)}>Remove</Button>
              </div>
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}

function WarningPanel({
  warnings,
  diagnostics,
  lookupByNationId,
}: {
  warnings: BlitzWarning[];
  diagnostics: PlannerDiagnostic[];
  lookupByNationId: Map<number, BlitzNationLookupRow>;
}) {
  const groupedWarnings = useMemo(() => {
    const counts = new Map<string, number>();
    warnings.forEach((warning) => {
      counts.set(warning.code, (counts.get(warning.code) ?? 0) + 1);
    });
    return Array.from(counts.entries()).sort((left, right) => right[1] - left[1]);
  }, [warnings]);
  const groupedDiagnostics = useMemo(() => {
    const counts = new Map<string, number>();
    diagnostics.forEach((diagnostic) => {
      counts.set(diagnostic.code, (counts.get(diagnostic.code) ?? 0) + 1);
    });
    return Array.from(counts.entries()).sort((left, right) => right[1] - left[1]);
  }, [diagnostics]);

  return (
    <Card className="shadow-sm shadow-stone-950/5">
      <CardHeader>
        <CardTitle>Warnings And Diagnostics</CardTitle>
        <CardDescription>Validator warnings and planner diagnostics stay on the response DTO and render in one review lane.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {warnings.length === 0 && diagnostics.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border/70 bg-muted/20 px-4 py-5 text-sm text-muted-foreground">
            No warnings or diagnostics in the current result.
          </div>
        ) : (
          <>
            {warnings.length > 0 ? (
              <>
                <div className="flex flex-wrap gap-2">
                  {groupedWarnings.map(([code, count]) => <Badge key={code} variant="outline">{code} x {count}</Badge>)}
                </div>
                <div className="grid gap-2">
                  {warnings.map((warning, index) => (
                    <div key={`${warning.code}-${index}`} className="rounded-2xl border border-amber-300/25 bg-amber-50/70 px-4 py-3 text-sm text-stone-800">
                      <div className="font-semibold text-stone-900">{warning.code}</div>
                      <div className="mt-1 text-stone-700">{warning.detail}</div>
                      <div className="mt-2 flex flex-wrap gap-2 text-xs text-stone-600">
                        {warning.attackerNationId > 0 ? <span>Attacker: {formatNationLabel(warning.attackerNationId, lookupByNationId)}</span> : null}
                        {warning.defenderNationId > 0 ? <span>Defender: {formatNationLabel(warning.defenderNationId, lookupByNationId)}</span> : null}
                        {warning.warId > 0 ? <span>War #{warning.warId}</span> : null}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            ) : null}

            {diagnostics.length > 0 ? (
              <>
                <div className="flex flex-wrap gap-2">
                  {groupedDiagnostics.map(([code, count]) => <Badge key={code} variant="outline">{code} x {count}</Badge>)}
                </div>
                <div className="grid gap-2">
                  {diagnostics.map((diagnostic, index) => (
                    <div key={`${diagnostic.code}-${index}`} className="rounded-2xl border border-sky-300/25 bg-sky-50/70 px-4 py-3 text-sm text-stone-800">
                      <div className="font-semibold text-stone-900">{diagnostic.code}</div>
                      <div className="mt-1 text-stone-700">{diagnostic.severity}</div>
                      <div className="mt-2 flex flex-wrap gap-2 text-xs text-stone-600">
                        {diagnostic.nationId > 0 ? <span>{diagnostic.nationRole}: {formatNationLabel(diagnostic.nationId, lookupByNationId)}</span> : null}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            ) : null}
          </>
        )}
      </CardContent>
    </Card>
  );
}

function ReplayPanel({
  frames,
  selectedFrameIndex,
  onSelectFrame,
}: {
  frames: BlitzReplayFrameView[];
  selectedFrameIndex: number;
  onSelectFrame: (index: number) => void;
}) {
  const frame = frames[selectedFrameIndex] ?? null;

  return (
    <Card className="shadow-sm shadow-stone-950/5">
      <CardHeader>
        <CardTitle>Replay</CardTitle>
        <CardDescription>Run results can expand the planner trace into cumulative turn snapshots without leaving the route.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {frames.length === 0 || !frame ? (
          <div className="rounded-2xl border border-dashed border-border/70 bg-muted/20 px-4 py-5 text-sm text-muted-foreground">
            Run the planner with trace capture enabled to inspect replay frames.
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="outline" onClick={() => onSelectFrame(Math.max(0, selectedFrameIndex - 1))} disabled={selectedFrameIndex === 0}>Previous</Button>
              <select className={cn("h-8 rounded-md border px-2", LIGHT_INPUT_CLASS)} value={String(selectedFrameIndex)} onChange={(event) => onSelectFrame(Number(event.target.value))}>
                {frames.map((candidate, index) => <option key={candidate.key} value={String(index)}>{candidate.label}</option>)}
              </select>
              <Button size="sm" variant="outline" onClick={() => onSelectFrame(Math.min(frames.length - 1, selectedFrameIndex + 1))} disabled={selectedFrameIndex >= frames.length - 1}>Next</Button>
              <Badge variant="outline">Declared: {frame.declaredWarCount}</Badge>
              <Badge variant="outline">Concluded: {frame.concludedWarCount}</Badge>
            </div>

            <div className="grid gap-3 lg:grid-cols-2">
              <div className="rounded-2xl border border-border/70 bg-muted/20 p-3">
                <div className="text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">Nation Snapshot</div>
                <div className="mt-2 grid gap-2 text-sm text-foreground/85">
                  {frame.nations.slice(0, 6).map((nation) => (
                    <div key={nation.nationId} className="rounded-xl border border-border/50 bg-background/70 px-3 py-2">
                      <div className="font-semibold">Nation #{nation.nationId}</div>
                      <div>Score: {formatDecimal(nation.score)}</div>
                      <div>Beige: {nation.beigeTurns}</div>
                      <div>Infra cities tracked: {nation.cityInfra.length}</div>
                    </div>
                  ))}
                  {frame.nations.length > 6 ? <div className="text-xs text-muted-foreground">Showing 6 of {frame.nations.length} nations.</div> : null}
                </div>
              </div>
              <div className="rounded-2xl border border-border/70 bg-muted/20 p-3">
                <div className="text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">War Snapshot</div>
                <div className="mt-2 grid gap-2 text-sm text-foreground/85">
                  {frame.wars.slice(0, 6).map((war) => (
                    <div key={`${war.declarerNationId}:${war.targetNationId}`} className="rounded-xl border border-border/50 bg-background/70 px-3 py-2">
                      <div className="font-semibold">{war.declarerNationId} -&gt; {war.targetNationId}</div>
                      <div>Status: {labelFromOrdinal(WAR_STATUS_LABELS, war.statusOrdinal, `Status ${war.statusOrdinal}`)}</div>
                      <div>MAP: {war.attackerMaps}/{war.defenderMaps}</div>
                      <div>Resistance: {war.attackerResistance}/{war.defenderResistance}</div>
                    </div>
                  ))}
                  {frame.wars.length > 6 ? <div className="text-xs text-muted-foreground">Showing 6 of {frame.wars.length} wars.</div> : null}
                </div>
              </div>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}

export default function BlitzPlannerPage() {
  const [state, dispatch] = useReducer(blitzPlannerReducer, undefined, createInitialBlitzPlannerState);
  const queryClient = useQueryClient();
  const [lookupByNationId, setLookupByNationId] = useState<Map<number, BlitzNationLookupRow>>(new Map());
  const [lookupStatus, setLookupStatus] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [selectedNationIds, setSelectedNationIds] = useState<Set<number>>(new Set());
  const [rowMatchQuery, setRowMatchQuery] = useState("");
  const [bulkAvgInfraCents, setBulkAvgInfraCents] = useState("");
  const [bulkResetHour, setBulkResetHour] = useState("");

  const activeResponse = useMemo(() => getActiveBlitzResponse(state), [state]);
  const previewRequestJson = useMemo(() => JSON.stringify(buildBlitzPlanRequest(state, "preview")), [state]);
  const runRequestJson = useMemo(() => JSON.stringify(buildBlitzPlanRequest(state, "run")), [state]);
  const lookupArgs = useMemo(() => createBlitzNationLookupArgs(activeResponse?.nations.map((nation) => nation.nationId)), [activeResponse]);
  const lookupKey = lookupArgs ? `${lookupArgs.selection_str}|${lookupArgs.columns.join("|")}` : "";

  useEffect(() => {
    if (!lookupArgs) {
      setLookupByNationId(new Map());
      setLookupStatus("idle");
      setLookupError(null);
      return;
    }

    let cancelled = false;
    setLookupStatus("loading");
    setLookupError(null);

    void queryClient.fetchQuery(bulkQueryOptions(TABLE.endpoint, lookupArgs, undefined, 10)).then((result) => {
      if (cancelled) {
        return;
      }

      setLookupByNationId(parseBlitzNationLookupTable(result.data));
      setLookupStatus("ready");
    }).catch((error: Error) => {
      if (cancelled) {
        return;
      }

      setLookupByNationId(new Map());
      setLookupStatus("error");
      setLookupError(error.message);
    });

    return () => {
      cancelled = true;
    };
  }, [lookupArgs, lookupKey, queryClient]);

  const replayFrames = useMemo(() => buildReplayFrameViews(state.runResponse?.trace), [state.runResponse?.trace]);
  useEffect(() => {
    if (replayFrames.length === 0 && state.selectedReplayFrameIndex !== 0) {
      dispatch({ type: "set-selected-replay-frame", value: 0 });
      return;
    }

    if (replayFrames.length > 0 && state.selectedReplayFrameIndex >= replayFrames.length) {
      dispatch({ type: "set-selected-replay-frame", value: replayFrames.length - 1 });
    }
  }, [replayFrames.length, state.selectedReplayFrameIndex]);

  const handlePreviewResponse = useCallback(({ data }: { data: BlitzPlanResponse }) => {
    dispatch({ type: "apply-response", mode: "preview", response: data });
  }, []);

  const handleRunResponse = useCallback(({ data }: { data: BlitzPlanResponse }) => {
    dispatch({ type: "apply-response", mode: "run", response: data });
  }, []);

  const setTextField = useCallback((field: "attackers" | "defenders" | "horizonTurns" | "stochasticSeed" | "currentTurnOverride", value: string) => {
    dispatch({ type: "set-text-field", field, value });
  }, []);

  const setOrdinalField = useCallback((field: "sideModeOrdinal" | "rebuyModeOrdinal", value: number) => {
    dispatch({ type: "set-ordinal-field", field, value });
  }, []);

  const setBooleanField = useCallback((field: "includeExistingWars" | "assume5553Buildings" | "captureTraceOnRun", value: boolean) => {
    dispatch({ type: "set-boolean-field", field, value });
  }, []);

  const setNationEditField = useCallback((nationId: number, field: "forceActive" | "policyOrdinal" | "avgInfraCents" | "resetHour", value: string) => {
    dispatch({ type: "set-nation-edit-field", nationId, field, value });
  }, []);

  const setNationUnitField = useCallback((nationId: number, bucket: "unitCounts" | "unitsBoughtToday", ordinal: number, value: string) => {
    dispatch({ type: "set-nation-unit-field", nationId, bucket, ordinal, value });
  }, []);

  const clearNationEdit = useCallback((nationId: number) => {
    dispatch({ type: "clear-nation-edit", nationId });
  }, []);

  const handleManualWarUpdate = useCallback((
    war: BlitzManualWarDraft,
    field: "declarerNationId" | "targetNationId" | "warTypeOrdinal" | "userPinned",
    value: string | number | boolean,
  ) => {
    dispatch({ type: "update-manual-war", id: war.id, field, value });
  }, []);

  const backToDraft = useCallback(() => {
    dispatch({ type: "back-to-draft" });
  }, []);

  const keepRunAssignments = useCallback(() => {
    dispatch({ type: "keep-run-assignments" });
  }, []);

  const nationRows = activeResponse?.nations ?? EMPTY_NATION_ROWS;
  useEffect(() => {
    const visibleNationIds = new Set(nationRows.map((nation) => nation.nationId));
    setSelectedNationIds((current) => {
      const next = new Set(Array.from(current).filter((nationId) => visibleNationIds.has(nationId)));
      return next.size === current.size ? current : next;
    });
  }, [nationRows]);

  const selectedNationIdList = useMemo(() => Array.from(selectedNationIds).sort((left, right) => left - right), [selectedNationIds]);
  const selectMatchedNationRows = useCallback(() => {
    setSelectedNationIds(new Set(getMatchingBlitzNationIds(rowMatchQuery, nationRows, lookupByNationId)));
  }, [lookupByNationId, nationRows, rowMatchQuery]);
  const selectVisibleNationRows = useCallback(() => {
    setSelectedNationIds(new Set(nationRows.map((nation) => nation.nationId)));
  }, [nationRows]);
  const clearSelectedNationRows = useCallback(() => {
    setSelectedNationIds(new Set());
  }, []);
  const forceSelectedActive = useCallback((value: "AUTO" | "TRUE" | "FALSE") => {
    dispatch({ type: "set-nation-edit-field-bulk", nationIds: selectedNationIdList, field: "forceActive", value });
  }, [selectedNationIdList]);
  const applyBulkAvgInfra = useCallback(() => {
    dispatch({ type: "set-nation-edit-field-bulk", nationIds: selectedNationIdList, field: "avgInfraCents", value: bulkAvgInfraCents });
  }, [bulkAvgInfraCents, selectedNationIdList]);
  const applyBulkResetHour = useCallback(() => {
    dispatch({ type: "set-nation-edit-field-bulk", nationIds: selectedNationIdList, field: "resetHour", value: bulkResetHour });
  }, [bulkResetHour, selectedNationIdList]);
  const expandSelectedToCaps = useCallback(() => {
    dispatch({ type: "set-selected-unit-counts-to-caps", nationIds: selectedNationIdList });
  }, [selectedNationIdList]);
  const clearSelectedOverrides = useCallback(() => {
    dispatch({ type: "clear-nation-edits", nationIds: selectedNationIdList });
  }, [selectedNationIdList]);
  const nationData = useMemo(() => nationRows.map((nation) => [
    formatNationLabel(nation.nationId, lookupByNationId),
    formatAllianceLabel(nation.allianceId, lookupByNationId, nation.nationId),
    activeResponse?.attackerNationIds.includes(nation.nationId)
      ? (activeResponse.defenderNationIds.includes(nation.nationId) ? "Both" : "Attacker")
      : "Defender",
    nation.cities,
    formatDecimal(nation.avgInfraCents / 100),
    labelFromOrdinal(ACTIVE_OVERRIDE_OPTION_LABELS, nation.activeOrdinal, `Active ${nation.activeOrdinal}`),
    `${nation.freeOffensiveSlots}/${nation.maxOffensiveSlots}`,
    nation.freeDefensiveSlots,
    labelFromOrdinal(WAR_POLICY_LABELS, nation.policyOrdinal, `Policy ${nation.policyOrdinal}`),
    lookupByNationId.get(nation.nationId)?.weeklyActivityText || formatActivityBp(nation.activityBp),
    nation.nationId,
  ]), [activeResponse?.attackerNationIds, activeResponse?.defenderNationIds, lookupByNationId, nationRows]);
  const nationColumns = useMemo<ConfigColumns[]>(() => [
    { title: "Nation", index: 0, sortable: true, draggable: true },
    { title: "Alliance", index: 1, sortable: true, draggable: true, hideOnMobile: true },
    { title: "Side", index: 2, sortable: true, draggable: true, hideOnMobile: true },
    { title: "Cities", index: 3, sortable: true, draggable: true, type: "number" },
    { title: "Infra", index: 4, sortable: true, draggable: true },
    { title: "Active", index: 5, sortable: true, draggable: true, hideOnMobile: true },
    { title: "Off Slots", index: 6, sortable: true, draggable: true },
    { title: "Def Slots", index: 7, sortable: true, draggable: true, hideOnMobile: true },
    { title: "Policy", index: 8, sortable: true, draggable: true, hideOnMobile: true },
    { title: "Weekly", index: 9, sortable: true, draggable: true },
  ], []);
  const nationTable = useInMemoryTable({
    data: nationData,
    columnsInfo: nationColumns,
    getRowId: (row) => Number(row[10]),
  });
  const nationRowSelection = useMemo<TableRowSelection>(() => ({
    selectedIds: selectedNationIds,
    onSelectedIdsChange: (nextIds) => {
      setSelectedNationIds(new Set(Array.from(nextIds)
        .map((id) => Number(id))
        .filter((id) => Number.isFinite(id) && id > 0)));
    },
    selectedRowClassName: "bg-orange-100/55",
    showRowNumber: false,
  }), [selectedNationIds]);

  const assignments = activeResponse?.assignments ?? [];
  const assignmentData = useMemo(() => assignments.map((assignment) => [
    formatNationLabel(assignment.declarerNationId, lookupByNationId),
    formatNationLabel(assignment.targetNationId, lookupByNationId),
    labelFromOrdinal(WAR_TYPE_LABELS, assignment.warTypeOrdinal, `Type ${assignment.warTypeOrdinal}`),
    labelFromOrdinal(BLITZ_ASSIGNED_SOURCE_LABELS, assignment.sourceOrdinal, `Source ${assignment.sourceOrdinal}`),
    `${assignment.declarerNationId}:${assignment.targetNationId}`,
  ]), [assignments, lookupByNationId]);
  const assignmentColumns = useMemo<ConfigColumns[]>(() => [
    { title: "Declarer", index: 0, sortable: true, draggable: true },
    { title: "Target", index: 1, sortable: true, draggable: true },
    { title: "War Type", index: 2, sortable: true, draggable: true, hideOnMobile: true },
    { title: "Source", index: 3, sortable: true, draggable: true },
  ], []);
  const assignmentTable = useInMemoryTable({
    data: assignmentData,
    columnsInfo: assignmentColumns,
    getRowId: (row) => String(row[4]),
  });

  const existingWars = activeResponse?.existingWars ?? [];
  const existingWarData = useMemo(() => existingWars.map((war) => [
    formatNationLabel(war.attackerNationId, lookupByNationId),
    formatNationLabel(war.defenderNationId, lookupByNationId),
    labelFromOrdinal(WAR_TYPE_LABELS, war.warTypeOrdinal, `Type ${war.warTypeOrdinal}`),
    labelFromOrdinal(WAR_STATUS_LABELS, war.warStatusOrdinal, `Status ${war.warStatusOrdinal}`),
    `${war.attackerMap}/${war.defenderMap}`,
    `${war.attackerResistance}/${war.defenderResistance}`,
    war.turnsLeft,
    war.warId,
  ]), [existingWars, lookupByNationId]);
  const existingWarColumns = useMemo<ConfigColumns[]>(() => [
    { title: "Attacker", index: 0, sortable: true, draggable: true },
    { title: "Defender", index: 1, sortable: true, draggable: true },
    { title: "Type", index: 2, sortable: true, draggable: true, hideOnMobile: true },
    { title: "Status", index: 3, sortable: true, draggable: true },
    { title: "MAP", index: 4, sortable: true, draggable: true, hideOnMobile: true },
    { title: "Resistance", index: 5, sortable: true, draggable: true, hideOnMobile: true },
    { title: "Turns Left", index: 6, sortable: true, draggable: true, type: "number" },
  ], []);
  const existingWarTable = useInMemoryTable({
    data: existingWarData,
    columnsInfo: existingWarColumns,
    getRowId: (row) => Number(row[7]),
  });

  const tsvText = useMemo(() => buildBlitzSheetTsv(activeResponse, lookupByNationId), [activeResponse, lookupByNationId]);
  const blockedEdgeCount = activeResponse?.legalEdges.filter((edge) => !edge.legal).length ?? 0;
  const canKeepRunAssignments = Boolean(state.runResponse?.assignments.length);
  const objectiveLabel = activeResponse?.objective
    ? `${formatDecimal(activeResponse.objective.scoreMean)} mean`
    : "No objective yet";

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-4 px-4 pb-8 pt-3 sm:px-6 lg:px-8">
      <section className="overflow-hidden rounded-[28px] border border-orange-500/25 bg-[radial-gradient(circle_at_top_left,_rgba(251,146,60,0.22),_transparent_42%),linear-gradient(135deg,_rgba(24,24,27,0.98),_rgba(41,37,36,0.94))] text-stone-50 shadow-[0_18px_80px_-36px_rgba(120,53,15,0.9)]">
        <div className="grid gap-6 px-5 py-6 sm:px-7 xl:grid-cols-[minmax(0,1.2fr),24rem] lg:px-8 lg:py-8">
          <div className="space-y-4">
            <div className="inline-flex items-center gap-2 rounded-full border border-orange-300/20 bg-orange-400/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.24em] text-orange-100/85">
              War / Blitz
            </div>
            <div className="space-y-3">
              <h1 className="max-w-4xl text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
                Preview numeric blitz state, edit draft nations inline, run the planner, and copy a sheet-ready TSV from one route.
              </h1>
              <p className="max-w-3xl text-sm leading-6 text-stone-200/82 sm:text-base">
                The backend planner, fixed-edge handling, diagnostics, and replay trace are already live. This page now owns the frontend workflow boundary: selector expressions, editable draft state, warnings, replay inspection, and TSV output.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button asChild variant="default" size="touch">
                <Link to="/war">Back to War Finder</Link>
              </Button>
              <Button asChild variant="outline" size="touch">
                <Link to="/plans/war/blitz">Open Prototype Notes</Link>
              </Button>
            </div>
          </div>

          <div className="grid gap-3 rounded-3xl border border-white/10 bg-black/20 p-4 backdrop-blur-sm">
            <SummaryChip label="Current result" value={activeResponse ? `${state.activeResultMode} loaded` : "No preview yet"} tone={activeResponse ? "success" : "warning"} />
            <SummaryChip label="Objective" value={objectiveLabel} />
            <SummaryChip label="Warnings" value={String(activeResponse?.warnings.length ?? 0)} tone={activeResponse?.warnings.length ? "warning" : "default"} />
            <SummaryChip label="Lookup" value={lookupStatus === "ready" ? `${lookupByNationId.size} hydrated` : lookupStatus} />
          </div>
        </div>
      </section>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.4fr),minmax(0,1fr)]">
        <Card className="border-orange-500/20 bg-stone-950 text-stone-100 shadow-sm shadow-stone-950/20">
          <CardHeader>
            <CardTitle className="text-white">Planner Request</CardTitle>
            <CardDescription className="text-stone-300">Selectors stay as placeholder expressions. Preview and run differ only by runAssignment and trace capture.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 lg:grid-cols-2">
              <FieldShell label="Attackers Expression">
                <Textarea className={CONTROL_INPUT_CLASS} value={state.attackers} onChange={(event) => setTextField("attackers", event.target.value)} />
              </FieldShell>
              <FieldShell label="Defenders Expression">
                <Textarea className={CONTROL_INPUT_CLASS} value={state.defenders} onChange={(event) => setTextField("defenders", event.target.value)} />
              </FieldShell>
            </div>

            <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr),minmax(0,1fr),9rem,9rem,9rem]">
              <FieldShell label="Side Mode">
                <CompactSegmentedControl
                  ariaLabel="Blitz side mode"
                  value={String(state.sideModeOrdinal)}
                  options={BLITZ_SIDE_MODE_LABELS.map((label, index) => ({ value: String(index), label }))}
                  onChange={(value) => setOrdinalField("sideModeOrdinal", Number(value))}
                  className="bg-white/5"
                />
              </FieldShell>
              <FieldShell label="Rebuy Mode">
                <CompactSegmentedControl
                  ariaLabel="Blitz rebuy mode"
                  value={String(state.rebuyModeOrdinal)}
                  options={BLITZ_REBUY_MODE_LABELS.map((label, index) => ({ value: String(index), label }))}
                  onChange={(value) => setOrdinalField("rebuyModeOrdinal", Number(value))}
                  className="bg-white/5"
                />
              </FieldShell>
              <FieldShell label="Horizon Turns">
                <Input className={CONTROL_INPUT_CLASS} value={state.horizonTurns} onChange={(event) => setTextField("horizonTurns", event.target.value)} />
              </FieldShell>
              <FieldShell label="Seed">
                <Input className={CONTROL_INPUT_CLASS} value={state.stochasticSeed} onChange={(event) => setTextField("stochasticSeed", event.target.value)} />
              </FieldShell>
              <FieldShell label="Turn Override">
                <Input className={CONTROL_INPUT_CLASS} value={state.currentTurnOverride} onChange={(event) => setTextField("currentTurnOverride", event.target.value)} placeholder="Optional" />
              </FieldShell>
            </div>

            <div className="flex flex-wrap gap-4 text-sm text-stone-100">
              <label className="flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-2">
                <Input type="checkbox" checked={state.includeExistingWars} onChange={(event) => setBooleanField("includeExistingWars", event.target.checked)} />
                Include existing wars
              </label>
              <label className="flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-2">
                <Input type="checkbox" checked={state.assume5553Buildings} onChange={(event) => setBooleanField("assume5553Buildings", event.target.checked)} />
                Assume 5553 buildings
              </label>
              <label className="flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-2">
                <Input type="checkbox" checked={state.captureTraceOnRun} onChange={(event) => setBooleanField("captureTraceOnRun", event.target.checked)} />
                Capture replay on run
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <ApiFormInputs
                key={`preview-${previewRequestJson}`}
                endpoint={BLITZPLAN}
                default_values={{ request: previewRequestJson }}
                showArguments={[]}
                label="Preview Draft"
                classes="bg-orange-500 text-white hover:bg-orange-400"
                handle_response={handlePreviewResponse}
              />
              <ApiFormInputs
                key={`run-${runRequestJson}`}
                endpoint={BLITZPLAN}
                default_values={{ request: runRequestJson }}
                showArguments={[]}
                label="Run Assignment"
                classes="bg-emerald-600 text-white hover:bg-emerald-500"
                handle_response={handleRunResponse}
              />
              {activeResponse ? (
                <CompactSegmentedControl
                  ariaLabel="Active blitz result"
                  value={state.activeResultMode}
                  options={[
                    { value: "preview", label: "Preview" },
                    { value: "run", label: "Run" },
                  ]}
                  onChange={(value) => dispatch({ type: "set-active-result-mode", value: value as "preview" | "run" })}
                />
              ) : null}
              <Button size="sm" variant="outline" onClick={backToDraft} disabled={!state.previewResponse && !state.runResponse}>
                Back to draft
              </Button>
              <Button size="sm" variant="outline" onClick={keepRunAssignments} disabled={!canKeepRunAssignments}>
                Keep planner assignment
              </Button>
            </div>
          </CardContent>
        </Card>

        <div className="grid gap-4">
          <ManualWarEditor
            state={state}
            lookupByNationId={lookupByNationId}
            nationOptions={nationRows}
            legalEdges={activeResponse?.legalEdges ?? []}
            onAdd={() => dispatch({ type: "add-manual-war" })}
            onClear={() => dispatch({ type: "clear-manual-wars" })}
            onUpdate={handleManualWarUpdate}
            onRemove={(id) => dispatch({ type: "remove-manual-war", id })}
          />
          <Card className="shadow-sm shadow-stone-950/5">
            <CardHeader>
              <CardTitle>Result Summary</CardTitle>
              <CardDescription>Preview and run share the same response shape, so all downstream panels read one DTO surface.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-2xl border border-border/70 bg-muted/20 p-3">
                <div className="text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">Populations</div>
                <div className="mt-2 text-sm text-foreground/85">Attackers: {activeResponse?.attackerNationIds.length ?? 0}</div>
                <div className="text-sm text-foreground/85">Defenders: {activeResponse?.defenderNationIds.length ?? 0}</div>
                <div className="text-sm text-foreground/85">Nation rows: {activeResponse?.nations.length ?? 0}</div>
              </div>
              <div className="rounded-2xl border border-border/70 bg-muted/20 p-3">
                <div className="text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">Planner Output</div>
                <div className="mt-2 text-sm text-foreground/85">Assignments: {activeResponse?.assignments.length ?? 0}</div>
                <div className="text-sm text-foreground/85">Blocked edges: {blockedEdgeCount}</div>
                <div className="text-sm text-foreground/85">Diagnostics: {activeResponse?.diagnostics.length ?? 0}</div>
                <div className="text-sm text-foreground/85">Existing wars: {activeResponse?.existingWars.length ?? 0}</div>
              </div>
              <div className="rounded-2xl border border-border/70 bg-muted/20 p-3 sm:col-span-2">
                <div className="text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">Lookup Status</div>
                <div className="mt-2 text-sm text-foreground/85">
                  {lookupStatus === "error"
                    ? `Nation lookup fell back to ids and DTO values: ${lookupError ?? "unknown error"}`
                    : lookupStatus === "loading"
                      ? "Hydrating nation names and activity fields from the shared table endpoint..."
                      : lookupStatus === "ready"
                        ? `Hydrated ${lookupByNationId.size} nation labels from the shared table path.`
                        : "Lookup data will load after the first preview or run."}
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      <Tabs defaultValue="nations" preloadStrategy="active">
        <TabsList>
          <TabsTrigger value="nations">Nations</TabsTrigger>
          <TabsTrigger value="assignments">Assignments</TabsTrigger>
          <TabsTrigger value="existing">Existing Wars</TabsTrigger>
          <TabsTrigger value="warnings">Warnings</TabsTrigger>
          <TabsTrigger value="replay">Replay</TabsTrigger>
          <TabsTrigger value="tsv">TSV</TabsTrigger>
        </TabsList>

        <TabsContent value="nations" className="mt-3">
          <Card className="shadow-sm shadow-stone-950/5">
            <CardHeader>
              <CardTitle>Nation Draft Table</CardTitle>
              <CardDescription>Expand a row to edit preview state without leaving the compact table. The reducer keeps those edits and sends them back as edits.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-3 rounded-2xl border border-border/70 bg-muted/20 p-3 lg:grid-cols-[minmax(0,1.2fr),minmax(0,1fr)]">
                <div className="space-y-2">
                  <div className="text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">Row Matching</div>
                  <div className="flex flex-wrap gap-2">
                    <Input
                      className={LIGHT_INPUT_CLASS}
                      value={rowMatchQuery}
                      onChange={(event) => setRowMatchQuery(event.target.value)}
                      placeholder="Nation id, name, alliance, or *"
                    />
                    <Button size="sm" variant="outline" onClick={selectMatchedNationRows} disabled={nationRows.length === 0}>Select Matches</Button>
                    <Button size="sm" variant="outline" onClick={selectVisibleNationRows} disabled={nationRows.length === 0}>Select All</Button>
                    <Button size="sm" variant="outline" onClick={clearSelectedNationRows} disabled={selectedNationIds.size === 0}>Clear Selection</Button>
                  </div>
                  <div className="text-xs text-muted-foreground">Selected rows: {selectedNationIds.size}</div>
                </div>

                <div className="space-y-2">
                  <div className="text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">Bulk Draft Edits</div>
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" variant="outline" onClick={() => forceSelectedActive("TRUE")} disabled={selectedNationIds.size === 0}>Force Active</Button>
                    <Button size="sm" variant="outline" onClick={() => forceSelectedActive("FALSE")} disabled={selectedNationIds.size === 0}>Force Inactive</Button>
                    <Button size="sm" variant="outline" onClick={() => forceSelectedActive("AUTO")} disabled={selectedNationIds.size === 0}>Auto Active</Button>
                    <Button size="sm" variant="outline" onClick={expandSelectedToCaps} disabled={selectedNationIds.size === 0}>Expand To Caps</Button>
                    <Button size="sm" variant="outline" onClick={clearSelectedOverrides} disabled={selectedNationIds.size === 0}>Reset Overrides</Button>
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <div className="flex gap-2">
                      <Input className={LIGHT_INPUT_CLASS} value={bulkAvgInfraCents} onChange={(event) => setBulkAvgInfraCents(event.target.value)} placeholder="Avg infra cents" />
                      <Button size="sm" variant="outline" onClick={applyBulkAvgInfra} disabled={selectedNationIds.size === 0}>Apply</Button>
                    </div>
                    <div className="flex gap-2">
                      <Input className={LIGHT_INPUT_CLASS} value={bulkResetHour} onChange={(event) => setBulkResetHour(event.target.value)} placeholder="Reset hour" />
                      <Button size="sm" variant="outline" onClick={applyBulkResetHour} disabled={selectedNationIds.size === 0}>Apply</Button>
                    </div>
                  </div>
                </div>
              </div>
              {nationRows.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-border/70 bg-muted/20 px-4 py-6 text-sm text-muted-foreground">
                  Preview or run a blitz request to populate editable nation state.
                </div>
              ) : (
                <DataTable
                  table={nationTable.tableRef as React.RefObject<DataTableHandle | null>}
                  model={nationTable.model}
                  sort={nationTable.sort}
                  tableHeight="30rem"
                  searchSet={EMPTY_SEARCH_SET}
                  rowSelection={nationRowSelection}
                  rowClassName={(row) => hasNationEdit(state, Number(row[10])) ? "bg-amber-100/40" : undefined}
                  renderRowDetails={({ row }) => {
                    const nationId = Number(row.id);
                    const nation = nationRows.find((candidate) => candidate.nationId === nationId);
                    if (!nation) {
                      return <div className="text-sm text-muted-foreground">Nation details are unavailable.</div>;
                    }

                    return (
                      <NationEditDetails
                        nation={nation}
                        lookup={lookupByNationId.get(nationId)}
                        state={state}
                        onEditField={setNationEditField}
                        onUnitField={setNationUnitField}
                        onClear={clearNationEdit}
                      />
                    );
                  }}
                  setColumns={nationTable.setColumns}
                  setSort={nationTable.setSort}
                />
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="assignments" className="mt-3">
          <Card className="shadow-sm shadow-stone-950/5">
            <CardHeader>
              <CardTitle>Planned Wars</CardTitle>
              <CardDescription>The response collapses user-pinned and planner-generated declarations into the same assignments surface.</CardDescription>
            </CardHeader>
            <CardContent>
              {assignments.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-border/70 bg-muted/20 px-4 py-6 text-sm text-muted-foreground">
                  No assignments in the active result yet.
                </div>
              ) : (
                <DataTable
                  table={assignmentTable.tableRef as React.RefObject<DataTableHandle | null>}
                  model={assignmentTable.model}
                  sort={assignmentTable.sort}
                  tableHeight="22rem"
                  searchSet={EMPTY_SEARCH_SET}
                  renderRowDetails={({ row }) => {
                    const pair = String(row.id).split(":");
                    const declarerNationId = Number(pair[0]);
                    const targetNationId = Number(pair[1]);
                    const assignment = assignments.find((candidate) => candidate.declarerNationId === declarerNationId && candidate.targetNationId === targetNationId);
                    if (!assignment) {
                      return <div className="text-sm text-muted-foreground">Assignment details are unavailable.</div>;
                    }

                    return (
                      <div className="grid gap-3 md:grid-cols-3">
                        <div className="rounded-2xl border border-border/70 bg-muted/20 p-3 text-sm text-foreground/85">
                          <div className="text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">Pair</div>
                          <div className="mt-2">{formatNationLabel(assignment.declarerNationId, lookupByNationId)} -&gt; {formatNationLabel(assignment.targetNationId, lookupByNationId)}</div>
                        </div>
                        <div className="rounded-2xl border border-border/70 bg-muted/20 p-3 text-sm text-foreground/85">
                          <div className="text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">War Type</div>
                          <div className="mt-2">{labelFromOrdinal(WAR_TYPE_LABELS, assignment.warTypeOrdinal, `Type ${assignment.warTypeOrdinal}`)}</div>
                        </div>
                        <div className="rounded-2xl border border-border/70 bg-muted/20 p-3 text-sm text-foreground/85">
                          <div className="text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">Source</div>
                          <div className="mt-2">{labelFromOrdinal(BLITZ_ASSIGNED_SOURCE_LABELS, assignment.sourceOrdinal, `Source ${assignment.sourceOrdinal}`)}</div>
                        </div>
                      </div>
                    );
                  }}
                  setColumns={assignmentTable.setColumns}
                  setSort={assignmentTable.setSort}
                />
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="existing" className="mt-3">
          <Card className="shadow-sm shadow-stone-950/5">
            <CardHeader>
              <CardTitle>Existing Wars</CardTitle>
              <CardDescription>These rows are context only. They remain separate from planner-created or user-created draft declarations.</CardDescription>
            </CardHeader>
            <CardContent>
              {existingWars.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-border/70 bg-muted/20 px-4 py-6 text-sm text-muted-foreground">
                  No existing wars returned for the active result.
                </div>
              ) : (
                <DataTable
                  table={existingWarTable.tableRef as React.RefObject<DataTableHandle | null>}
                  model={existingWarTable.model}
                  sort={existingWarTable.sort}
                  tableHeight="22rem"
                  searchSet={EMPTY_SEARCH_SET}
                  renderRowDetails={({ row }) => {
                    const warId = Number(row.id);
                    const war = existingWars.find((candidate) => candidate.warId === warId);
                    if (!war) {
                      return <div className="text-sm text-muted-foreground">War details are unavailable.</div>;
                    }

                    return (
                      <div className="grid gap-3 md:grid-cols-3">
                        <div className="rounded-2xl border border-border/70 bg-muted/20 p-3 text-sm text-foreground/85">
                          <div className="text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">War</div>
                          <div className="mt-2">#{war.warId}</div>
                          <div>{formatNationLabel(war.attackerNationId, lookupByNationId)} -&gt; {formatNationLabel(war.defenderNationId, lookupByNationId)}</div>
                        </div>
                        <div className="rounded-2xl border border-border/70 bg-muted/20 p-3 text-sm text-foreground/85">
                          <div className="text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">State</div>
                          <div className="mt-2">Status: {labelFromOrdinal(WAR_STATUS_LABELS, war.warStatusOrdinal, `Status ${war.warStatusOrdinal}`)}</div>
                          <div>Turns left: {war.turnsLeft}</div>
                        </div>
                        <div className="rounded-2xl border border-border/70 bg-muted/20 p-3 text-sm text-foreground/85">
                          <div className="text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">Combat</div>
                          <div className="mt-2">MAP: {war.attackerMap}/{war.defenderMap}</div>
                          <div>Resistance: {war.attackerResistance}/{war.defenderResistance}</div>
                        </div>
                      </div>
                    );
                  }}
                  setColumns={existingWarTable.setColumns}
                  setSort={existingWarTable.setSort}
                />
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="warnings" className="mt-3">
          <WarningPanel warnings={activeResponse?.warnings ?? []} diagnostics={activeResponse?.diagnostics ?? []} lookupByNationId={lookupByNationId} />
        </TabsContent>

        <TabsContent value="replay" className="mt-3">
          <ReplayPanel frames={replayFrames} selectedFrameIndex={state.selectedReplayFrameIndex} onSelectFrame={(index) => dispatch({ type: "set-selected-replay-frame", value: index })} />
        </TabsContent>

        <TabsContent value="tsv" className="mt-3">
          <Card className="shadow-sm shadow-stone-950/5">
            <CardHeader>
              <CardTitle>Blitz Sheet TSV</CardTitle>
              <CardDescription>The exporter keeps the defender-row att1..att3 contract and falls back gracefully if lookup hydration is unavailable.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <CopyToClipboard text="Copy TSV" copy={tsvText} />
                <Badge variant="outline">Rows: {Math.max(0, tsvText.split("\n").length - 1)}</Badge>
                <Badge variant="outline">Assignments: {assignments.length}</Badge>
              </div>
              <CopyToClipboardTextArea text={tsvText} className="block max-h-96 overflow-auto whitespace-pre-wrap" />
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
