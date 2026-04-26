import React, { useCallback, useEffect, useMemo, useReducer, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";

import ArgInput from "@/components/cmd/ArgInput";
import { useDialog } from "@/components/layout/DialogContext";
import Badge from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CompactSegmentedControl } from "@/components/ui/compact-segmented-control";
import CopyToClipboard from "@/components/ui/copytoclipboard";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { TABLE } from "@/lib/endpoints";
import type { JSONValue } from "@/lib/internaltypes";
import { bulkQueryOptions } from "@/lib/queries";
import { clamp, cn } from "@/lib/utils";
import { COMMANDS } from "@/lib/commands";
import type { ConfigColumns, TableRowSelection } from "@/pages/custom_table/DataTable";
import type { TableRowId } from "@/pages/custom_table/grid/types";
import { InMemoryDataTable } from "@/pages/custom_table/InMemoryDataTable";
import { CM, getTypeBreakdown } from "@/utils/Command";

import {
  applyBlitzNationEdit,
  formatProjectBits,
  formatResearchBits,
  parseProjectBitsInput,
  parseResearchBitsInput,
  type BlitzEffectiveNationMathView,
  type BlitzNationEditMathView,
  type BlitzNationRowMathView,
} from "./blitzNationMath";

import {
  BLITZPLAN,
  BLITZ_REBUY_MODE_LABELS,
  BLITZ_SIDE_MODE_LABELS,
  EDITABLE_MILITARY_UNIT_ORDINALS,
  MILITARY_UNIT_LABELS,
  WARS_BETWEEN,
  WAR_POLICY_LABELS,
  createBlitzExistingWarsArgs,
  createBlitzInitialNationTableArgs,
  createBlitzInitialTableResponse,
  createBlitzNationLookupArgs,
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
  type BlitzForceActiveValue,
  type BlitzManualWarDraft,
  type BlitzPlannerState,
} from "./blitzState";

const EMPTY_NATION_ROWS: BlitzNationRow[] = [];
const NATION_URL_BASE = "https://politicsandwar.com/nation/id=";
const WAR_POLICY_OPTIONS = COMMANDS.options.WarPolicy?.options ?? WAR_POLICY_LABELS;
const UNIT_BADGE_CLASSES = [
  "border-emerald-500/20 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  "border-orange-500/20 bg-orange-500/10 text-orange-700 dark:text-orange-300",
  "border-sky-500/20 bg-sky-500/10 text-sky-700 dark:text-sky-300",
  "border-cyan-500/20 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300",
] as const;
const SIDE_MODE_CONTROL_OPTIONS = BLITZ_SIDE_MODE_LABELS.map((label, index) => ({ value: String(index), label }));
const REBUY_MODE_CONTROL_OPTIONS = BLITZ_REBUY_MODE_LABELS.map((label, index) => ({ value: String(index), label }));
const DETAIL_UNIT_ORDINALS = [0, 1, 2, 3, 5, 6] as const;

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
    || edit.projectBitsClear !== 0
    || edit.researchBitsSet !== 0
    || edit.researchBitsClear !== 0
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

function formatWholeNumber(value: number): string {
  return Number.isFinite(value) ? value.toLocaleString() : "0";
}

function formatUnitLine(units: readonly number[]): string {
  return DETAIL_UNIT_ORDINALS.map((ordinal) => `${MILITARY_UNIT_LABELS[ordinal]} ${formatWholeNumber(units[ordinal] ?? 0)}`).join(" • ");
}

function formatActivityOverrideLabel(edit: BlitzNationEditMathView | undefined, baseActivityBp: number): string | null {
  if (!edit || edit.forceActive === "AUTO") {
    return null;
  }

  const forcedLabel = edit.forceActive === "TRUE" ? "Forced active" : "Forced inactive";
  return `${forcedLabel} (base ${formatActivityBp(baseActivityBp)}%)`;
}

function formatResetLabel(nation: BlitzNationRow, edit: BlitzNationEditMathView | undefined): string {
  const edited = edit?.resetHour.trim();
  const base = nation.resetHourUtcFallback ? "unknown" : `${nation.resetHourUtc} UTC`;
  return edited ? `${edited} UTC (base ${base})` : base;
}

function buildMilitarizationProgressStyle(row: JSONValue[]): React.CSSProperties | undefined {
  const percent = clamp(Math.round((Number(row[3]) + Number(row[4]) + Number(row[5]) + Number(row[6])) / 4), 0, 100);
  if (percent <= 0) {
    return undefined;
  }

  const hue = 210 - Math.round(percent * 2.1);
  const strongColor = `hsla(${hue}, 78%, 44%, 0.24)`;
  const softColor = `hsla(${hue}, 78%, 44%, 0.12)`;

  return {
    backgroundImage: `linear-gradient(90deg, ${strongColor} 0%, ${softColor} ${percent}%, transparent ${percent}%, transparent 100%)`,
  };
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
  rows: readonly BlitzNationRow[],
): Map<number, BlitzExistingWar[]> {
  const visibleNationIds = new Set(rows.map((row) => row.nationId));
  const result = new Map<number, BlitzExistingWar[]>();
  existingWars.forEach((war) => {
    [war.attackerNationId, war.defenderNationId].forEach((sourceId) => {
      if (!visibleNationIds.has(sourceId)) {
        return;
      }

      const bucket = result.get(sourceId) ?? [];
      bucket.push(war);
      result.set(sourceId, bucket);
    });
  });
  return result;
}

function buildLegalOpponentLookup(response: BlitzPlanResponse | null): Map<number, number[]> {
  const result = new Map<number, Set<number>>();
  (response?.legalEdges ?? []).forEach((edge) => {
    if (!edge.legal) {
      return;
    }

    const declarerBucket = result.get(edge.declarerNationId) ?? new Set<number>();
    declarerBucket.add(edge.targetNationId);
    result.set(edge.declarerNationId, declarerBucket);

    const targetBucket = result.get(edge.targetNationId) ?? new Set<number>();
    targetBucket.add(edge.declarerNationId);
    result.set(edge.targetNationId, targetBucket);
  });

  return new Map(Array.from(result.entries()).map(([nationId, opponents]) => [
    nationId,
    Array.from(opponents).sort((left, right) => left - right),
  ]));
}

function buildDirectedLegalOpponentLookups(response: BlitzPlanResponse | null): {
  offensive: Map<number, Set<number>>;
  defensive: Map<number, Set<number>>;
} {
  const offensive = new Map<number, Set<number>>();
  const defensive = new Map<number, Set<number>>();

  (response?.legalEdges ?? []).forEach((edge) => {
    if (!edge.legal) {
      return;
    }

    const offensiveBucket = offensive.get(edge.declarerNationId) ?? new Set<number>();
    offensiveBucket.add(edge.targetNationId);
    offensive.set(edge.declarerNationId, offensiveBucket);

    const defensiveBucket = defensive.get(edge.targetNationId) ?? new Set<number>();
    defensiveBucket.add(edge.declarerNationId);
    defensive.set(edge.targetNationId, defensiveBucket);
  });

  return { offensive, defensive };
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
  effectiveNationById: Map<number, BlitzEffectiveNationMathView>;
  lookupByNationId: Map<number, BlitzNationLookupRow>;
  assignmentsByNationId: Map<number, number[]>;
  existingWarsByNationId: Map<number, BlitzExistingWar[]>;
  legalOpponentIdsByNationId: Map<number, number[]>;
  traceByNationId: Map<number, BlitzNationReplayState>;
}): JSONValue[][] {
  return options.rows.map((nation) => {
    const trace = options.traceByNationId.get(nation.nationId);
    const effectiveNation = options.effectiveNationById.get(nation.nationId) ?? applyBlitzNationEdit(nation, options.state.nationEditsById[nation.nationId]);
    const units = trace?.unitsByMilitaryUnitOrdinal ?? effectiveNation.unitsByMilitaryUnitOrdinal;
    const edit = options.state.nationEditsById[nation.nationId];
    const infra = trace?.cityInfra.length
      ? trace.cityInfra.reduce((total, value) => total + value, 0) / trace.cityInfra.length
      : effectiveNation.avgInfraCents / 100;
    const missiles = units[5] ?? 0;
    const nukes = units[6] ?? 0;
    const existingOpponentIds = (options.existingWarsByNationId.get(nation.nationId) ?? [])
      .map((war) => war.attackerNationId === nation.nationId ? war.defenderNationId : war.attackerNationId);
    const opponentIds = Array.from(new Set([
      ...existingOpponentIds,
      ...(options.assignmentsByNationId.get(nation.nationId) ?? []),
    ]));
    const legalOpponentIds = options.legalOpponentIdsByNationId.get(nation.nationId) ?? [];
    const opponentLabel = [
      opponentIds.length > 0 ? `Fighting: ${toNationIdListLabel(opponentIds, options.lookupByNationId)}` : "",
      legalOpponentIds.length > 0 ? `In range: ${toNationIdListLabel(legalOpponentIds, options.lookupByNationId)}` : "",
    ].filter(Boolean).join("\n");

    return [
      formatNationLabel(nation.nationId, options.lookupByNationId),
      nation.cities,
      formatDecimal(infra),
      unitPercent(units, effectiveNation.unitCapsByMilitaryUnitOrdinal, 0),
      unitPercent(units, effectiveNation.unitCapsByMilitaryUnitOrdinal, 1),
      unitPercent(units, effectiveNation.unitCapsByMilitaryUnitOrdinal, 2),
      unitPercent(units, effectiveNation.unitCapsByMilitaryUnitOrdinal, 3),
      `${missiles}|${nukes}`,
      `${nation.freeOffensiveSlots}/${nation.maxOffensiveSlots}|${nation.freeDefensiveSlots}`,
      nation.nationId,
      nation.activityBp,
      militaryStrength(units),
      Boolean(edit?.forceActive && edit.forceActive !== "AUTO"),
      Boolean(edit?.avgInfraCents.trim()),
      Boolean(edit && (Object.values(edit.unitCounts).some((value) => value?.trim()) || Object.values(edit.unitsBoughtToday).some((value) => value?.trim()))),
      Boolean(edit && (edit.projectBitsSet || edit.projectBitsClear || edit.researchBitsSet || edit.researchBitsClear)),
      opponentLabel,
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
        const title = [titleParts.join(", "), opponents].filter(Boolean).join("\n");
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
      "blitz-flagged-value": (props) => (
        <span title={props.edited ? String(props.title ?? "Edited override") : undefined}>
          {String(props.text)}{props.edited ? <span aria-label={String(props.title ?? "Edited override")}> *</span> : null}
        </span>
      ),
    },
    cell: (value, context) => ({
      view: {
        kind: "custom",
        rendererKey: "blitz-nation-link",
        props: {
          label: String(value),
          nationId: Number(context.row[9]),
          activityEdited: Boolean(context.row[12]),
          infraEdited: Boolean(context.row[13]),
          militaryEdited: Boolean(context.row[14]),
          techEdited: Boolean(context.row[15]),
          opponents: String(context.row[16] ?? ""),
        },
      },
      sortValue: String(value),
      filterText: String(value),
      exportText: String(value),
    }),
  },
  { title: "🏙️", index: 1, sortable: true, draggable: true, type: "number", width: 56, headerCellClassName: "text-center", cellClassName: "text-center" },
  {
    title: "🏗️",
    index: 2,
    sortable: true,
    draggable: true,
    width: 70,
    headerCellClassName: "text-center",
    cellClassName: "text-center",
    cell: (value, context) => ({
      view: {
        kind: "custom",
        rendererKey: "blitz-flagged-value",
        props: {
          text: String(value),
          edited: Boolean(context.row[13]),
          title: "Average infra override",
        },
      },
      sortValue: Number(value),
      filterText: String(value),
      exportText: String(value),
    }),
  },
  { title: "🪖", index: 3, sortable: true, draggable: true, type: "number", width: 64, headerCellClassName: "text-center", cellClassName: "text-center", cell: (value) => unitPercentCell(value, 0) },
  { title: "⚙️", index: 4, sortable: true, draggable: true, type: "number", width: 64, headerCellClassName: "text-center", cellClassName: "text-center", cell: (value) => unitPercentCell(value, 1) },
  { title: "✈️", index: 5, sortable: true, draggable: true, type: "number", width: 64, headerCellClassName: "text-center", cellClassName: "text-center", cell: (value) => unitPercentCell(value, 2) },
  { title: "🚢", index: 6, sortable: true, draggable: true, type: "number", width: 64, headerCellClassName: "text-center", cellClassName: "text-center", cell: (value) => unitPercentCell(value, 3) },
  {
    title: "🚀|☢️",
    index: 7,
    sortable: true,
    draggable: true,
    width: 72,
    headerCellClassName: "text-center",
    cellClassName: "text-center",
    cell: (value, context) => ({
      view: {
        kind: "custom",
        rendererKey: "blitz-flagged-value",
        props: {
          text: String(value),
          edited: Boolean(context.row[14]),
          title: "Military override",
        },
      },
      sortValue: String(value),
      filterText: String(value),
      exportText: String(value),
    }),
  },
  { title: "⚔️|🛡️", index: 8, sortable: true, draggable: true, width: 72, headerCellClassName: "text-center", cellClassName: "text-center" },
];

function NationReadOnlyDetails({
  nation,
  effectiveNation,
  edit,
  lookup,
  side,
  assignmentsByNationId,
  existingWarsByNationId,
  manualWars,
  lookupByNationId,
  onRemoveManualWar,
  onRemoveExistingWar,
  onRemoveAssignment,
  canRemoveWarFacts,
}: {
  nation: BlitzNationRow;
  effectiveNation: BlitzEffectiveNationMathView;
  edit: BlitzNationEditMathView | undefined;
  lookup: BlitzNationLookupRow | undefined;
  side: "attackers" | "defenders";
  assignmentsByNationId: Map<number, number[]>;
  existingWarsByNationId: Map<number, BlitzExistingWar[]>;
  manualWars: readonly BlitzManualWarDraft[];
  lookupByNationId: Map<number, BlitzNationLookupRow>;
  onRemoveManualWar: (id: string) => void;
  onRemoveExistingWar: (warId: number) => void;
  onRemoveAssignment: (declarerNationId: number, targetNationId: number) => void;
  canRemoveWarFacts: boolean;
}) {
  const existingWars = existingWarsByNationId.get(nation.nationId) ?? [];
  const assignedIds = assignmentsByNationId.get(nation.nationId) ?? [];
  const rowManualWars = manualWars.filter((war) => side === "attackers"
    ? Number(war.declarerNationId) === nation.nationId
    : Number(war.targetNationId) === nation.nationId);
  const projects = formatProjectBits(effectiveNation.projectBits);
  const research = formatResearchBits(effectiveNation.researchBits);
  const activityOverrideLabel = formatActivityOverrideLabel(edit, nation.activityBp);
  const handleRemoveManualWarClick = useCallback((event: React.MouseEvent<HTMLButtonElement>) => {
    const { manualWarId } = event.currentTarget.dataset;
    if (manualWarId) {
      onRemoveManualWar(manualWarId);
    }
  }, [onRemoveManualWar]);
  const handleRemoveExistingWarClick = useCallback((event: React.MouseEvent<HTMLButtonElement>) => {
    const warId = Number(event.currentTarget.dataset.warId);
    if (Number.isFinite(warId) && warId > 0) {
      onRemoveExistingWar(warId);
    }
  }, [onRemoveExistingWar]);
  const handleRemoveAssignmentClick = useCallback((event: React.MouseEvent<HTMLButtonElement>) => {
    const declarerNationId = Number(event.currentTarget.dataset.declarerNationId);
    const targetNationId = Number(event.currentTarget.dataset.targetNationId);
    if (Number.isFinite(declarerNationId) && Number.isFinite(targetNationId)) {
      onRemoveAssignment(declarerNationId, targetNationId);
    }
  }, [onRemoveAssignment]);

  return (
    <div className="grid gap-x-3 gap-y-2 text-[12px] sm:grid-cols-[max-content_minmax(0,1fr)]">
      <div className="text-muted-foreground">Activity</div>
      <div className="min-w-0">
        <span>{lookup?.weeklyActivityText || formatActivityBp(nation.activityBp)}</span>
        {activityOverrideLabel ? <span className="ml-2 text-amber-700">{activityOverrideLabel}</span> : null}
        <span className="ml-2 text-muted-foreground">Inactive {lookup?.inactiveText || formatInactiveMinutes(nation.inactiveMinutes)}</span>
      </div>

      <div className="text-muted-foreground">Policy</div>
      <div>{labelFromOrdinal(WAR_POLICY_LABELS, effectiveNation.policyOrdinal, `Policy ${effectiveNation.policyOrdinal}`)}</div>

      <div className="text-muted-foreground">Avg infra</div>
      <div>{formatDecimal(effectiveNation.avgInfraCents / 100)}</div>

      <div className="text-muted-foreground">Reset</div>
      <div>{formatResetLabel(nation, edit)}</div>

      <div className="text-muted-foreground">Projects</div>
      <div className="flex flex-wrap gap-1">
        {projects.length > 0 ? projects.map((project) => <Badge key={project} variant="outline" className="rounded-sm px-1.5 py-0 text-[11px]">{project}</Badge>) : <span className="text-muted-foreground">None</span>}
      </div>

      <div className="text-muted-foreground">Research</div>
      <div className="flex flex-wrap gap-1">
        {research.length > 0 ? research.map((entry) => <Badge key={entry} variant="outline" className="rounded-sm px-1.5 py-0 text-[11px]">{entry}</Badge>) : <span className="text-muted-foreground">None</span>}
      </div>

      <div className="text-muted-foreground">Units</div>
      <div className="font-mono text-[11px] text-foreground/90">{formatUnitLine(effectiveNation.unitsByMilitaryUnitOrdinal)}</div>

      <div className="text-muted-foreground">Buys used</div>
      <div className="font-mono text-[11px] text-foreground/90">{formatUnitLine(effectiveNation.unitsBoughtTodayByMilitaryUnitOrdinal)}</div>

      <div className="text-muted-foreground">Wars</div>
      <div className="flex flex-wrap gap-1.5">
        {existingWars.length > 0 ? existingWars.map((war) => {
          const pairedId = war.attackerNationId === nation.nationId ? war.defenderNationId : war.attackerNationId;
          return (
            <Badge key={war.warId} variant="outline" className="gap-1.5 rounded-sm border-stone-300/60 px-1.5 py-0 text-[11px]">
              Existing #{war.warId} {formatNationLabel(pairedId, lookupByNationId)}
              {canRemoveWarFacts ? <button type="button" data-war-id={war.warId} className="text-muted-foreground hover:text-foreground" onClick={handleRemoveExistingWarClick}>x</button> : null}
            </Badge>
          );
        }) : <span className="text-muted-foreground">None</span>}
      </div>

      <div className="text-muted-foreground">Assignments</div>
      <div className="flex flex-wrap gap-1.5">
        {assignedIds.map((nationId) => {
          const declarerNationId = side === "attackers" ? nation.nationId : nationId;
          const targetNationId = side === "attackers" ? nationId : nation.nationId;
          return (
            <Badge key={nationId} variant="outline" className="gap-1.5 rounded-sm px-1.5 py-0 text-[11px]">
              {formatNationLabel(nationId, lookupByNationId)}
              {canRemoveWarFacts ? (
                <button
                  type="button"
                  data-declarer-nation-id={declarerNationId}
                  data-target-nation-id={targetNationId}
                  className="text-muted-foreground hover:text-foreground"
                  onClick={handleRemoveAssignmentClick}
                >
                  x
                </button>
              ) : null}
            </Badge>
          );
        })}
        {rowManualWars.map((war) => {
          const pairedId = side === "attackers" ? Number(war.targetNationId) : Number(war.declarerNationId);
          return (
            <Badge key={war.id} variant="outline" className="gap-1.5 rounded-sm border-amber-300/60 px-1.5 py-0 text-[11px]">
              {formatNationLabel(pairedId, lookupByNationId)}
              {canRemoveWarFacts ? <button type="button" data-manual-war-id={war.id} className="text-muted-foreground hover:text-foreground" onClick={handleRemoveManualWarClick}>x</button> : null}
            </Badge>
          );
        })}
        {assignedIds.length === 0 && rowManualWars.length === 0 ? <span className="text-muted-foreground">None</span> : null}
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
  legalOpponentIdsByNationId,
  traceByNationId,
  selectedNationIds,
  onSelectedNationIdsChange,
  hoveredNationId,
  hoveredOffensiveFightingIds,
  hoveredDefensiveFightingIds,
  hoveredOffensiveRangeIds,
  hoveredDefensiveRangeIds,
  onHoveredNationIdChange,
  onRemoveManualWar,
  onRemoveExistingWar,
  onRemoveAssignment,
  canRemoveWarFacts,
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
  legalOpponentIdsByNationId: Map<number, number[]>;
  traceByNationId: Map<number, BlitzNationReplayState>;
  selectedNationIds: ReadonlySet<number>;
  onSelectedNationIdsChange: (ids: Set<TableRowId>) => void;
  hoveredNationId: number | null;
  hoveredOffensiveFightingIds: ReadonlySet<number>;
  hoveredDefensiveFightingIds: ReadonlySet<number>;
  hoveredOffensiveRangeIds: ReadonlySet<number>;
  hoveredDefensiveRangeIds: ReadonlySet<number>;
  onHoveredNationIdChange: (nationId: number | null) => void;
  onRemoveManualWar: (id: string) => void;
  onRemoveExistingWar: (warId: number) => void;
  onRemoveAssignment: (declarerNationId: number, targetNationId: number) => void;
  canRemoveWarFacts: boolean;
  expandedRowIds: readonly TableRowId[];
  onExpandedRowIdsChange: (ids: TableRowId[]) => void;
}) {
  const tableData = useMemo(() => createNationTableData({
    rows,
    state,
    effectiveNationById: new Map(rows.map((row) => [row.nationId, applyBlitzNationEdit(row, state.nationEditsById[row.nationId])])),
    lookupByNationId,
    assignmentsByNationId,
    existingWarsByNationId,
    legalOpponentIdsByNationId,
    traceByNationId,
  }), [assignmentsByNationId, existingWarsByNationId, legalOpponentIdsByNationId, lookupByNationId, rows, state, traceByNationId]);
  const rowByNationId = useMemo(() => new Map(rows.map((row) => [row.nationId, row])), [rows]);
  const effectiveNationById = useMemo(() => new Map(rows.map((row) => [row.nationId, applyBlitzNationEdit(row, state.nationEditsById[row.nationId])])), [rows, state.nationEditsById]);
  const rowSelection = useMemo<TableRowSelection>(() => ({
    selectedIds: selectedNationIds,
    onSelectedIdsChange: onSelectedNationIdsChange,
    selectedRowClassName: "bg-transparent",
    showRowNumber: false,
  }), [onSelectedNationIdsChange, selectedNationIds]);
  const getRowId = useCallback((row: JSONValue[]) => Number(row[9]), []);
  const resolveRowClassName = useCallback(() => "!bg-transparent hover:!bg-transparent", []);
  const resolveRowContainerClassName = useCallback((row: JSONValue[]) => {
    const nationId = Number(row[9]);
    const isHoveredRow = hoveredNationId === nationId;
    const isOffensiveFighting = hoveredOffensiveFightingIds.has(nationId);
    const isDefensiveFighting = hoveredDefensiveFightingIds.has(nationId);
    const isOffensiveRange = !isOffensiveFighting && hoveredOffensiveRangeIds.has(nationId);
    const isDefensiveRange = !isDefensiveFighting && hoveredDefensiveRangeIds.has(nationId);
    const isBothRange = isOffensiveRange && isDefensiveRange;
    const isRelated = isHoveredRow || isOffensiveFighting || isDefensiveFighting || isOffensiveRange || isDefensiveRange;
    const shouldFade = hoveredNationId != null && !isRelated;
    return cn(
      "transition-colors border-l-4 border-l-transparent",
      selectedNationIds.has(nationId) ? "outline outline-1 outline-orange-400/70 outline-offset-[-1px]" : undefined,
      hasNationEdit(state, nationId) ? "shadow-[inset_0_0_0_1px_rgba(251,191,36,0.55)]" : undefined,
      isHoveredRow ? "shadow-[inset_0_0_0_1px_rgba(59,130,246,0.55)]" : undefined,
      isOffensiveFighting ? "border-l-red-500" : undefined,
      isDefensiveFighting ? "border-l-blue-500" : undefined,
      isBothRange ? "border-l-violet-400 border-dashed" : undefined,
      !isBothRange && isOffensiveRange ? "border-l-amber-400 border-dashed" : undefined,
      !isBothRange && isDefensiveRange ? "border-l-sky-400 border-dashed" : undefined,
      shouldFade ? "opacity-45" : undefined,
    );
  }, [hoveredDefensiveFightingIds, hoveredDefensiveRangeIds, hoveredNationId, hoveredOffensiveFightingIds, hoveredOffensiveRangeIds, selectedNationIds, state]);
  const resolveRowContainerStyle = useCallback((row: JSONValue[]) => buildMilitarizationProgressStyle(row), []);
  const handleRowMouseEnter = useCallback((event: React.MouseEvent<HTMLTableRowElement>) => {
    const nationId = Number(event.currentTarget.dataset.nationId);
    if (Number.isFinite(nationId) && nationId > 0) {
      onHoveredNationIdChange(nationId);
    }
  }, [onHoveredNationIdChange]);
  const handleRowMouseLeave = useCallback(() => {
    onHoveredNationIdChange(null);
  }, [onHoveredNationIdChange]);
  const resolveRowContainerProps = useCallback((row: JSONValue[]) => ({
    "data-nation-id": String(Number(row[9])),
    onMouseEnter: handleRowMouseEnter,
    onMouseLeave: handleRowMouseLeave,
    title: String(row[16] ?? "") || undefined,
  }), [handleRowMouseEnter, handleRowMouseLeave]);
  const renderNationRowDetails = useCallback(({ row }: { row: { id: TableRowId } }) => {
    const nationId = Number(row.id);
    const nation = rowByNationId.get(nationId);
    if (!nation) {
      return <div className="text-sm text-muted-foreground">Nation details are unavailable.</div>;
    }

    return (
      <NationReadOnlyDetails
        nation={nation}
        effectiveNation={effectiveNationById.get(nationId) ?? applyBlitzNationEdit(nation, state.nationEditsById[nationId])}
        edit={state.nationEditsById[nationId]}
        lookup={lookupByNationId.get(nationId)}
        side={side}
        assignmentsByNationId={assignmentsByNationId}
        existingWarsByNationId={existingWarsByNationId}
        manualWars={state.manualWars}
        lookupByNationId={lookupByNationId}
        onRemoveManualWar={onRemoveManualWar}
        onRemoveExistingWar={onRemoveExistingWar}
        onRemoveAssignment={onRemoveAssignment}
        canRemoveWarFacts={canRemoveWarFacts}
      />
    );
  }, [assignmentsByNationId, canRemoveWarFacts, effectiveNationById, existingWarsByNationId, lookupByNationId, onRemoveAssignment, onRemoveExistingWar, onRemoveManualWar, rowByNationId, side, state.manualWars, state.nationEditsById]);

  return (
    <section className="min-w-0 space-y-2">
      <h2 className="text-base font-semibold">{title}</h2>
      {rows.length === 0 ? (
        <div className="border border-dashed border-border/70 px-3 py-4 text-sm text-muted-foreground">No rows.</div>
      ) : (
        <InMemoryDataTable
          columnsInfo={NATION_COLUMNS}
          data={tableData}
          getRowId={getRowId}
          rowSelection={rowSelection}
          showExports
          expandedRowIds={expandedRowIds}
          onExpandedRowIdsChange={onExpandedRowIdsChange}
          rowClassName={resolveRowClassName}
          rowContainerClassName={resolveRowContainerClassName}
          rowContainerStyle={resolveRowContainerStyle}
          rowContainerProps={resolveRowContainerProps}
          renderRowDetails={renderNationRowDetails}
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

function parseWarPolicyOrdinal(value: string): string {
  const normalized = value.trim().toLowerCase().replace(/_/g, " ");
  if (!normalized) {
    return "";
  }

  const ordinal = WAR_POLICY_LABELS.findIndex((label) => label.toLowerCase() === normalized);
  if (ordinal >= 0) {
    return String(ordinal);
  }

  const optionOrdinal = WAR_POLICY_OPTIONS.findIndex((label) => label.toLowerCase().replace(/_/g, " ") === normalized);
  return optionOrdinal >= 0 ? String(optionOrdinal) : "";
}

function parseNationIdTable(table: { cells?: unknown[][] } | null | undefined): number[] {
  const rows = Array.isArray(table?.cells) ? table.cells.slice(1) : [];
  return rows.flatMap((row) => {
    const id = Number(Array.isArray(row) ? row[0] : NaN);
    return Number.isFinite(id) && id > 0 ? [Math.trunc(id)] : [];
  });
}

function mergeLookupMaps(...maps: readonly Map<number, BlitzNationLookupRow>[]): Map<number, BlitzNationLookupRow> {
  const merged = new Map<number, BlitzNationLookupRow>();
  maps.forEach((map) => {
    map.forEach((value, key) => {
      merged.set(key, value);
    });
  });
  return merged;
}

function findNationOverlap(left: readonly BlitzNationRow[], right: readonly BlitzNationRow[]): number[] {
  const rightIds = new Set(right.map((nation) => nation.nationId));
  return Array.from(new Set(left
    .map((nation) => nation.nationId)
    .filter((nationId) => rightIds.has(nationId))))
    .sort((a, b) => a - b);
}

function formatOverlapError(overlapIds: readonly number[], lookupByNationId: Map<number, BlitzNationLookupRow>): string {
  const sample = overlapIds
    .slice(0, 12)
    .map((nationId) => formatNationLabel(nationId, lookupByNationId))
    .join(", ");
  const suffix = overlapIds.length > 12 ? ` and ${overlapIds.length - 12} more` : "";
  return `Attacker and defender populations cannot overlap. Remove: ${sample}${suffix}`;
}

function parseHorizonTurns(value: string): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 1) {
    return 6;
  }

  return Math.min(12, Math.trunc(parsed));
}

function selectedSideIds(selectedNationIds: ReadonlySet<number>, rows: readonly BlitzNationRow[]): number[] {
  return rows.map((row) => row.nationId).filter((nationId) => selectedNationIds.has(nationId));
}

export default function BlitzPlannerPage() {
  const [state, dispatch] = useReducer(blitzPlannerReducer, undefined, createInitialBlitzPlannerState);
  const queryClient = useQueryClient();
  const { showDialog } = useDialog();
  const [lookupByNationId, setLookupByNationId] = useState<Map<number, BlitzNationLookupRow>>(new Map());
  const [lookupStatus, setLookupStatus] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [selectedNationIds, setSelectedNationIds] = useState<Set<number>>(new Set());
  const [hoveredNationId, setHoveredNationId] = useState<number | null>(null);
  const [rowMatchQuery, setRowMatchQuery] = useState("");
  const [initialStageOpen, setInitialStageOpen] = useState(true);
  const [bulkWarPolicy, setBulkWarPolicy] = useState("");
  const [bulkAvgInfra, setBulkAvgInfra] = useState("");
  const [bulkResetHour, setBulkResetHour] = useState("");
  const [bulkProjects, setBulkProjects] = useState("");
  const [bulkResearch, setBulkResearch] = useState("");
  const [bulkUnitMmr, setBulkUnitMmr] = useState("");
  const [bulkInitialBuyMmr, setBulkInitialBuyMmr] = useState("");
  const [expandedNationIds, setExpandedNationIds] = useState<TableRowId[]>([]);
  const [removedExistingWarIds, setRemovedExistingWarIds] = useState<Set<number>>(new Set());
  const [removedAssignmentKeys, setRemovedAssignmentKeys] = useState<Set<string>>(new Set());
  const [requestStatus, setRequestStatus] = useState<"idle" | "loading-tables" | "running">("idle");
  const [requestError, setRequestError] = useState<string | null>(null);
  const [traceFrameIndex, setTraceFrameIndex] = useState(0);

  const nationSetBreakdown = useMemo(() => getTypeBreakdown(CM, "Set<DBNation>"), []);
  const projectSetBreakdown = useMemo(() => getTypeBreakdown(CM, "Set<Project>"), []);
  const researchMapBreakdown = useMemo(() => getTypeBreakdown(CM, "Map<Research,Integer>"), []);
  const doubleBreakdown = useMemo(() => getTypeBreakdown(CM, "double"), []);
  const integerBreakdown = useMemo(() => getTypeBreakdown(CM, "Integer"), []);
  const mmrDoubleBreakdown = useMemo(() => getTypeBreakdown(CM, "MMRDouble"), []);
  const warPolicyBreakdown = useMemo(() => getTypeBreakdown(CM, "WarPolicy"), []);
  const activeResponse = useMemo(() => getActiveBlitzResponse(state), [state]);
  const runRequestJson = useMemo(() => JSON.stringify({
    ...buildBlitzPlanRequest(state, "run"),
    excludedWarIds: Array.from(removedExistingWarIds).sort((left, right) => left - right),
  }), [removedExistingWarIds, state]);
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
  const setBulkWarPolicyValue = useCallback((_key: string, value: string) => {
    setBulkWarPolicy(value);
  }, []);
  const setBulkAvgInfraValue = useCallback((_key: string, value: string) => {
    setBulkAvgInfra(value);
  }, []);
  const setBulkResetHourValue = useCallback((_key: string, value: string) => {
    setBulkResetHour(value);
  }, []);
  const setBulkProjectsValue = useCallback((_key: string, value: string) => {
    setBulkProjects(value);
  }, []);
  const setBulkResearchValue = useCallback((_key: string, value: string) => {
    setBulkResearch(value);
  }, []);
  const setBulkUnitMmrValue = useCallback((_key: string, value: string) => {
    setBulkUnitMmr(value);
  }, []);
  const setBulkInitialBuyMmrValue = useCallback((_key: string, value: string) => {
    setBulkInitialBuyMmr(value);
  }, []);
  const setHorizonTurnsValue = useCallback((_key: string, value: string) => {
    dispatch({ type: "set-text-field", field: "horizonTurns", value });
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
  const addManualWar = useCallback((draft: Partial<Omit<BlitzManualWarDraft, "id">>) => {
    dispatch({ type: "add-manual-war", draft });
  }, []);
  const removeManualWar = useCallback((id: string) => {
    dispatch({ type: "remove-manual-war", id });
  }, []);
  const removeExistingWar = useCallback((warId: number) => {
    setRemovedExistingWarIds((current) => new Set(current).add(warId));
  }, []);
  const removeAssignment = useCallback((declarerNationId: number, targetNationId: number) => {
    const key = `${declarerNationId}:${targetNationId}`;
    setRemovedAssignmentKeys((current) => new Set(current).add(key));
  }, []);
  const keepRunAssignments = useCallback(() => {
    dispatch({ type: "keep-run-assignments" });
  }, []);
  const loadInitialTables = useCallback(async () => {
    setRequestStatus("loading-tables");
    setRequestError(null);
    try {
      const [attackerResult, defenderResult, warsResult] = await Promise.all([
        queryClient.fetchQuery(bulkQueryOptions(TABLE.endpoint, createBlitzInitialNationTableArgs(state.attackers), undefined, 30, 10)),
        queryClient.fetchQuery(bulkQueryOptions(TABLE.endpoint, createBlitzInitialNationTableArgs(state.defenders), undefined, 30, 10)),
        state.includeExistingWars
          ? queryClient.fetchQuery(bulkQueryOptions(WARS_BETWEEN.endpoint, createBlitzExistingWarsArgs(state.attackers, state.defenders), undefined, 30, 10))
          : Promise.resolve(null),
      ]);
      const attackers = parseBlitzInitialNationTable(attackerResult.data);
      const defenders = parseBlitzInitialNationTable(defenderResult.data);
      const lookup = mergeLookupMaps(attackers.lookupByNationId, defenders.lookupByNationId);
      const overlapIds = findNationOverlap(attackers.rows, defenders.rows);

      if (attackers.rows.length === 0) {
        throw new Error("Attacker selection returned no nations.");
      }
      if (defenders.rows.length === 0) {
        throw new Error("Defender selection returned no nations.");
      }
      if (overlapIds.length > 0) {
        throw new Error(formatOverlapError(overlapIds, lookup));
      }

      const existingWars = state.includeExistingWars ? parseBlitzExistingWarsTable(warsResult?.data) : [];
      const response = createBlitzInitialTableResponse({
        attackerRows: attackers.rows,
        defenderRows: defenders.rows,
        existingWars,
        horizonTurns: parseHorizonTurns(state.horizonTurns),
      });

      setLookupByNationId(lookup);
      setLookupStatus("ready");
      setLookupError(null);
      setTraceFrameIndex(0);
      setExpandedNationIds([]);
      setRemovedExistingWarIds(new Set());
      setRemovedAssignmentKeys(new Set());
      setInitialStageOpen(false);
      dispatch({
        type: "apply-response",
        mode: "preview",
        response,
      });
    } catch (error) {
      setRequestError(error instanceof Error ? error.message : String(error));
    } finally {
      setRequestStatus("idle");
    }
  }, [queryClient, state.attackers, state.defenders, state.horizonTurns, state.includeExistingWars]);
  const runPlanner = useCallback(async () => {
    setRequestStatus("running");
    setRequestError(null);
    try {
      const result = await queryClient.fetchQuery(bulkQueryOptions(BLITZPLAN.endpoint, { request: runRequestJson }, undefined, 30, 10));
      if (!result.data) {
        throw new Error("Planner returned no data");
      }
      setTraceFrameIndex(0);
      setRemovedAssignmentKeys(new Set());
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
  const canRemoveWarFacts = traceFrameIndex === 0;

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
  const applyBulkForceActive = useCallback((value: BlitzForceActiveValue) => {
    dispatch({ type: "set-nation-edit-field-bulk", nationIds: selectedNationIdList, field: "forceActive", value });
  }, [selectedNationIdList]);
  const expandSelectedToCaps = useCallback(() => {
    dispatch({ type: "set-selected-unit-counts-to-caps", nationIds: selectedNationIdList });
  }, [selectedNationIdList]);
  const applyBulkOverrides = useCallback(() => {
    if (bulkWarPolicy.trim()) {
      dispatch({ type: "set-nation-edit-field-bulk", nationIds: selectedNationIdList, field: "policyOrdinal", value: parseWarPolicyOrdinal(bulkWarPolicy) });
    }
    if (bulkAvgInfra.trim()) {
      const parsed = Number(bulkAvgInfra);
      dispatch({ type: "set-nation-edit-field-bulk", nationIds: selectedNationIdList, field: "avgInfraCents", value: Number.isFinite(parsed) ? String(Math.round(parsed * 100)) : "" });
    }
    if (bulkResetHour.trim()) {
      dispatch({ type: "set-nation-edit-field-bulk", nationIds: selectedNationIdList, field: "resetHour", value: bulkResetHour });
    }
    if (bulkProjects.trim()) {
      dispatch({ type: "replace-nation-bit-field-bulk", nationIds: selectedNationIdList, field: "projectBits", value: parseProjectBitsInput(bulkProjects) });
    }
    if (bulkResearch.trim()) {
      dispatch({ type: "replace-nation-bit-field-bulk", nationIds: selectedNationIdList, field: "researchBits", value: parseResearchBitsInput(bulkResearch) });
    }
    if (bulkUnitMmr.trim()) {
      dispatch({ type: "set-nation-mmr-field-bulk", nationIds: selectedNationIdList, bucket: "unitCounts", value: bulkUnitMmr });
    }
    if (bulkInitialBuyMmr.trim()) {
      dispatch({ type: "set-nation-mmr-field-bulk", nationIds: selectedNationIdList, bucket: "unitsBoughtToday", value: bulkInitialBuyMmr });
    }
  }, [bulkAvgInfra, bulkInitialBuyMmr, bulkProjects, bulkResearch, bulkResetHour, bulkUnitMmr, bulkWarPolicy, selectedNationIdList]);
  const clearSelectedOverrides = useCallback(() => {
    dispatch({ type: "clear-nation-edits", nationIds: selectedNationIdList });
  }, [selectedNationIdList]);
  const handleSelectedNationIdsChange = useCallback((ids: Set<string | number>) => {
    setSelectedNationIds(normalizeSelectedIds(ids));
  }, []);
  const handleExpandedNationIdsChange = useCallback((ids: TableRowId[]) => {
    setExpandedNationIds(ids);
  }, []);
  const handleInitialStageToggle = useCallback((event: React.SyntheticEvent<HTMLDetailsElement>) => {
    setInitialStageOpen(event.currentTarget.open);
  }, []);
  const handleIncludeExistingWarsChange = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    setBooleanField("includeExistingWars", event.target.checked);
  }, [setBooleanField]);
  const handleAssume5553BuildingsChange = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    setBooleanField("assume5553Buildings", event.target.checked);
  }, [setBooleanField]);
  const handleCaptureTraceChange = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    setBooleanField("captureTrace", event.target.checked);
  }, [setBooleanField]);
  const handleTraceFrameIndexChange = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    setTraceFrameIndex(Number(event.target.value));
  }, []);
  const handleActivityMenuClick = useCallback((event: React.MouseEvent<HTMLDivElement>) => {
    const nextValue = event.currentTarget.dataset.forceActive as BlitzForceActiveValue | undefined;
    if (nextValue) {
      applyBulkForceActive(nextValue);
    }
  }, [applyBulkForceActive]);
  const handleSideModeChange = useCallback((value: string) => {
    setOrdinalField("sideModeOrdinal", Number(value));
  }, [setOrdinalField]);
  const handleRebuyModeChange = useCallback((value: string) => {
    setOrdinalField("rebuyModeOrdinal", Number(value));
  }, [setOrdinalField]);

  const assignments = useMemo(() => (activeResponse?.assignments ?? []).filter((assignment) => !removedAssignmentKeys.has(`${assignment.declarerNationId}:${assignment.targetNationId}`)), [activeResponse?.assignments, removedAssignmentKeys]);
  const existingWars = useMemo(() => (activeResponse?.existingWars ?? []).filter((war) => !removedExistingWarIds.has(war.warId)), [activeResponse?.existingWars, removedExistingWarIds]);
  const attackerAssignments = useMemo(() => buildAssignmentLookup(assignments, "attackers"), [assignments]);
  const defenderAssignments = useMemo(() => buildAssignmentLookup(assignments, "defenders"), [assignments]);
  const attackerExistingWars = useMemo(() => buildExistingWarLookup(existingWars, attackerRows), [attackerRows, existingWars]);
  const defenderExistingWars = useMemo(() => buildExistingWarLookup(existingWars, defenderRows), [defenderRows, existingWars]);
  const legalOpponentIdsByNationId = useMemo(() => buildLegalOpponentLookup(activeResponse), [activeResponse]);
  const directedLegalOpponentIds = useMemo(() => buildDirectedLegalOpponentLookups(activeResponse), [activeResponse]);
  const hoveredOffensiveFightingIds = useMemo(() => {
    if (!hoveredNationId) {
      return new Set<number>();
    }

    const next = new Set<number>();
    assignments.forEach((assignment) => {
      if (assignment.declarerNationId === hoveredNationId) {
        next.add(assignment.targetNationId);
      }
    });
    existingWars.forEach((war) => {
      if (war.attackerNationId === hoveredNationId) {
        next.add(war.defenderNationId);
      }
    });
    return next;
  }, [assignments, existingWars, hoveredNationId]);
  const hoveredDefensiveFightingIds = useMemo(() => {
    if (!hoveredNationId) {
      return new Set<number>();
    }

    const next = new Set<number>();
    assignments.forEach((assignment) => {
      if (assignment.targetNationId === hoveredNationId) {
        next.add(assignment.declarerNationId);
      }
    });
    existingWars.forEach((war) => {
      if (war.defenderNationId === hoveredNationId) {
        next.add(war.attackerNationId);
      }
    });
    return next;
  }, [assignments, existingWars, hoveredNationId]);
  const hoveredOffensiveRangeIds = useMemo(
    () => new Set(hoveredNationId ? Array.from(directedLegalOpponentIds.offensive.get(hoveredNationId) ?? []).filter((nationId) => !hoveredOffensiveFightingIds.has(nationId)) : []),
    [directedLegalOpponentIds.offensive, hoveredNationId, hoveredOffensiveFightingIds],
  );
  const hoveredDefensiveRangeIds = useMemo(
    () => new Set(hoveredNationId ? Array.from(directedLegalOpponentIds.defensive.get(hoveredNationId) ?? []).filter((nationId) => !hoveredDefensiveFightingIds.has(nationId)) : []),
    [directedLegalOpponentIds.defensive, hoveredDefensiveFightingIds, hoveredNationId],
  );
  const tsvResponse = useMemo(() => activeResponse ? { ...activeResponse, assignments } : null, [activeResponse, assignments]);
  const tsvText = useMemo(() => buildBlitzSheetTsv(tsvResponse, lookupByNationId), [lookupByNationId, tsvResponse]);
  const canKeepRunAssignments = Boolean(state.runResponse?.assignments.length);
  const hasTables = attackerRows.length > 0 || defenderRows.length > 0;
  const warningCount = (activeResponse?.warnings.length ?? 0) + (activeResponse?.diagnostics.length ?? 0);
  const selectedAttackers = useMemo(() => selectedSideIds(selectedNationIds, attackerRows), [attackerRows, selectedNationIds]);
  const selectedDefenders = useMemo(() => selectedSideIds(selectedNationIds, defenderRows), [defenderRows, selectedNationIds]);
  const allRowsExpanded = hasTables && expandedNationIds.length >= nationRows.length;
  const toggleAllRowsExpanded = useCallback(() => {
    setExpandedNationIds((current) => current.length >= nationRows.length ? [] : nationRows.map((nation) => nation.nationId));
  }, [nationRows]);
  const declareSelectedManualWars = useCallback((direction: "offensive" | "defensive") => {
    if (selectedAttackers.length === 0 || selectedDefenders.length === 0) {
      showDialog("Invalid Declaration", "Select at least one attacker row and one defender row.");
      return;
    }

    const declarerIds = direction === "offensive" ? selectedAttackers : selectedDefenders;
    const targetIds = direction === "offensive" ? selectedDefenders : selectedAttackers;
    const drafts: Partial<Omit<BlitzManualWarDraft, "id">>[] = [];
    const invalidPairs: string[] = [];
    const duplicatePairs: string[] = [];
    const existingWarKeys = new Set(state.manualWars
      .map((war) => `${Number(war.declarerNationId)}:${Number(war.targetNationId)}`));
    const activeWarPairKeys = new Set(existingWars.flatMap((war) => [
      `${war.attackerNationId}:${war.defenderNationId}`,
      `${war.defenderNationId}:${war.attackerNationId}`,
    ]));

    declarerIds.forEach((declarerNationId) => {
      targetIds.forEach((targetNationId) => {
        const key = `${declarerNationId}:${targetNationId}`;
        if (declarerNationId === targetNationId || activeWarPairKeys.has(key)) {
          invalidPairs.push(`${formatNationLabel(declarerNationId, lookupByNationId)} -> ${formatNationLabel(targetNationId, lookupByNationId)}`);
          return;
        }
        if (existingWarKeys.has(key)) {
          duplicatePairs.push(`${formatNationLabel(declarerNationId, lookupByNationId)} -> ${formatNationLabel(targetNationId, lookupByNationId)}`);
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
    if (duplicatePairs.length > 0) {
      showDialog("Invalid Declaration", `Already assigned:\n${duplicatePairs.slice(0, 12).join("\n")}`);
      return;
    }

    drafts.forEach(addManualWar);
  }, [addManualWar, existingWars, lookupByNationId, selectedAttackers, selectedDefenders, showDialog, state.manualWars]);
  const handleDeclareMenuClick = useCallback((event: React.MouseEvent<HTMLDivElement>) => {
    const direction = event.currentTarget.dataset.direction === "defensive" ? "defensive" : "offensive";
    declareSelectedManualWars(direction);
  }, [declareSelectedManualWars]);

  return (
    <div className="mx-auto flex w-full max-w-384 flex-col gap-3 px-3 pb-6 pt-3 sm:px-4">
      <details
        className="rounded-sm border border-border/70 bg-background p-2.5"
        open={initialStageOpen}
        onToggle={handleInitialStageToggle}
      >
        <summary className="cursor-pointer text-sm font-semibold">Stage 1: populations</summary>
        <div className="mt-2.5 space-y-2.5">
          <div className="grid gap-2.5 lg:grid-cols-2">
            <FieldShell label="Attackers Expression">
              <ArgInput argName="attackers" breakdown={nationSetBreakdown} initialValue={state.attackers} setOutputValue={setSelectorValue} forceMountAll />
            </FieldShell>
            <FieldShell label="Defenders Expression">
              <ArgInput argName="defenders" breakdown={nationSetBreakdown} initialValue={state.defenders} setOutputValue={setSelectorValue} forceMountAll />
            </FieldShell>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2 rounded-sm border border-border/70 px-2 py-1 text-sm">
              <Input type="checkbox" checked={state.includeExistingWars} onChange={handleIncludeExistingWarsChange} />
              Include existing wars
            </label>
            <Button size="sm" onClick={loadInitialTables} disabled={requestStatus !== "idle"}>
              {requestStatus === "loading-tables" ? "Building..." : "Build tables"}
            </Button>
            {lookupStatus === "error" ? <Badge variant="destructive">{lookupError ?? "Lookup error"}</Badge> : null}
          </div>
        </div>
      </details>

      {hasTables ? (
        <section className="space-y-2 rounded-sm border border-border/70 bg-background p-2.5">
          <div className="grid gap-2 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
            <div className="grid gap-2">
              <div className="rounded-sm border border-border/70 bg-muted/10 p-2">
                <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">Select rows</div>
                <div className="flex flex-wrap items-end gap-1.5">
                  <div className="inline-flex overflow-hidden rounded-sm border border-border/70">
                    <Button size="sm" variant="ghost" className="rounded-none px-2.5" onClick={selectVisibleNationRows} disabled={nationRows.length === 0}>Select all</Button>
                    <Button size="sm" variant="ghost" className="rounded-none border-l border-border/70 px-2.5" onClick={clearSelectedNationRows} disabled={selectedNationIds.size === 0}>Clear</Button>
                  </div>
                  <div className="min-w-[18rem] flex-1">
                    <FieldShell label="Nation / alliance / id">
                      <ArgInput argName="match" breakdown={nationSetBreakdown} initialValue={rowMatchQuery} setOutputValue={setRowMatchSelectorValue} displayMode="focus-pane" forceMountAll />
                    </FieldShell>
                  </div>
                  <Button size="sm" variant="outline" onClick={selectMatchedNationRows} disabled={nationRows.length === 0}>Select matches</Button>
                </div>
              </div>

              <div className="rounded-sm border border-border/70 bg-muted/10 p-2">
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                  <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">Override selected rows</div>
                  <Button size="sm" onClick={applyBulkOverrides} disabled={selectedNationIds.size === 0}>Apply overrides</Button>
                </div>
                <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
                  <FieldShell label="Activity">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button size="sm" variant="outline" className="w-full justify-between rounded-sm">Set activity</Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="start" className="w-44">
                        <DropdownMenuItem data-force-active="TRUE" onClick={handleActivityMenuClick} disabled={selectedNationIds.size === 0}>Force active</DropdownMenuItem>
                        <DropdownMenuItem data-force-active="FALSE" onClick={handleActivityMenuClick} disabled={selectedNationIds.size === 0}>Force inactive</DropdownMenuItem>
                        <DropdownMenuItem data-force-active="AUTO" onClick={handleActivityMenuClick} disabled={selectedNationIds.size === 0}>Unset override</DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </FieldShell>

                  <FieldShell label="War Policy">
                    <ArgInput argName="policy" breakdown={warPolicyBreakdown} initialValue={bulkWarPolicy} setOutputValue={setBulkWarPolicyValue} displayMode="focus-pane" />
                  </FieldShell>

                  <FieldShell label="Avg Infra">
                    <ArgInput argName="infra" breakdown={doubleBreakdown} initialValue={bulkAvgInfra} setOutputValue={setBulkAvgInfraValue} displayMode="focus-pane" />
                  </FieldShell>

                  <FieldShell label="Reset Hour">
                    <ArgInput argName="reset-hour" breakdown={integerBreakdown} initialValue={bulkResetHour} setOutputValue={setBulkResetHourValue} displayMode="focus-pane" />
                  </FieldShell>

                  <FieldShell label="Projects">
                    <ArgInput argName="projects" breakdown={projectSetBreakdown} initialValue={bulkProjects} setOutputValue={setBulkProjectsValue} displayMode="focus-pane" />
                  </FieldShell>

                  <FieldShell label="Research">
                    <ArgInput argName="research" breakdown={researchMapBreakdown} initialValue={bulkResearch} setOutputValue={setBulkResearchValue} displayMode="focus-pane" />
                  </FieldShell>

                  <FieldShell label="Set Unit MMR">
                    <ArgInput argName="unit-mmr" breakdown={mmrDoubleBreakdown} initialValue={bulkUnitMmr} setOutputValue={setBulkUnitMmrValue} displayMode="focus-pane" />
                  </FieldShell>

                  <FieldShell label="Set Buys Used MMR">
                    <ArgInput argName="buy-mmr" breakdown={mmrDoubleBreakdown} initialValue={bulkInitialBuyMmr} setOutputValue={setBulkInitialBuyMmrValue} displayMode="focus-pane" />
                  </FieldShell>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <Button size="sm" variant="outline" onClick={expandSelectedToCaps} disabled={selectedNationIds.size === 0}>Max units</Button>
                  <Button size="sm" variant="outline" onClick={clearSelectedOverrides} disabled={selectedNationIds.size === 0}>Reset selected overrides</Button>
                </div>
              </div>
            </div>

            <div className="grid gap-2">
              <div className="rounded-sm border border-border/70 bg-muted/10 p-2">
                <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">Plan run settings</div>
                <div className="grid gap-2 md:grid-cols-3">
                  <FieldShell label="Side Mode">
                    <CompactSegmentedControl ariaLabel="Blitz side mode" value={String(state.sideModeOrdinal)} options={SIDE_MODE_CONTROL_OPTIONS} onChange={handleSideModeChange} />
                  </FieldShell>
                  <FieldShell label="Initial Rebuy">
                    <CompactSegmentedControl ariaLabel="Initial rebuy" value={String(state.rebuyModeOrdinal)} options={REBUY_MODE_CONTROL_OPTIONS} onChange={handleRebuyModeChange} />
                  </FieldShell>
                  <FieldShell label="Simulate turns">
                    <ArgInput argName="turns" breakdown={integerBreakdown} initialValue={state.horizonTurns} setOutputValue={setHorizonTurnsValue} displayMode="focus-pane" />
                  </FieldShell>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                  <label className="flex items-center gap-2 rounded-sm border border-border/70 px-2 py-1">
                    <Input type="checkbox" checked={state.assume5553Buildings} onChange={handleAssume5553BuildingsChange} />
                    Assume 5553 buildings
                  </label>
                  <label className="flex items-center gap-2 rounded-sm border border-border/70 px-2 py-1">
                    <Input type="checkbox" checked={state.captureTrace} onChange={handleCaptureTraceChange} />
                    Capture trace
                  </label>
                </div>
              </div>

              <div className="rounded-sm border border-border/70 bg-muted/10 p-2">
                <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">Execute declarations</div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button size="sm">Declare</Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start" className="w-44">
                      <DropdownMenuItem data-direction="offensive" onClick={handleDeclareMenuClick}>Offensive declarations</DropdownMenuItem>
                      <DropdownMenuItem data-direction="defensive" onClick={handleDeclareMenuClick}>Defensive declarations</DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                  <Button size="sm" variant="outline" onClick={toggleAllRowsExpanded} disabled={nationRows.length === 0}>{allRowsExpanded ? "Collapse rows" : "Expand rows"}</Button>
                  <Button size="sm" onClick={runPlanner} disabled={requestStatus !== "idle"}>{requestStatus === "running" ? "Running..." : "Run planner"}</Button>
                  {canKeepRunAssignments ? <Button size="sm" variant="outline" onClick={keepRunAssignments}>Use planner assignments as draft</Button> : null}
                  {assignments.length > 0 ? <CopyToClipboard text="Copy TSV" copy={tsvText} /> : null}
                </div>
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
              onChange={handleTraceFrameIndexChange}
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
            legalOpponentIdsByNationId={legalOpponentIdsByNationId}
            traceByNationId={traceByNationId}
            selectedNationIds={selectedNationIds}
            onSelectedNationIdsChange={handleSelectedNationIdsChange}
            hoveredNationId={hoveredNationId}
            hoveredOffensiveFightingIds={hoveredOffensiveFightingIds}
            hoveredDefensiveFightingIds={hoveredDefensiveFightingIds}
            hoveredOffensiveRangeIds={hoveredOffensiveRangeIds}
            hoveredDefensiveRangeIds={hoveredDefensiveRangeIds}
            onHoveredNationIdChange={setHoveredNationId}
            onRemoveManualWar={removeManualWar}
            onRemoveExistingWar={removeExistingWar}
            onRemoveAssignment={removeAssignment}
            canRemoveWarFacts={canRemoveWarFacts}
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
            legalOpponentIdsByNationId={legalOpponentIdsByNationId}
            traceByNationId={traceByNationId}
            selectedNationIds={selectedNationIds}
            onSelectedNationIdsChange={handleSelectedNationIdsChange}
            hoveredNationId={hoveredNationId}
            hoveredOffensiveFightingIds={hoveredOffensiveFightingIds}
            hoveredDefensiveFightingIds={hoveredDefensiveFightingIds}
            hoveredOffensiveRangeIds={hoveredOffensiveRangeIds}
            hoveredDefensiveRangeIds={hoveredDefensiveRangeIds}
            onHoveredNationIdChange={setHoveredNationId}
            onRemoveManualWar={removeManualWar}
            onRemoveExistingWar={removeExistingWar}
            onRemoveAssignment={removeAssignment}
            canRemoveWarFacts={canRemoveWarFacts}
            expandedRowIds={expandedNationIds}
            onExpandedRowIdsChange={handleExpandedNationIdsChange}
          />
        </div>
      ) : null}

      {warningCount > 0 ? <WarningDisclosure warnings={activeResponse?.warnings ?? []} diagnostics={activeResponse?.diagnostics ?? []} lookupByNationId={lookupByNationId} /> : null}
    </div>
  );
}
