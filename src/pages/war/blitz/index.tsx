import React, { useCallback, useEffect, useMemo, useReducer, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";

import ArgInput from "@/components/cmd/ArgInput";
import { useDialog } from "@/components/layout/DialogContext";
import Badge from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CompactSegmentedControl } from "@/components/ui/compact-segmented-control";
import CopyToClipboard from "@/components/ui/copytoclipboard";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { TABLE } from "@/lib/endpoints";
import type { JSONValue } from "@/lib/internaltypes";
import { bulkQueryOptions } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { COMMANDS } from "@/lib/commands";
import type { ConfigColumns, TableRowSelection } from "@/pages/custom_table/DataTable";
import type { TableRowId } from "@/pages/custom_table/grid/types";
import { InMemoryDataTable } from "@/pages/custom_table/InMemoryDataTable";
import { CM, getTypeBreakdown } from "@/utils/Command";

import {
  ACTIVE_OVERRIDE_OPTION_LABELS,
  BLITZPLAN,
  BLITZ_REBUY_MODE_LABELS,
  BLITZ_SIDE_MODE_LABELS,
  EDITABLE_MILITARY_UNIT_ORDINALS,
  MILITARY_UNIT_LABELS,
  WARS_BETWEEN,
  WAR_POLICY_LABELS,
  WAR_TYPE_LABELS,
  createBlitzNationLookupArgs,
  createBlitzExistingWarsArgs,
  createBlitzInitialNationTableArgs,
  labelFromOrdinal,
  parseBlitzExistingWarsTable,
  parseBlitzInitialNationTable,
  parseBlitzNationLookupTable,
  type BlitzAssignedWar,
  type BlitzExistingWar,
  type BlitzNationLookupRow,
  type BlitzNationReplayState,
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
  getLegalManualWarTargetIds,
  type BlitzForceActiveValue,
  type BlitzManualWarDraft,
  type BlitzPlannerState,
} from "./blitzState";

const EMPTY_NATION_ROWS: BlitzNationRow[] = [];
const LIGHT_INPUT_CLASS = "border-border/70 bg-background text-sm";
const NATION_URL_BASE = "https://politicsandwar.com/nation/id=";
const PROJECT_OPTIONS = COMMANDS.options.Project?.options ?? [];
const RESEARCH_OPTIONS = COMMANDS.options.Research?.options ?? [];
const UNIT_BADGE_CLASSES = [
  "border-emerald-500/20 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  "border-orange-500/20 bg-orange-500/10 text-orange-700 dark:text-orange-300",
  "border-sky-500/20 bg-sky-500/10 text-sky-700 dark:text-sky-300",
] as const;

function hasNationEdit(state: BlitzPlannerState, nationId: number): boolean {
  const edit = state.nationEditsById[nationId];
  if (!edit) {
    return false;
  }

  return edit.forceActive !== "AUTO"
    || edit.policyOrdinal.trim() !== ""
    || edit.avgInfraCents.trim() !== ""
    || edit.resetHour.trim() !== ""
    || edit.projectBitsSet !== 0
    || edit.researchBitsSet !== 0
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

function FieldShell({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">{label}</Label>
      {children}
    </div>
  );
}

function toNationIdListLabel(ids: readonly number[], lookupByNationId: Map<number, BlitzNationLookupRow>): string {
  if (ids.length === 0) {
    return "";
  }

  return ids.map((id) => formatNationLabel(id, lookupByNationId)).join(", ");
}

function buildAssignmentLookup(
  assignments: readonly BlitzAssignedWar[],
  side: "attackers" | "defenders",
): Map<number, number[]> {
  const result = new Map<number, number[]>();
  assignments.forEach((assignment) => {
    const sourceId = side === "attackers" ? assignment.declarerNationId : assignment.targetNationId;
    const pairedId = side === "attackers" ? assignment.targetNationId : assignment.declarerNationId;
    const bucket = result.get(sourceId) ?? [];
    bucket.push(pairedId);
    result.set(sourceId, bucket);
  });
  return result;
}

function buildExistingWarLookup(
  existingWars: readonly BlitzExistingWar[],
  side: "attackers" | "defenders",
): Map<number, BlitzExistingWar[]> {
  const result = new Map<number, BlitzExistingWar[]>();
  existingWars.forEach((war) => {
    const sourceId = side === "attackers" ? war.attackerNationId : war.defenderNationId;
    const bucket = result.get(sourceId) ?? [];
    bucket.push(war);
    result.set(sourceId, bucket);
  });
  return result;
}

function unitPercent(units: readonly number[], caps: readonly number[], ordinal: number): number {
  const cap = caps[ordinal] ?? 0;
  if (!Number.isFinite(cap) || cap <= 0) {
    return 0;
  }

  return Math.max(0, Math.min(100, Math.round(((units[ordinal] ?? 0) / cap) * 100)));
}

function militaryStrength(units: readonly number[]): number {
  return Math.round(((units[0] ?? 0) / 1000) + ((units[1] ?? 0) * 40) + ((units[2] ?? 0) * 100));
}

function unitPercentCell(value: JSONValue, toneIndex: number) {
  const numericValue = Number(value);
  const text = Number.isFinite(numericValue) ? `${numericValue}%` : "0%";
  return {
    view: {
      kind: "custom" as const,
      rendererKey: "blitz-unit-percent",
      props: {
        text,
        value: Number.isFinite(numericValue) ? numericValue : 0,
        toneIndex,
      },
    },
    sortValue: Number.isFinite(numericValue) ? numericValue : 0,
    exportText: text,
    filterText: text,
  };
}

function createNationTableData(options: {
  rows: readonly BlitzNationRow[];
  state: BlitzPlannerState;
  lookupByNationId: Map<number, BlitzNationLookupRow>;
  assignmentsByNationId: Map<number, number[]>;
  existingWarsByNationId: Map<number, BlitzExistingWar[]>;
  traceByNationId: Map<number, BlitzNationReplayState>;
}): JSONValue[][] {
  return options.rows.map((nation) => {
    const trace = options.traceByNationId.get(nation.nationId);
    const units = trace?.unitsByMilitaryUnitOrdinal ?? nation.unitsByMilitaryUnitOrdinal;
    const edit = options.state.nationEditsById[nation.nationId];
    const infra = trace?.cityInfra.length
      ? trace.cityInfra.reduce((total, value) => total + value, 0) / trace.cityInfra.length
      : nation.avgInfraCents / 100;
    const missiles = units[5] ?? 0;
    const nukes = units[6] ?? 0;
    const existingOpponentIds = (options.existingWarsByNationId.get(nation.nationId) ?? [])
      .map((war) => war.attackerNationId === nation.nationId ? war.defenderNationId : war.attackerNationId);
    const opponentIds = Array.from(new Set([
      ...existingOpponentIds,
      ...(options.assignmentsByNationId.get(nation.nationId) ?? []),
    ]));

    return [
      formatNationLabel(nation.nationId, options.lookupByNationId),
      nation.cities,
      formatDecimal(infra),
      unitPercent(units, nation.unitCapsByMilitaryUnitOrdinal, 0),
      unitPercent(units, nation.unitCapsByMilitaryUnitOrdinal, 1),
      unitPercent(units, nation.unitCapsByMilitaryUnitOrdinal, 2),
      `${missiles}|${nukes}`,
      `${nation.freeOffensiveSlots}/${nation.maxOffensiveSlots}`,
      nation.freeDefensiveSlots,
      nation.nationId,
      nation.activityBp,
      militaryStrength(units),
      Boolean(edit?.forceActive && edit.forceActive !== "AUTO"),
      Boolean(edit?.avgInfraCents.trim()),
      Boolean(edit && Object.values(edit.unitCounts).some((value) => value?.trim())),
      Boolean(edit?.projectBitsSet || edit?.researchBitsSet),
      toNationIdListLabel(opponentIds, options.lookupByNationId),
    ];
  });
}

const NATION_COLUMNS: ConfigColumns[] = [
  {
    title: "Nation",
    index: 0,
    sortable: true,
    draggable: true,
    width: 160,
    customCellRenderers: {
      "blitz-nation-link": (props) => {
        const nationId = Number(props.nationId);
        const edited = Boolean(props.activityEdited || props.infraEdited || props.militaryEdited || props.techEdited);
        const titleParts = [
          props.activityEdited ? "activity override" : "",
          props.infraEdited ? "infra override" : "",
          props.militaryEdited ? "military override" : "",
          props.techEdited ? "project/research override" : "",
        ].filter(Boolean);
        const opponents = String(props.opponents ?? "");
        const title = [titleParts.join(", "), opponents ? `Fighting: ${opponents}` : ""].filter(Boolean).join("\n");
        return (
          <a
            href={`${NATION_URL_BASE}${nationId}`}
            target="_blank"
            rel="noreferrer"
            className="font-medium text-primary underline-offset-2 hover:underline"
            title={title || undefined}
          >
            {String(props.label)}{edited ? <span aria-label={titleParts.join(", ")}> *</span> : null}
          </a>
        );
      },
      "blitz-unit-percent": (props) => {
        const toneIndex = Math.max(0, Math.min(UNIT_BADGE_CLASSES.length - 1, Number(props.toneIndex)));
        return (
          <span className={cn("inline-flex min-w-11 justify-center rounded-sm border px-1.5 py-0.5 text-[11px] font-semibold", UNIT_BADGE_CLASSES[toneIndex])}>
            {String(props.text)}
          </span>
        );
      },
    },
    cell: (value, context) => ({
      view: {
        kind: "custom",
        rendererKey: "blitz-nation-link",
        props: {
          label: String(value),
          nationId: Number(context.row[8]),
          activityEdited: Boolean(context.row[11]),
          infraEdited: Boolean(context.row[12]),
          militaryEdited: Boolean(context.row[13]),
          techEdited: Boolean(context.row[14]),
          opponents: String(context.row[15] ?? ""),
        },
      },
      sortValue: String(value),
      filterText: String(value),
      exportText: String(value),
    }),
  },
  { title: "🏙️", index: 1, sortable: true, draggable: true, type: "number", width: 56, headerCellClassName: "text-center", cellClassName: "text-center" },
  { title: "🏗️", index: 2, sortable: true, draggable: true, width: 70, headerCellClassName: "text-center", cellClassName: "text-center" },
  { title: "🪖", index: 3, sortable: true, draggable: true, type: "number", width: 64, headerCellClassName: "text-center", cellClassName: "text-center", cell: (value) => unitPercentCell(value, 0) },
  { title: "⚙️", index: 4, sortable: true, draggable: true, type: "number", width: 64, headerCellClassName: "text-center", cellClassName: "text-center", cell: (value) => unitPercentCell(value, 1) },
  { title: "✈️", index: 5, sortable: true, draggable: true, type: "number", width: 64, headerCellClassName: "text-center", cellClassName: "text-center", cell: (value) => unitPercentCell(value, 2) },
  { title: "🚀|☢️", index: 6, sortable: true, draggable: true, width: 72, headerCellClassName: "text-center", cellClassName: "text-center" },
  { title: "⚔️|🛡️", index: 7, sortable: true, draggable: true, width: 72, headerCellClassName: "text-center", cellClassName: "text-center" },
];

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
      <div className="space-y-3 rounded-md border border-border/70 bg-background/70 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className="text-sm font-semibold text-foreground">{lookup?.nationName ?? `Nation ${nation.nationId}`}</div>
          <Badge variant="outline">{lookup?.allianceName ?? `Alliance ${nation.allianceId}`}</Badge>
          {hasNationEdit(state, nation.nationId) ? <Badge className="bg-amber-500/15 text-amber-700">Edited</Badge> : null}
        </div>

        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          <FieldShell label="Force Active">
            <select className={cn("h-8 w-full rounded-md border px-2", LIGHT_INPUT_CLASS)} value={edit?.forceActive ?? "AUTO"} onChange={(event) => onEditField(nation.nationId, "forceActive", event.target.value)}>
              <option value="AUTO">{ACTIVE_OVERRIDE_OPTION_LABELS[2]}</option>
              <option value="TRUE">{ACTIVE_OVERRIDE_OPTION_LABELS[0]}</option>
              <option value="FALSE">{ACTIVE_OVERRIDE_OPTION_LABELS[1]}</option>
            </select>
          </FieldShell>
          <FieldShell label="War Policy">
            <select className={cn("h-8 w-full rounded-md border px-2", LIGHT_INPUT_CLASS)} value={edit?.policyOrdinal ?? ""} onChange={(event) => onEditField(nation.nationId, "policyOrdinal", event.target.value)}>
              <option value="">Live policy</option>
              {WAR_POLICY_LABELS.map((label, index) => <option key={label} value={String(index)}>{label}</option>)}
            </select>
          </FieldShell>
          <FieldShell label="Avg Infra Cents">
            <Input className={LIGHT_INPUT_CLASS} value={edit?.avgInfraCents ?? ""} placeholder={String(nation.avgInfraCents)} onChange={(event) => onEditField(nation.nationId, "avgInfraCents", event.target.value)} />
          </FieldShell>
          <FieldShell label="Reset Hour">
            <Input className={LIGHT_INPUT_CLASS} value={edit?.resetHour ?? ""} placeholder="Optional" onChange={(event) => onEditField(nation.nationId, "resetHour", event.target.value)} />
          </FieldShell>
        </div>

        <div className="grid gap-3 xl:grid-cols-2">
          <div className="rounded-md border border-border/60 bg-muted/20 p-3">
            <div className="mb-2 text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">Unit Counts</div>
            <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
              {EDITABLE_MILITARY_UNIT_ORDINALS.map((ordinal) => (
                <label key={`unit-${ordinal}`} className="space-y-1">
                  <span className="text-xs text-muted-foreground">{MILITARY_UNIT_LABELS[ordinal]}</span>
                  <Input className={LIGHT_INPUT_CLASS} value={edit?.unitCounts[ordinal] ?? ""} placeholder={String(nation.unitsByMilitaryUnitOrdinal[ordinal] ?? 0)} onChange={(event) => onUnitField(nation.nationId, "unitCounts", ordinal, event.target.value)} />
                </label>
              ))}
            </div>
          </div>
          <div className="rounded-md border border-border/60 bg-muted/20 p-3">
            <div className="mb-2 text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">Units Bought Today</div>
            <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
              {EDITABLE_MILITARY_UNIT_ORDINALS.map((ordinal) => (
                <label key={`bought-${ordinal}`} className="space-y-1">
                  <span className="text-xs text-muted-foreground">{MILITARY_UNIT_LABELS[ordinal]}</span>
                  <Input className={LIGHT_INPUT_CLASS} value={edit?.unitsBoughtToday[ordinal] ?? ""} placeholder={String(nation.unitsBoughtTodayByMilitaryUnitOrdinal[ordinal] ?? 0)} onChange={(event) => onUnitField(nation.nationId, "unitsBoughtToday", ordinal, event.target.value)} />
                </label>
              ))}
            </div>
          </div>
        </div>

        <Button variant="outline" size="sm" onClick={() => onClear(nation.nationId)}>Clear Edit</Button>
      </div>

      <div className="grid gap-3 rounded-md border border-border/70 bg-background/70 p-4">
        <div className="text-sm text-foreground/85">
          <div>Activity: {formatActivityBp(nation.activityBp)}</div>
          <div>Free off slots: {nation.freeOffensiveSlots}/{nation.maxOffensiveSlots}</div>
          <div>Free def slots: {nation.freeDefensiveSlots}</div>
          <div>Inactive: {lookup?.inactiveText || formatInactiveMinutes(nation.inactiveMinutes)}</div>
          <div>Beige turns: {nation.beigeTurns}</div>
          <div>VM turns: {nation.vmTurns}</div>
          <div>Policy: {labelFromOrdinal(WAR_POLICY_LABELS, nation.policyOrdinal, `Policy ${nation.policyOrdinal}`)}</div>
        </div>
      </div>
    </div>
  );
}

function ManualDeclarationInline({
  side,
  nation,
  oppositeRows,
  legalEdges,
  manualWars,
  lookupByNationId,
  onAdd,
  onRemove,
}: {
  side: "attackers" | "defenders";
  nation: BlitzNationRow;
  oppositeRows: readonly BlitzNationRow[];
  legalEdges: BlitzPlanResponse["legalEdges"];
  manualWars: readonly BlitzManualWarDraft[];
  lookupByNationId: Map<number, BlitzNationLookupRow>;
  onAdd: (draft: Partial<Omit<BlitzManualWarDraft, "id">>) => void;
  onRemove: (id: string) => void;
}) {
  const [selectedNationId, setSelectedNationId] = useState("");
  const [warTypeOrdinal, setWarTypeOrdinal] = useState(1);
  const fixedDeclarerId = side === "attackers" ? nation.nationId : null;
  const fixedTargetId = side === "defenders" ? nation.nationId : null;
  const selectableRows = useMemo(() => {
    if (legalEdges.length === 0) {
      return oppositeRows;
    }
    if (fixedDeclarerId) {
      const legalSet = new Set(getLegalManualWarTargetIds(legalEdges, fixedDeclarerId));
      return oppositeRows.filter((row) => legalSet.has(row.nationId));
    }
    if (fixedTargetId) {
      return oppositeRows.filter((row) => getLegalManualWarTargetIds(legalEdges, row.nationId).includes(fixedTargetId));
    }
    return oppositeRows;
  }, [fixedDeclarerId, fixedTargetId, legalEdges, oppositeRows]);
  const rowManualWars = manualWars.filter((war) => side === "attackers"
    ? Number(war.declarerNationId) === nation.nationId
    : Number(war.targetNationId) === nation.nationId);

  const addDeclaration = useCallback(() => {
    const selectedId = Number(selectedNationId);
    if (!Number.isFinite(selectedId) || selectedId <= 0) {
      return;
    }

    onAdd({
      declarerNationId: String(fixedDeclarerId ?? selectedId),
      targetNationId: String(fixedTargetId ?? selectedId),
      warTypeOrdinal,
      userPinned: true,
    });
  }, [fixedDeclarerId, fixedTargetId, onAdd, selectedNationId, warTypeOrdinal]);

  return (
    <div className="space-y-3 rounded-md border border-border/70 bg-muted/20 p-3">
      <div className="flex flex-wrap items-end gap-2">
        <FieldShell label={side === "attackers" ? "Target" : "Attacker"}>
          <select className={cn("h-8 min-w-56 rounded-md border px-2", LIGHT_INPUT_CLASS)} value={selectedNationId} onChange={(event) => setSelectedNationId(event.target.value)}>
            <option value="">{selectableRows.length === 0 ? "No legal rows" : "Select nation"}</option>
            {selectableRows.map((row) => (
              <option key={row.nationId} value={String(row.nationId)}>
                {formatNationLabel(row.nationId, lookupByNationId)} #{row.nationId}
              </option>
            ))}
          </select>
        </FieldShell>
        <FieldShell label="War Type">
          <select className={cn("h-8 rounded-md border px-2", LIGHT_INPUT_CLASS)} value={String(warTypeOrdinal)} onChange={(event) => setWarTypeOrdinal(Number(event.target.value))}>
            {WAR_TYPE_LABELS.map((label, index) => <option key={label} value={String(index)}>{label}</option>)}
          </select>
        </FieldShell>
        <Button size="sm" onClick={addDeclaration} disabled={!selectedNationId}>Add Declaration</Button>
      </div>

      {rowManualWars.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {rowManualWars.map((war) => {
            const pairedId = side === "attackers" ? Number(war.targetNationId) : Number(war.declarerNationId);
            return (
              <Badge key={war.id} variant="outline" className="gap-2">
                {formatNationLabel(pairedId, lookupByNationId)}
                <button type="button" className="text-muted-foreground hover:text-foreground" onClick={() => onRemove(war.id)}>x</button>
              </Badge>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

function NationReadOnlyDetails({
  nation,
  lookup,
  side,
  assignmentsByNationId,
  existingWarsByNationId,
  manualWars,
  lookupByNationId,
  onRemoveManualWar,
}: {
  nation: BlitzNationRow;
  lookup: BlitzNationLookupRow | undefined;
  side: "attackers" | "defenders";
  assignmentsByNationId: Map<number, number[]>;
  existingWarsByNationId: Map<number, BlitzExistingWar[]>;
  manualWars: readonly BlitzManualWarDraft[];
  lookupByNationId: Map<number, BlitzNationLookupRow>;
  onRemoveManualWar: (id: string) => void;
}) {
  const existingWars = existingWarsByNationId.get(nation.nationId) ?? [];
  const assignedIds = assignmentsByNationId.get(nation.nationId) ?? [];
  const rowManualWars = manualWars.filter((war) => side === "attackers"
    ? Number(war.declarerNationId) === nation.nationId
    : Number(war.targetNationId) === nation.nationId);

  return (
    <div className="grid gap-3 md:grid-cols-3">
      <div className="rounded-md border border-border/70 bg-background/80 p-3 text-sm text-foreground/85">
        <div className="font-semibold text-foreground">{lookup?.nationName ?? `Nation ${nation.nationId}`}</div>
        <div>{lookup?.allianceName ?? formatAllianceLabel(nation.allianceId, lookupByNationId, nation.nationId)}</div>
        <div>Activity: {lookup?.weeklyActivityText || formatActivityBp(nation.activityBp)}</div>
        <div>Inactive: {lookup?.inactiveText || formatInactiveMinutes(nation.inactiveMinutes)}</div>
        <div>Policy: {labelFromOrdinal(WAR_POLICY_LABELS, nation.policyOrdinal, `Policy ${nation.policyOrdinal}`)}</div>
      </div>
      <div className="rounded-md border border-border/70 bg-background/80 p-3 text-sm text-foreground/85">
        <div className="font-semibold text-foreground">Active wars</div>
        {existingWars.length === 0 ? <div className="text-muted-foreground">None</div> : (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {existingWars.map((war) => {
              const pairedId = side === "attackers" ? war.defenderNationId : war.attackerNationId;
              return <Badge key={war.warId} variant="outline">#{war.warId} {formatNationLabel(pairedId, lookupByNationId)}</Badge>;
            })}
          </div>
        )}
      </div>
      <div className="rounded-md border border-border/70 bg-background/80 p-3 text-sm text-foreground/85">
        <div className="font-semibold text-foreground">Assignments</div>
        {assignedIds.length > 0 ? (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {assignedIds.map((nationId) => <Badge key={nationId} variant="outline">{formatNationLabel(nationId, lookupByNationId)}</Badge>)}
          </div>
        ) : null}
        {rowManualWars.length > 0 ? (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {rowManualWars.map((war) => {
              const pairedId = side === "attackers" ? Number(war.targetNationId) : Number(war.declarerNationId);
              return (
                <Badge key={war.id} variant="outline" className="gap-2">
                  {formatNationLabel(pairedId, lookupByNationId)}
                  <button type="button" className="text-muted-foreground hover:text-foreground" onClick={() => onRemoveManualWar(war.id)}>x</button>
                </Badge>
              );
            })}
          </div>
        ) : null}
        {assignedIds.length === 0 && rowManualWars.length === 0 ? <div className="text-muted-foreground">None</div> : null}
      </div>
    </div>
  );
}

function NationTableSection({
  title,
  side,
  rows,
  state,
  lookupByNationId,
  assignmentsByNationId,
  existingWarsByNationId,
  traceByNationId,
  selectedNationIds,
  onSelectedNationIdsChange,
  onRemoveManualWar,
  expandedRowIds,
  onExpandedRowIdsChange,
}: {
  title: string;
  side: "attackers" | "defenders";
  rows: readonly BlitzNationRow[];
  state: BlitzPlannerState;
  lookupByNationId: Map<number, BlitzNationLookupRow>;
  assignmentsByNationId: Map<number, number[]>;
  existingWarsByNationId: Map<number, BlitzExistingWar[]>;
  traceByNationId: Map<number, BlitzNationReplayState>;
  selectedNationIds: ReadonlySet<number>;
  onSelectedNationIdsChange: (ids: Set<TableRowId>) => void;
  onRemoveManualWar: (id: string) => void;
  expandedRowIds: readonly TableRowId[];
  onExpandedRowIdsChange: (ids: TableRowId[]) => void;
}) {
  const tableData = useMemo(() => createNationTableData({
    rows,
    state,
    lookupByNationId,
    assignmentsByNationId,
    existingWarsByNationId,
    traceByNationId,
  }), [assignmentsByNationId, existingWarsByNationId, lookupByNationId, rows, state, traceByNationId]);
  const rowSelection = useMemo<TableRowSelection>(() => ({
    selectedIds: selectedNationIds,
    onSelectedIdsChange: onSelectedNationIdsChange,
    selectedRowClassName: "bg-orange-100/55",
    showRowNumber: false,
  }), [onSelectedNationIdsChange, selectedNationIds]);

  return (
    <section className="min-w-0 space-y-2">
      <h2 className="text-base font-semibold">{title}</h2>
      {rows.length === 0 ? (
        <div className="border border-dashed border-border/70 px-3 py-4 text-sm text-muted-foreground">No rows.</div>
      ) : (
        <InMemoryDataTable
          columnsInfo={NATION_COLUMNS}
          data={tableData}
          getRowId={(row) => Number(row[8])}
          rowSelection={rowSelection}
          showExports
          expandedRowIds={expandedRowIds}
          onExpandedRowIdsChange={onExpandedRowIdsChange}
          rowClassName={(row) => {
            const nationId = Number(row[8]);
            const activityBp = Number(row[9]);
            const activityClass = activityBp >= 7000 ? "bg-emerald-50/70 dark:bg-emerald-950/20" : activityBp <= 2500 ? "bg-stone-50/80 dark:bg-stone-950/20" : undefined;
            return cn(activityClass, hasNationEdit(state, nationId) ? "shadow-[inset_3px_0_0_rgb(245_158_11)]" : undefined);
          }}
          renderRowDetails={({ row }) => {
            const nationId = Number(row.id);
            const nation = rows.find((candidate) => candidate.nationId === nationId);
            if (!nation) {
              return <div className="text-sm text-muted-foreground">Nation details are unavailable.</div>;
            }

            return (
              <NationReadOnlyDetails
                nation={nation}
                lookup={lookupByNationId.get(nationId)}
                side={side}
                assignmentsByNationId={assignmentsByNationId}
                existingWarsByNationId={existingWarsByNationId}
                manualWars={state.manualWars}
                lookupByNationId={lookupByNationId}
                onRemoveManualWar={onRemoveManualWar}
              />
            );
          }}
        />
      )}
    </section>
  );
}

function WarningDisclosure({
  warnings,
  diagnostics,
  lookupByNationId,
}: {
  warnings: BlitzWarning[];
  diagnostics: PlannerDiagnostic[];
  lookupByNationId: Map<number, BlitzNationLookupRow>;
}) {
  const count = warnings.length + diagnostics.length;

  return (
    <details className="rounded-md border border-border/70 bg-background p-4">
      <summary className="cursor-pointer text-sm font-semibold">Warnings ({count})</summary>
      <div className="mt-3 space-y-2">
        {count === 0 ? (
          <div className="text-sm text-muted-foreground">None.</div>
        ) : (
          <>
            {warnings.map((warning, index) => (
              <div key={`${warning.code}-${index}`} className="rounded-md border border-amber-300/25 bg-amber-50/70 px-4 py-3 text-sm text-stone-800">
                <div className="font-semibold text-stone-900">{warning.code}</div>
                <div className="mt-1 text-stone-700">{warning.detail}</div>
                <div className="mt-2 flex flex-wrap gap-2 text-xs text-stone-600">
                  {warning.attackerNationId > 0 ? <span>Attacker: {formatNationLabel(warning.attackerNationId, lookupByNationId)}</span> : null}
                  {warning.defenderNationId > 0 ? <span>Defender: {formatNationLabel(warning.defenderNationId, lookupByNationId)}</span> : null}
                  {warning.warId > 0 ? <span>War #{warning.warId}</span> : null}
                </div>
              </div>
            ))}
            {diagnostics.map((diagnostic, index) => (
              <div key={`${diagnostic.code}-${index}`} className="rounded-md border border-sky-300/25 bg-sky-50/70 px-4 py-3 text-sm text-stone-800">
                <div className="font-semibold text-stone-900">{diagnostic.code}</div>
                <div className="mt-1 text-stone-700">{diagnostic.severity}</div>
                <div className="mt-2 flex flex-wrap gap-2 text-xs text-stone-600">
                  {diagnostic.nationId > 0 ? <span>{diagnostic.nationRole}: {formatNationLabel(diagnostic.nationId, lookupByNationId)}</span> : null}
                </div>
              </div>
            ))}
          </>
        )}
      </div>
    </details>
  );
}

function getSideRows(activeResponse: BlitzPlanResponse | null, side: "attackers" | "defenders"): BlitzNationRow[] {
  if (!activeResponse) {
    return EMPTY_NATION_ROWS;
  }

  const sideIds = new Set(side === "attackers" ? activeResponse.attackerNationIds : activeResponse.defenderNationIds);
  return activeResponse.nations.filter((nation) => sideIds.has(nation.nationId));
}

function normalizeSelectedIds(ids: Set<TableRowId>): Set<number> {
  return new Set(Array.from(ids)
    .map((id) => Number(id))
    .filter((id) => Number.isFinite(id) && id > 0));
}

function toClampedTurns(value: string): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 1) {
    return 6;
  }

  return Math.min(12, Math.max(1, Math.trunc(parsed)));
}

function mergeLookupMaps(...maps: Map<number, BlitzNationLookupRow>[]): Map<number, BlitzNationLookupRow> {
  const merged = new Map<number, BlitzNationLookupRow>();
  maps.forEach((map) => {
    map.forEach((value, key) => merged.set(key, value));
  });
  return merged;
}

function parseOptionBitMask(value: string, options: readonly string[]): number {
  const optionIndexByName = new Map(options.map((option, index) => [option.toLowerCase(), index]));
  return value
    .split(/[,\n]/)
    .map((token) => token.trim().split(/[:=]/)[0]?.trim().toLowerCase() ?? "")
    .filter(Boolean)
    .reduce((mask, token) => {
      const index = optionIndexByName.get(token);
      return index == null || index >= 31 ? mask : (mask | (1 << index));
    }, 0);
}

function parseNationIdTable(table: { cells?: unknown[][] } | null | undefined): number[] {
  const rows = Array.isArray(table?.cells) ? table.cells.slice(1) : [];
  return rows.flatMap((row) => {
    const id = Number(Array.isArray(row) ? row[0] : NaN);
    return Number.isFinite(id) && id > 0 ? [Math.trunc(id)] : [];
  });
}

function selectedSideIds(selectedNationIds: ReadonlySet<number>, rows: readonly BlitzNationRow[]): number[] {
  return rows.map((row) => row.nationId).filter((nationId) => selectedNationIds.has(nationId));
}

function createInitialTablesResponse(options: {
  state: BlitzPlannerState;
  attackerRows: BlitzNationRow[];
  defenderRows: BlitzNationRow[];
  existingWars: BlitzExistingWar[];
}): BlitzPlanResponse {
  const nationById = new Map<number, BlitzNationRow>();
  [...options.attackerRows, ...options.defenderRows].forEach((nation) => nationById.set(nation.nationId, nation));

  return {
    currentTurn: 0,
    horizonTurns: toClampedTurns(options.state.horizonTurns),
    attackerNationIds: options.attackerRows.map((nation) => nation.nationId),
    defenderNationIds: options.defenderRows.map((nation) => nation.nationId),
    nations: Array.from(nationById.values()).sort((left, right) => left.nationId - right.nationId),
    existingWars: options.existingWars,
    legalEdges: [],
    assignments: [],
    warnings: [],
    diagnostics: [],
    objective: null,
    trace: null,
  };
}

export default function BlitzPlannerPage() {
  const [state, dispatch] = useReducer(blitzPlannerReducer, undefined, createInitialBlitzPlannerState);
  const queryClient = useQueryClient();
  const { showDialog } = useDialog();
  const [lookupByNationId, setLookupByNationId] = useState<Map<number, BlitzNationLookupRow>>(new Map());
  const [lookupStatus, setLookupStatus] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [selectedNationIds, setSelectedNationIds] = useState<Set<number>>(new Set());
  const [rowMatchQuery, setRowMatchQuery] = useState("");
  const [initialStageOpen, setInitialStageOpen] = useState(true);
  const [manualWarDirection, setManualWarDirection] = useState<"offensive" | "defensive">("offensive");
  const [bulkForceActive, setBulkForceActive] = useState<BlitzForceActiveValue>("AUTO");
  const [bulkAvgInfra, setBulkAvgInfra] = useState("");
  const [bulkResetHour, setBulkResetHour] = useState("");
  const [bulkProjects, setBulkProjects] = useState("");
  const [bulkResearch, setBulkResearch] = useState("");
  const [expandedNationIds, setExpandedNationIds] = useState<TableRowId[]>([]);
  const [requestStatus, setRequestStatus] = useState<"idle" | "loading-tables" | "running">("idle");
  const [requestError, setRequestError] = useState<string | null>(null);
  const [traceFrameIndex, setTraceFrameIndex] = useState(0);

  const nationSetBreakdown = useMemo(() => getTypeBreakdown(CM, "Set<DBNation>"), []);
  const projectSetBreakdown = useMemo(() => getTypeBreakdown(CM, "Set<Project>"), []);
  const researchMapBreakdown = useMemo(() => getTypeBreakdown(CM, "Map<Research,Integer>"), []);
  const activeResponse = useMemo(() => getActiveBlitzResponse(state), [state]);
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

  const setSelectorValue = useCallback((key: string, value: string) => {
    if (key === "attackers" || key === "defenders") {
      dispatch({ type: "set-text-field", field: key, value });
    }
  }, []);
  const setRowMatchSelectorValue = useCallback((_key: string, value: string) => {
    setRowMatchQuery(value);
  }, []);
  const setBulkProjectsValue = useCallback((_key: string, value: string) => {
    setBulkProjects(value);
  }, []);
  const setBulkResearchValue = useCallback((_key: string, value: string) => {
    setBulkResearch(value);
  }, []);
  const setTextField = useCallback((field: "horizonTurns", value: string) => {
    dispatch({ type: "set-text-field", field, value });
  }, []);
  const setOrdinalField = useCallback((field: "sideModeOrdinal" | "rebuyModeOrdinal", value: number) => {
    dispatch({ type: "set-ordinal-field", field, value });
  }, []);
  const setBooleanField = useCallback((field: "includeExistingWars" | "assume5553Buildings" | "captureTrace", value: boolean) => {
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
  const addManualWar = useCallback((draft: Partial<Omit<BlitzManualWarDraft, "id">>) => {
    dispatch({ type: "add-manual-war", draft });
  }, []);
  const removeManualWar = useCallback((id: string) => {
    dispatch({ type: "remove-manual-war", id });
  }, []);
  const keepRunAssignments = useCallback(() => {
    dispatch({ type: "keep-run-assignments" });
  }, []);
  const loadInitialTables = useCallback(async () => {
    setRequestStatus("loading-tables");
    setRequestError(null);
    try {
      const [attackersResult, defendersResult, warsResult] = await Promise.all([
        queryClient.fetchQuery(bulkQueryOptions(TABLE.endpoint, createBlitzInitialNationTableArgs(state.attackers), undefined, 10)),
        queryClient.fetchQuery(bulkQueryOptions(TABLE.endpoint, createBlitzInitialNationTableArgs(state.defenders), undefined, 10)),
        state.includeExistingWars
          ? queryClient.fetchQuery(bulkQueryOptions(WARS_BETWEEN.endpoint, createBlitzExistingWarsArgs(state.attackers, state.defenders), undefined, 10))
          : Promise.resolve(null),
      ]);
      const attackers = parseBlitzInitialNationTable(attackersResult.data);
      const defenders = parseBlitzInitialNationTable(defendersResult.data);
      const existingWars = warsResult ? parseBlitzExistingWarsTable(warsResult.data) : [];
      const attackerIds = new Set(attackers.rows.map((nation) => nation.nationId));
      const overlap = defenders.rows.filter((nation) => attackerIds.has(nation.nationId)).map((nation) => nation.nationId);
      if (overlap.length > 0) {
        throw new Error(`Nations cannot be on both blitz sides: ${overlap.join(", ")}`);
      }

      setLookupByNationId(mergeLookupMaps(attackers.lookupByNationId, defenders.lookupByNationId));
      setLookupStatus("ready");
      setLookupError(null);
      setTraceFrameIndex(0);
      setExpandedNationIds([]);
      setInitialStageOpen(false);
      dispatch({
        type: "apply-response",
        mode: "preview",
        response: createInitialTablesResponse({
          state,
          attackerRows: attackers.rows,
          defenderRows: defenders.rows,
          existingWars,
        }),
      });
    } catch (error) {
      setRequestError(error instanceof Error ? error.message : String(error));
    } finally {
      setRequestStatus("idle");
    }
  }, [queryClient, state]);
  const runPlanner = useCallback(async () => {
    setRequestStatus("running");
    setRequestError(null);
    try {
      const result = await queryClient.fetchQuery(bulkQueryOptions(BLITZPLAN.endpoint, { request: runRequestJson }, undefined, 30, 10));
      if (!result.data) {
        throw new Error("Planner returned no data");
      }
      setTraceFrameIndex(0);
      dispatch({ type: "apply-response", mode: "run", response: result.data });
    } catch (error) {
      setRequestError(error instanceof Error ? error.message : String(error));
    } finally {
      setRequestStatus("idle");
    }
  }, [queryClient, runRequestJson]);

  const attackerRows = useMemo(() => getSideRows(activeResponse, "attackers"), [activeResponse]);
  const defenderRows = useMemo(() => getSideRows(activeResponse, "defenders"), [activeResponse]);
  const nationRows = activeResponse?.nations ?? EMPTY_NATION_ROWS;
  const traceFrames = useMemo(() => buildReplayFrameViews(activeResponse?.trace), [activeResponse?.trace]);
  const traceFrame = traceFrames[Math.min(traceFrameIndex, Math.max(0, traceFrames.length - 1))];
  const traceByNationId = useMemo(() => new Map((traceFrame?.nations ?? []).map((nation) => [nation.nationId, nation])), [traceFrame?.nations]);

  useEffect(() => {
    const visibleNationIds = new Set(nationRows.map((nation) => nation.nationId));
    setSelectedNationIds((current) => {
      const next = new Set(Array.from(current).filter((nationId) => visibleNationIds.has(nationId)));
      return next.size === current.size ? current : next;
    });
    setExpandedNationIds((current) => current.filter((nationId) => visibleNationIds.has(Number(nationId))));
  }, [nationRows]);

  useEffect(() => {
    setTraceFrameIndex((current) => Math.min(current, Math.max(0, traceFrames.length - 1)));
  }, [traceFrames.length]);

  const selectedNationIdList = useMemo(() => Array.from(selectedNationIds).sort((left, right) => left - right), [selectedNationIds]);
  const selectMatchedNationRows = useCallback(async () => {
    const selection = rowMatchQuery.trim();
    if (!selection) {
      setSelectedNationIds(new Set());
      return;
    }

    try {
      const result = await queryClient.fetchQuery(bulkQueryOptions(TABLE.endpoint, {
        type: "DBNation",
        selection_str: selection,
        columns: ["{getid}"],
      }, undefined, 10));
      const resolvedIds = new Set(parseNationIdTable(result.data));
      const visibleIds = new Set(nationRows.map((nation) => nation.nationId));
      setSelectedNationIds(new Set(Array.from(resolvedIds).filter((nationId) => visibleIds.has(nationId))));
    } catch (error) {
      showDialog("Selection Error", error instanceof Error ? error.message : String(error));
    }
  }, [nationRows, queryClient, rowMatchQuery, showDialog]);
  const selectVisibleNationRows = useCallback(() => {
    setSelectedNationIds(new Set(nationRows.map((nation) => nation.nationId)));
  }, [nationRows]);
  const clearSelectedNationRows = useCallback(() => {
    setSelectedNationIds(new Set());
  }, []);
  const forceSelectedActive = useCallback(() => {
    dispatch({ type: "set-nation-edit-field-bulk", nationIds: selectedNationIdList, field: "forceActive", value: bulkForceActive });
  }, [bulkForceActive, selectedNationIdList]);
  const applyBulkAvgInfra = useCallback(() => {
    const parsed = Number(bulkAvgInfra);
    dispatch({ type: "set-nation-edit-field-bulk", nationIds: selectedNationIdList, field: "avgInfraCents", value: Number.isFinite(parsed) ? String(Math.round(parsed * 100)) : "" });
  }, [bulkAvgInfra, selectedNationIdList]);
  const applyBulkResetHour = useCallback(() => {
    dispatch({ type: "set-nation-edit-field-bulk", nationIds: selectedNationIdList, field: "resetHour", value: bulkResetHour });
  }, [bulkResetHour, selectedNationIdList]);
  const expandSelectedToCaps = useCallback(() => {
    dispatch({ type: "set-selected-unit-counts-to-caps", nationIds: selectedNationIdList });
  }, [selectedNationIdList]);
  const applyBulkProjects = useCallback(() => {
    dispatch({ type: "set-nation-bit-field-bulk", nationIds: selectedNationIdList, field: "projectBitsSet", value: parseOptionBitMask(bulkProjects, PROJECT_OPTIONS) });
  }, [bulkProjects, selectedNationIdList]);
  const applyBulkResearch = useCallback(() => {
    dispatch({ type: "set-nation-bit-field-bulk", nationIds: selectedNationIdList, field: "researchBitsSet", value: parseOptionBitMask(bulkResearch, RESEARCH_OPTIONS) });
  }, [bulkResearch, selectedNationIdList]);
  const clearSelectedOverrides = useCallback(() => {
    dispatch({ type: "clear-nation-edits", nationIds: selectedNationIdList });
  }, [selectedNationIdList]);
  const handleSelectedNationIdsChange = useCallback((ids: Set<string | number>) => {
    setSelectedNationIds(normalizeSelectedIds(ids));
  }, []);
  const handleExpandedNationIdsChange = useCallback((ids: TableRowId[]) => {
    setExpandedNationIds(ids);
  }, []);

  const assignments = activeResponse?.assignments ?? [];
  const existingWars = activeResponse?.existingWars ?? [];
  const attackerAssignments = useMemo(() => buildAssignmentLookup(assignments, "attackers"), [assignments]);
  const defenderAssignments = useMemo(() => buildAssignmentLookup(assignments, "defenders"), [assignments]);
  const attackerExistingWars = useMemo(() => buildExistingWarLookup(existingWars, "attackers"), [existingWars]);
  const defenderExistingWars = useMemo(() => buildExistingWarLookup(existingWars, "defenders"), [existingWars]);
  const tsvText = useMemo(() => buildBlitzSheetTsv(activeResponse, lookupByNationId), [activeResponse, lookupByNationId]);
  const canKeepRunAssignments = Boolean(state.runResponse?.assignments.length);
  const hasTables = attackerRows.length > 0 || defenderRows.length > 0;
  const warningCount = (activeResponse?.warnings.length ?? 0) + (activeResponse?.diagnostics.length ?? 0);
  const selectedAttackers = useMemo(() => selectedSideIds(selectedNationIds, attackerRows), [attackerRows, selectedNationIds]);
  const selectedDefenders = useMemo(() => selectedSideIds(selectedNationIds, defenderRows), [defenderRows, selectedNationIds]);
  const allRowsExpanded = hasTables && expandedNationIds.length >= nationRows.length;
  const toggleAllRowsExpanded = useCallback(() => {
    setExpandedNationIds((current) => current.length >= nationRows.length ? [] : nationRows.map((nation) => nation.nationId));
  }, [nationRows]);
  const declareSelectedManualWars = useCallback(() => {
    if (selectedAttackers.length === 0 || selectedDefenders.length === 0) {
      showDialog("Invalid Declaration", "Select at least one attacker row and one defender row.");
      return;
    }

    const declarerIds = manualWarDirection === "offensive" ? selectedAttackers : selectedDefenders;
    const targetIds = manualWarDirection === "offensive" ? selectedDefenders : selectedAttackers;
    const legalEdgeKeys = new Set((activeResponse?.legalEdges ?? [])
      .filter((edge) => edge.legal)
      .map((edge) => `${edge.declarerNationId}:${edge.targetNationId}`));
    const drafts: Partial<Omit<BlitzManualWarDraft, "id">>[] = [];
    const invalidPairs: string[] = [];

    declarerIds.forEach((declarerNationId) => {
      targetIds.forEach((targetNationId) => {
        const key = `${declarerNationId}:${targetNationId}`;
        if (legalEdgeKeys.size > 0 && !legalEdgeKeys.has(key)) {
          invalidPairs.push(`${formatNationLabel(declarerNationId, lookupByNationId)} -> ${formatNationLabel(targetNationId, lookupByNationId)}`);
          return;
        }

        drafts.push({
          declarerNationId: String(declarerNationId),
          targetNationId: String(targetNationId),
          warTypeOrdinal: 1,
          userPinned: true,
        });
      });
    });

    if (invalidPairs.length > 0) {
      showDialog("Invalid Declaration", invalidPairs.slice(0, 12).join("\n"));
      return;
    }

    drafts.forEach(addManualWar);
  }, [activeResponse?.legalEdges, addManualWar, lookupByNationId, manualWarDirection, selectedAttackers, selectedDefenders, showDialog]);

  return (
    <div className="mx-auto flex w-full max-w-[96rem] flex-col gap-3 px-3 pb-6 pt-3 sm:px-4">
      <details
        className="rounded-md border border-border/70 bg-background p-3"
        open={initialStageOpen}
        onToggle={(event) => setInitialStageOpen(event.currentTarget.open)}
      >
        <summary className="cursor-pointer text-sm font-semibold">Stage 1: populations</summary>
        <div className="mt-3 space-y-3">
          <div className="grid gap-3 lg:grid-cols-2">
            <FieldShell label="Attackers Expression">
              <ArgInput argName="attackers" breakdown={nationSetBreakdown} initialValue={state.attackers} setOutputValue={setSelectorValue} forceMountAll />
            </FieldShell>
            <FieldShell label="Defenders Expression">
              <ArgInput argName="defenders" breakdown={nationSetBreakdown} initialValue={state.defenders} setOutputValue={setSelectorValue} forceMountAll />
            </FieldShell>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" onClick={loadInitialTables} disabled={requestStatus !== "idle"}>
              {requestStatus === "loading-tables" ? "Building..." : "Build tables"}
            </Button>
            {lookupStatus === "error" ? <Badge variant="destructive">{lookupError ?? "Lookup error"}</Badge> : null}
          </div>
        </div>
      </details>

      {hasTables ? (
        <section className="space-y-3 rounded-md border border-border/70 bg-background p-3">
          <div className="grid gap-3 xl:grid-cols-[1fr,1.2fr]">
            <div className="rounded-md border border-border/70 bg-muted/15 p-3">
              <div className="mb-2 text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">Select rows</div>
              <div className="flex flex-wrap items-end gap-2">
                <Button size="sm" variant="outline" onClick={selectVisibleNationRows} disabled={nationRows.length === 0}>Select all</Button>
                <Button size="sm" variant="outline" onClick={clearSelectedNationRows} disabled={selectedNationIds.size === 0}>Clear</Button>
                <div className="min-w-72 flex-1">
                  <ArgInput argName="match" breakdown={nationSetBreakdown} initialValue={rowMatchQuery} setOutputValue={setRowMatchSelectorValue} forceMountAll />
                </div>
                <Button size="sm" variant="outline" onClick={selectMatchedNationRows} disabled={nationRows.length === 0}>Select matches</Button>
              </div>
            </div>

            <div className="rounded-md border border-border/70 bg-muted/15 p-3">
              <div className="mb-2 text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">Draft overrides</div>
              <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-4">
                <div className="flex gap-2">
                  <select className={cn("h-8 min-w-32 rounded-md border px-2", LIGHT_INPUT_CLASS)} value={bulkForceActive} onChange={(event) => setBulkForceActive(event.target.value as BlitzForceActiveValue)}>
                    <option value="TRUE">Active</option>
                    <option value="FALSE">Inactive</option>
                    <option value="AUTO">Unset</option>
                  </select>
                  <Button size="sm" variant="outline" onClick={forceSelectedActive} disabled={selectedNationIds.size === 0}>Apply</Button>
                </div>
                <div className="flex gap-2">
                  <Input className={cn("h-8", LIGHT_INPUT_CLASS)} value={bulkAvgInfra} onChange={(event) => setBulkAvgInfra(event.target.value)} placeholder="Avg infra" />
                  <Button size="sm" variant="outline" onClick={applyBulkAvgInfra} disabled={selectedNationIds.size === 0}>Apply</Button>
                </div>
                <div className="flex gap-2">
                  <Input className={cn("h-8", LIGHT_INPUT_CLASS)} value={bulkResetHour} onChange={(event) => setBulkResetHour(event.target.value)} placeholder="Reset hour" />
                  <Button size="sm" variant="outline" onClick={applyBulkResetHour} disabled={selectedNationIds.size === 0}>Apply</Button>
                </div>
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" onClick={expandSelectedToCaps} disabled={selectedNationIds.size === 0}>Max units</Button>
                  <Button size="sm" variant="outline" onClick={clearSelectedOverrides} disabled={selectedNationIds.size === 0}>Reset</Button>
                </div>
              </div>
              <div className="mt-2 grid gap-2 md:grid-cols-2">
                <div className="flex items-end gap-2">
                  <div className="min-w-0 flex-1">
                    <ArgInput argName="projects" breakdown={projectSetBreakdown} initialValue={bulkProjects} setOutputValue={setBulkProjectsValue} />
                  </div>
                  <Button size="sm" variant="outline" onClick={applyBulkProjects} disabled={selectedNationIds.size === 0}>Apply projects</Button>
                </div>
                <div className="flex items-end gap-2">
                  <div className="min-w-0 flex-1">
                    <ArgInput argName="research" breakdown={researchMapBreakdown} initialValue={bulkResearch} setOutputValue={setBulkResearchValue} />
                  </div>
                  <Button size="sm" variant="outline" onClick={applyBulkResearch} disabled={selectedNationIds.size === 0}>Apply research</Button>
                </div>
              </div>
            </div>
          </div>

          <div className="grid gap-3 xl:grid-cols-[1.2fr,1fr]">
            <div className="rounded-md border border-border/70 bg-muted/15 p-3">
              <div className="mb-2 text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">Planner</div>
              <div className="grid gap-2 md:grid-cols-3">
                <FieldShell label="Side Mode">
                  <CompactSegmentedControl ariaLabel="Blitz side mode" value={String(state.sideModeOrdinal)} options={BLITZ_SIDE_MODE_LABELS.map((label, index) => ({ value: String(index), label }))} onChange={(value) => setOrdinalField("sideModeOrdinal", Number(value))} />
                </FieldShell>
                <FieldShell label="Initial Rebuy">
                  <CompactSegmentedControl ariaLabel="Initial rebuy" value={String(state.rebuyModeOrdinal)} options={BLITZ_REBUY_MODE_LABELS.map((label, index) => ({ value: String(index), label }))} onChange={(value) => setOrdinalField("rebuyModeOrdinal", Number(value))} />
                </FieldShell>
                <FieldShell label="Simulate turns">
                  <Input className={LIGHT_INPUT_CLASS} value={state.horizonTurns} onChange={(event) => setTextField("horizonTurns", event.target.value)} />
                </FieldShell>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-3 text-sm">
                <label className="flex items-center gap-2 border border-border/70 px-2 py-1.5">
                  <Input type="checkbox" checked={state.includeExistingWars} onChange={(event) => setBooleanField("includeExistingWars", event.target.checked)} />
                  Include existing wars
                </label>
                <label className="flex items-center gap-2 border border-border/70 px-2 py-1.5">
                  <Input type="checkbox" checked={state.assume5553Buildings} onChange={(event) => setBooleanField("assume5553Buildings", event.target.checked)} />
                  Assume 5553 buildings
                </label>
                <label className="flex items-center gap-2 border border-border/70 px-2 py-1.5">
                  <Input type="checkbox" checked={state.captureTrace} onChange={(event) => setBooleanField("captureTrace", event.target.checked)} />
                  Capture trace
                </label>
              </div>
            </div>

            <div className="rounded-md border border-border/70 bg-muted/15 p-3">
              <div className="mb-2 text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">Manual declarations</div>
              <div className="flex flex-wrap items-center gap-2">
                <select className={cn("h-8 rounded-md border px-2", LIGHT_INPUT_CLASS)} value={manualWarDirection} onChange={(event) => setManualWarDirection(event.target.value as "offensive" | "defensive")}>
                  <option value="offensive">Offensive</option>
                  <option value="defensive">Defensive</option>
                </select>
                <Button size="sm" variant="outline" onClick={declareSelectedManualWars} disabled={selectedNationIds.size === 0}>Declare</Button>
                <Button size="sm" variant="outline" onClick={toggleAllRowsExpanded} disabled={nationRows.length === 0}>{allRowsExpanded ? "Collapse rows" : "Expand rows"}</Button>
                <Button size="sm" onClick={runPlanner} disabled={requestStatus !== "idle"}>{requestStatus === "running" ? "Running..." : "Run planner"}</Button>
                {canKeepRunAssignments ? <Button size="sm" variant="outline" onClick={keepRunAssignments}>Use planner assignments as draft</Button> : null}
                {assignments.length > 0 ? <CopyToClipboard text="Copy TSV" copy={tsvText} /> : null}
              </div>
            </div>
          </div>
        </section>
      ) : null}
        {requestError ? <div className="text-sm text-destructive">{requestError}</div> : null}
        {traceFrames.length > 0 ? (
          <div className="flex flex-wrap items-center gap-3 border-t border-border/60 pt-3 text-sm">
            <Label htmlFor="blitz-trace-turn">Trace</Label>
            <Input
              id="blitz-trace-turn"
              className="h-8 w-64"
              type="range"
              min={0}
              max={Math.max(0, traceFrames.length - 1)}
              value={Math.min(traceFrameIndex, Math.max(0, traceFrames.length - 1))}
              onChange={(event) => setTraceFrameIndex(Number(event.target.value))}
            />
            <span>{traceFrame?.label}</span>
            <span className="text-muted-foreground">Declared {traceFrame?.declaredWarCount ?? 0} / concluded {traceFrame?.concludedWarCount ?? 0}</span>
          </div>
        ) : null}

      {hasTables ? (
        <div className="grid gap-3 xl:grid-cols-2">
          <NationTableSection
            title="Attackers"
            side="attackers"
            rows={attackerRows}
            state={state}
            lookupByNationId={lookupByNationId}
            assignmentsByNationId={attackerAssignments}
            existingWarsByNationId={attackerExistingWars}
            traceByNationId={traceByNationId}
            selectedNationIds={selectedNationIds}
            onSelectedNationIdsChange={handleSelectedNationIdsChange}
            onRemoveManualWar={removeManualWar}
            expandedRowIds={expandedNationIds}
            onExpandedRowIdsChange={handleExpandedNationIdsChange}
          />
          <NationTableSection
            title="Defenders"
            side="defenders"
            rows={defenderRows}
            state={state}
            lookupByNationId={lookupByNationId}
            assignmentsByNationId={defenderAssignments}
            existingWarsByNationId={defenderExistingWars}
            traceByNationId={traceByNationId}
            selectedNationIds={selectedNationIds}
            onSelectedNationIdsChange={handleSelectedNationIdsChange}
            onRemoveManualWar={removeManualWar}
            expandedRowIds={expandedNationIds}
            onExpandedRowIdsChange={handleExpandedNationIdsChange}
          />
        </div>
      ) : null}

      {warningCount > 0 ? <WarningDisclosure warnings={activeResponse?.warnings ?? []} diagnostics={activeResponse?.diagnostics ?? []} lookupByNationId={lookupByNationId} /> : null}
    </div>
  );
}
