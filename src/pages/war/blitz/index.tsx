import React, { useCallback, useDeferredValue, useEffect, useMemo, useReducer, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";

import ArgInput from "@/components/cmd/ArgInput";
import { useDialog } from "@/components/layout/DialogContext";
import Badge from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CompactSegmentedControl } from "@/components/ui/compact-segmented-control";
import CopyToClipboard from "@/components/ui/copytoclipboard";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import Color from "@/components/renderer/Color";
import { BLITZPLAN, TABLE } from "@/lib/endpoints";
import type { JSONValue } from "@/lib/internaltypes";
import { bulkQueryOptions } from "@/lib/queries";
import {
  acronymFromIdentifier,
  clamp,
  cn,
  formatActivityBp,
  formatDecimal,
  formatInactiveMinutes,
  formatWholeNumber,
  percentOfCap,
  titleCaseFromIdentifier,
} from "@/lib/utils";
import type { BlitzMilitaryRules } from "@/lib/apitypes";
import { COMMANDS } from "@/lib/commands";
import type { ConfigColumns, TableRowSelection } from "@/pages/custom_table/DataTable";
import type { TableRowId } from "@/pages/custom_table/grid/types";
import { InMemoryDataTable } from "@/pages/custom_table/InMemoryDataTable";
import { CM, getTypeBreakdown } from "@/utils/Command";

import {
  applyBlitzNationEdit,
  dailyBuyCapForMmr,
  decodeProjectBits,
  formatResearchBits,
  parseProjectBitsInput,
  parseResearchBitsInput,
  type BlitzEffectiveNationMathView,
  type BlitzNationEditMathView,
} from "./blitzNationMath";

import {
  BLITZ_REBUY_MODE_LABELS,
  BLITZ_SIDE_MODE_LABELS,
  MILITARY_UNIT_LABELS,
  NATION_COLOR_LABELS,
  WAR_POLICY_LABELS,
  labelFromOrdinal,
  type BlitzAssignedWar,
  type BlitzExistingWar,
  type BlitzNationReplayState,
  type BlitzNationRow,
  type BlitzPlanRequest,
  type BlitzPlanResponse,
  type BlitzWarReplayState,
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
  parseBlitzPlannerSearchParamState,
  writeBlitzPlannerSearchParamState,
  type BlitzForceActiveValue,
  type BlitzManualWarDraft,
  type BlitzPlannerState,
} from "./blitzState";
import {
  buildOpponentLookupFromFacts,
  buildWarFactLookup,
  computeLocalLegalEdges,
  countDraftSlotUse,
  directedWarKey,
  formatLocalBlockReason,
  formatNationLabel,
  type BlitzNationLabel,
  type DirectedWarFact,
  type LegalEdgeBlockReason,
  type LocalLegalEdges,
} from "./blitzLegality";
import { useBlitzRowHover } from "./useBlitzRowHover";

const EMPTY_NATION_ROWS: BlitzNationRow[] = [];
const NATION_URL_BASE = "https://politicsandwar.com/nation/id=";
const WAR_POLICY_OPTIONS = COMMANDS.options.WarPolicy?.options ?? WAR_POLICY_LABELS;
const SIDE_MODE_CONTROL_OPTIONS = BLITZ_SIDE_MODE_LABELS.map((label, index) => ({ value: String(index), label }));
const REBUY_MODE_CONTROL_OPTIONS = BLITZ_REBUY_MODE_LABELS.map((label, index) => ({ value: String(index), label }));
const DETAIL_UNIT_ORDINALS = [0, 1, 2, 3, 5, 6] as const;
const UNCAPPED_UNIT_ORDINALS = new Set<number>([5, 6]);
const UNIT_EMOJI_BY_ORDINAL: Record<number, string> = {
  0: "🪖",
  1: "⚙️",
  2: "✈️",
  3: "🚢",
  5: "🚀",
  6: "☢️",
};
const BLITZ_FULL_TABLE_ROW_THRESHOLD = 240;
// Roadmap §1.3: when a beige override clears the remaining turns, the swatch
// must reflect that the nation is no longer beige. The roadmap accepts gray as
// the simplest stand-in for "would be off beige" — pull the ordinals from the
// generated NationColor enum so a backend rename surfaces as a TS hint.
const BEIGE_COLOR_ORDINAL = NATION_COLOR_LABELS.indexOf("BEIGE");
const GRAY_COLOR_ORDINAL = NATION_COLOR_LABELS.indexOf("GRAY");

function effectiveColorOrdinal(nation: BlitzNationRow, effectiveBeigeTurns: number): number {
  if (effectiveBeigeTurns > 0) {
    return nation.colorOrdinal;
  }
  if (BEIGE_COLOR_ORDINAL >= 0 && GRAY_COLOR_ORDINAL >= 0 && nation.colorOrdinal === BEIGE_COLOR_ORDINAL) {
    return GRAY_COLOR_ORDINAL;
  }
  return nation.colorOrdinal;
}

function passthroughEffectiveNation(row: BlitzNationRow): BlitzEffectiveNationMathView {
  return {
    unitsByMilitaryUnitOrdinal: [...row.unitsByMilitaryUnitOrdinal],
    unitCapsByMilitaryUnitOrdinal: [...row.unitCapsByMilitaryUnitOrdinal],
    unitsBoughtTodayByMilitaryUnitOrdinal: [...row.unitsBoughtTodayByMilitaryUnitOrdinal],
    avgInfraCents: row.avgInfraCents,
    beigeTurns: row.beigeTurns,
    vmTurns: row.vmTurns,
    policyOrdinal: row.policyOrdinal,
    projectBits: row.projectBits,
    researchBits: row.researchBits,
    activeOrdinal: row.activeOrdinal,
  };
}

const BlitzRulesContext = React.createContext<BlitzMilitaryRules | null>(null);

function useBlitzRulesOrNull(): BlitzMilitaryRules | null {
  return React.useContext(BlitzRulesContext);
}

type BlitzNationEditsById = BlitzPlannerState["nationEditsById"];
type BlitzSelectorField = "attackers" | "defenders";
type BlitzRouteSearchParamOverrides = Partial<{
  attackers: string;
  defenders: string;
  includeExistingWars: boolean;
}>;

function parseIncludeExistingWarsSearchParam(searchParams: URLSearchParams, fallback: boolean): boolean {
  const rawValue = searchParams.get("includeExistingWars")?.trim().toLowerCase();
  if (!rawValue) {
    return fallback;
  }

  return rawValue !== "false" && rawValue !== "0";
}

function hasNationEdit(nationEditsById: BlitzPlannerState["nationEditsById"], nationId: number): boolean {
  const edit = nationEditsById[nationId];
  if (!edit) {
    return false;
  }

  return edit.forceActive !== "AUTO"
    || edit.policyOrdinal.trim() !== ""
    || edit.avgInfraCents.trim() !== ""
    || edit.resetHour.trim() !== ""
    || edit.clearBeige
    || edit.clearVacationMode
    || edit.projectBitsSet !== 0
    || edit.projectBitsClear !== 0
    || edit.researchBitsSet !== 0
    || edit.researchBitsClear !== 0
    || Object.values(edit.unitCounts).some((value) => value?.trim())
    || Object.values(edit.unitsBoughtToday).some((value) => value?.trim());
}

function formatActivityPercent(value: number): string {
  const formatted = formatActivityBp(value);
  return formatted ? `${formatted}%` : "unknown";
}

function FieldShell({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">{label}</Label>
      {children}
    </div>
  );
}

function toNationIdListLabel(ids: readonly number[], labelById: Map<number, BlitzNationLabel>): string {
  if (ids.length === 0) {
    return "";
  }

  return ids.map((id) => formatNationLabel(id, labelById)).join(", ");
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

  // 0% (weak) -> red (hue 0); 100% (strong) -> green (hue 120). Smooth red->yellow->green.
  const hue = Math.round(percent * 1.2);
  const strongColor = `hsla(${hue}, 78%, 44%, 0.24)`;
  const softColor = `hsla(${hue}, 78%, 44%, 0.12)`;

  return {
    backgroundImage: `linear-gradient(90deg, ${strongColor} 0%, ${softColor} ${percent}%, transparent ${percent}%, transparent 100%)`,
  };
}

function unitPercentStyle(percent: number): React.CSSProperties {
  const value = clamp(Number.isFinite(percent) ? percent : 0, 0, 100);
  // 0% (weak) -> red (hue 0); 100% (strong) -> green (hue 120). Smooth red->yellow->green.
  const hue = Math.round(value * 1.2);

  return {
    borderColor: `hsla(${hue}, 72%, 42%, 0.32)`,
    backgroundColor: `hsla(${hue}, 72%, 46%, 0.12)`,
    color: `hsl(${hue}, 72%, 30%)`,
  };
}

function isCappedUnit(ordinal: number, cap: number): boolean {
  return !UNCAPPED_UNIT_ORDINALS.has(ordinal) && Number.isFinite(cap) && cap > 0 && cap < 1_000_000_000;
}

function addWarFact(result: Map<string, DirectedWarFact>, fact: DirectedWarFact): void {
  if (!result.has(fact.key)) {
    result.set(fact.key, fact);
  }
}

function buildDirectedWarFacts(options: {
  existingWars: readonly BlitzExistingWar[];
  assignments: readonly BlitzAssignedWar[];
  manualWars: readonly BlitzManualWarDraft[];
}): DirectedWarFact[] {
  const result = new Map<string, DirectedWarFact>();
  options.existingWars.forEach((war) => {
    addWarFact(result, {
      key: directedWarKey(war.attackerNationId, war.defenderNationId),
      source: "existing",
      declarerNationId: war.attackerNationId,
      targetNationId: war.defenderNationId,
      warTypeOrdinal: war.warTypeOrdinal,
      warId: war.warId,
    });
  });

  options.assignments.forEach((assignment) => {
    addWarFact(result, {
      key: directedWarKey(assignment.declarerNationId, assignment.targetNationId),
      source: "assignment",
      declarerNationId: assignment.declarerNationId,
      targetNationId: assignment.targetNationId,
      warTypeOrdinal: assignment.warTypeOrdinal,
      assignmentSourceOrdinal: assignment.sourceOrdinal,
    });
  });

  options.manualWars.forEach((war) => {
    const declarerNationId = Number(war.declarerNationId);
    const targetNationId = Number(war.targetNationId);
    if (!Number.isFinite(declarerNationId) || !Number.isFinite(targetNationId) || declarerNationId <= 0 || targetNationId <= 0 || declarerNationId === targetNationId) {
      return;
    }

    addWarFact(result, {
      key: directedWarKey(declarerNationId, targetNationId),
      source: "manual",
      declarerNationId,
      targetNationId,
      warTypeOrdinal: war.warTypeOrdinal,
      manualWarId: war.id,
    });
  });

  return Array.from(result.values());
}

function buildTraceDirectedWarFacts(wars: readonly BlitzWarReplayState[]): DirectedWarFact[] {
  return wars.map((war) => ({
    key: directedWarKey(war.declarerNationId, war.targetNationId),
    source: "trace",
    declarerNationId: war.declarerNationId,
    targetNationId: war.targetNationId,
    warTypeOrdinal: war.warTypeOrdinal,
  }));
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
  nationEditsById: BlitzPlannerState["nationEditsById"];
  effectiveNationById: Map<number, BlitzEffectiveNationMathView>;
  lookupByNationId: Map<number, BlitzNationLabel>;
  fightingOpponentIdsByNationId: Map<number, number[]>;
  warFacts: readonly DirectedWarFact[];
  legalOpponentIdsByNationId: Map<number, number[]>;
  traceByNationId: Map<number, BlitzNationReplayState>;
  rules: BlitzMilitaryRules;
}): JSONValue[][] {
  const defensiveSlotCap = options.rules.defensiveSlotCap;
  // Precompute draft slot use across the war facts ONCE per call instead of
  // re-iterating warFacts per row (was O(rows × wars) before).
  const draftSlotUseByNationId = new Map<number, { offensive: number; defensive: number }>();
  options.warFacts.forEach((fact) => {
    if (fact.source === "existing") return;
    const declarerBucket = draftSlotUseByNationId.get(fact.declarerNationId) ?? { offensive: 0, defensive: 0 };
    declarerBucket.offensive += 1;
    draftSlotUseByNationId.set(fact.declarerNationId, declarerBucket);
    const targetBucket = draftSlotUseByNationId.get(fact.targetNationId) ?? { offensive: 0, defensive: 0 };
    targetBucket.defensive += 1;
    draftSlotUseByNationId.set(fact.targetNationId, targetBucket);
  });
  return options.rows.map((nation) => {
    const trace = options.traceByNationId.get(nation.nationId);
    const effectiveNation = options.effectiveNationById.get(nation.nationId) ?? applyBlitzNationEdit(nation, options.nationEditsById[nation.nationId], options.rules);
    const units = trace?.unitsByMilitaryUnitOrdinal ?? effectiveNation.unitsByMilitaryUnitOrdinal;
    const edit = options.nationEditsById[nation.nationId];
    const infra = trace?.cityInfra.length
      ? trace.cityInfra.reduce((total, value) => total + value, 0) / trace.cityInfra.length
      : effectiveNation.avgInfraCents / 100;
    const missiles = units[5] ?? 0;
    const nukes = units[6] ?? 0;
    const opponentIds = options.fightingOpponentIdsByNationId.get(nation.nationId) ?? [];
    const legalOpponentIds = options.legalOpponentIdsByNationId.get(nation.nationId) ?? [];
    const draftSlotUse = draftSlotUseByNationId.get(nation.nationId) ?? { offensive: 0, defensive: 0 };
    const usedOffensiveSlots = Math.max(0, Math.min(nation.maxOffensiveSlots, (nation.maxOffensiveSlots - nation.freeOffensiveSlots) + draftSlotUse.offensive));
    const usedDefensiveSlots = Math.max(0, Math.min(defensiveSlotCap, (defensiveSlotCap - nation.freeDefensiveSlots) + draftSlotUse.defensive));
    const effectiveVmTurns = Math.max(0, effectiveNation.vmTurns ?? 0);
    const offDefLabel = effectiveVmTurns > 0
      ? `VM:${effectiveVmTurns}`
      : `${usedOffensiveSlots}/${nation.maxOffensiveSlots}|${usedDefensiveSlots}/${defensiveSlotCap}`;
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
      offDefLabel,
      nation.nationId,
      nation.activityBp,
      militaryStrength(units),
      Boolean(edit?.forceActive && edit.forceActive !== "AUTO"),
      Boolean(edit?.avgInfraCents.trim()),
      Boolean(edit && (Object.values(edit.unitCounts).some((value) => value?.trim()) || Object.values(edit.unitsBoughtToday).some((value) => value?.trim()))),
      Boolean(edit && (edit.projectBitsSet || edit.projectBitsClear || edit.researchBitsSet || edit.researchBitsClear)),
      opponentLabel,
      effectiveColorOrdinal(nation, Math.max(0, effectiveNation.beigeTurns ?? 0)),
      Math.max(0, effectiveNation.beigeTurns ?? 0),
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
        const value = clamp(Number(props.value), 0, 100);
        return (
          <span className="inline-flex min-w-11 justify-center rounded-sm border px-1.5 py-0.5 text-[11px] font-semibold" style={unitPercentStyle(value)}>
            {String(props.text)}
          </span>
        );
      },
      "blitz-flagged-value": (props) => (
        <span title={props.edited ? String(props.title ?? "Edited override") : undefined}>
          {String(props.text)}{props.edited ? <span aria-label={String(props.title ?? "Edited override")}> *</span> : null}
        </span>
      ),
      "blitz-color": (props) => (
        <Color colorId={Number(props.colorOrdinal)} beigeTurns={Number(props.beigeTurns) || undefined} />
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
    title: "🎨",
    index: 17,
    sortable: true,
    draggable: true,
    width: 40,
    headerCellClassName: "text-center",
    cellClassName: "text-center",
    cell: (value, context) => ({
      view: {
        kind: "custom",
        rendererKey: "blitz-color",
        props: {
          colorOrdinal: Number(value),
          beigeTurns: Number(context.row[18] ?? 0),
        },
      },
      sortValue: Number(value),
      filterText: String(value),
      exportText: String(value),
    }),
  },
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
  warFactsByNationId,
  lookupByNationId,
  onRemoveManualWar,
  onRemoveExistingWar,
  onRemoveAssignment,
  canRemoveWarFacts,
}: {
  nation: BlitzNationRow;
  effectiveNation: BlitzEffectiveNationMathView;
  edit: BlitzNationEditMathView | undefined;
  warFactsByNationId: Map<number, DirectedWarFact[]>;
  lookupByNationId: Map<number, BlitzNationLabel>;
  onRemoveManualWar: (id: string) => void;
  onRemoveExistingWar: (warId: number) => void;
  onRemoveAssignment: (declarerNationId: number, targetNationId: number) => void;
  canRemoveWarFacts: boolean;
}) {
  const rules = useBlitzRulesOrNull();
  const militaryProjectOrdinals = rules?.militaryProjectOrdinals ?? [];
  const projectIndexByName = useMemo(() => {
    const options = COMMANDS.options.Project?.options ?? [];
    return new Map(options.map((name, index) => [name, index] as const));
  }, []);
  const rowWarFacts = warFactsByNationId.get(nation.nationId) ?? [];
  const projects = decodeProjectBits(effectiveNation.projectBits).filter((project) => {
    const ordinal = projectIndexByName.get(project);
    return ordinal != null && militaryProjectOrdinals.includes(ordinal);
  });
  const research = rules ? formatResearchBits(effectiveNation.researchBits, rules) : [];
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
    <div className="space-y-2 text-[12px]">
      <div className="flex flex-wrap items-center gap-1.5">
        <Badge variant="outline" className="rounded-sm border-sky-300/60 bg-sky-500/5 px-1.5 py-0 text-[11px]">
          {formatActivityPercent(nation.activityBp)}
        </Badge>
        {activityOverrideLabel ? (
          <Badge variant="outline" className="rounded-sm border-amber-300/70 bg-amber-500/10 px-1.5 py-0 text-[11px] text-amber-800 dark:text-amber-200">
            {activityOverrideLabel}
          </Badge>
        ) : null}
        <Badge variant="outline" className="rounded-sm border-stone-300/60 px-1.5 py-0 text-[11px]">
          Inactive {formatInactiveMinutes(nation.inactiveMinutes)}
        </Badge>
        <Badge variant="outline" className="rounded-sm border-violet-300/60 bg-violet-500/5 px-1.5 py-0 text-[11px]">
          {labelFromOrdinal(WAR_POLICY_LABELS, effectiveNation.policyOrdinal, `Policy ${effectiveNation.policyOrdinal}`)}
        </Badge>
        <Badge variant="outline" className="rounded-sm border-emerald-300/60 bg-emerald-500/5 px-1.5 py-0 text-[11px]">
          🏗️ {formatDecimal(effectiveNation.avgInfraCents / 100)}
        </Badge>
        <Badge variant="outline" className="rounded-sm border-orange-300/60 bg-orange-500/5 px-1.5 py-0 text-[11px]">
          Reset {formatResetLabel(nation, edit)}
        </Badge>
        {projects.map((project) => (
          <span key={project} title={titleCaseFromIdentifier(project)}>
            <Badge variant="outline" className="rounded-sm border-rose-300/60 bg-rose-500/5 px-1.5 py-0 text-[11px]">
              {acronymFromIdentifier(project)}
            </Badge>
          </span>
        ))}
        {research.map((entry) => (
          <Badge key={entry} variant="outline" className="rounded-sm border-indigo-300/60 bg-indigo-500/5 px-1.5 py-0 text-[11px]">
            {entry}
          </Badge>
        ))}
      </div>

      <div className="grid gap-x-2 gap-y-1 sm:grid-cols-[max-content_minmax(0,1fr)]">
        <div className="text-muted-foreground">Buy|Units</div>
        <div className="flex flex-wrap gap-1">
          {DETAIL_UNIT_ORDINALS.map((ordinal) => {
            const unitCap = effectiveNation.unitCapsByMilitaryUnitOrdinal[ordinal] ?? 0;
            const buyCap = rules ? dailyBuyCapForMmr(nation.cities, effectiveNation.projectBits, effectiveNation.researchBits, ordinal, rules) : 0;
            const buyUsed = effectiveNation.unitsBoughtTodayByMilitaryUnitOrdinal[ordinal] ?? 0;
            const units = effectiveNation.unitsByMilitaryUnitOrdinal[ordinal] ?? 0;
            const buyPercent = percentOfCap(buyUsed, buyCap);
            const unitPercentValue = isCappedUnit(ordinal, unitCap) ? percentOfCap(units, unitCap) : null;
            return (
              <span key={ordinal} className="inline-flex overflow-hidden rounded-sm border border-border text-[11px]" title={MILITARY_UNIT_LABELS[ordinal]}>
                <span className="bg-muted/70 px-1 py-0">{UNIT_EMOJI_BY_ORDINAL[ordinal]}</span>
                <span className="border-l border-border px-1 py-0 text-muted-foreground" style={buyPercent == null ? undefined : unitPercentStyle(buyPercent)}>
                  {buyCap > 0 ? `${formatWholeNumber(buyUsed)}/${formatWholeNumber(buyCap)}` : formatWholeNumber(buyUsed)}
                </span>
                <span className="border-l border-border px-1 py-0 font-medium" style={unitPercentValue == null ? undefined : unitPercentStyle(unitPercentValue)}>
                  {unitPercentValue == null ? formatWholeNumber(units) : `${formatWholeNumber(units)}/${formatWholeNumber(unitCap)}`}
                </span>
              </span>
            );
          })}
        </div>

        <div className="text-muted-foreground">Wars</div>
        <div className="flex flex-wrap gap-1.5">
          {rowWarFacts.length > 0 ? rowWarFacts.map((fact) => {
            const pairedId = fact.declarerNationId === nation.nationId ? fact.targetNationId : fact.declarerNationId;
            const direction = fact.declarerNationId === nation.nationId ? "off" : "def";
            const tone = fact.source === "existing"
              ? "border-stone-300/60 bg-stone-500/5"
              : fact.source === "manual"
                ? "border-amber-300/70 bg-amber-500/10"
                : fact.source === "assignment"
                  ? "border-sky-300/70 bg-sky-500/10"
                  : "border-emerald-300/70 bg-emerald-500/10";
            return (
              <Badge key={`${fact.source}-${fact.key}-${fact.warId ?? fact.manualWarId ?? ""}`} variant="outline" className={cn("gap-1.5 rounded-sm px-1.5 py-0 text-[11px]", tone)}>
                {direction} {formatNationLabel(pairedId, lookupByNationId)}
                {fact.source === "existing" ? <span className="text-muted-foreground">#{fact.warId}</span> : null}
                {fact.source === "assignment" && canRemoveWarFacts ? (
                  <button
                    type="button"
                    data-declarer-nation-id={fact.declarerNationId}
                    data-target-nation-id={fact.targetNationId}
                    className="text-muted-foreground hover:text-foreground"
                    onClick={handleRemoveAssignmentClick}
                  >
                    x
                  </button>
                ) : null}
                {fact.source === "manual" && fact.manualWarId && canRemoveWarFacts ? (
                  <button type="button" data-manual-war-id={fact.manualWarId} className="text-muted-foreground hover:text-foreground" onClick={handleRemoveManualWarClick}>x</button>
                ) : null}
                {fact.source === "existing" && fact.warId && canRemoveWarFacts ? (
                  <button type="button" data-war-id={fact.warId} className="text-muted-foreground hover:text-foreground" onClick={handleRemoveExistingWarClick}>x</button>
                ) : null}
              </Badge>
            );
          }) : <span className="text-muted-foreground">None</span>}
        </div>
      </div>
    </div>
  );
}

const NationTableSection = React.memo(function NationTableSection({
  title,
  rows,
  nationEditsById,
  effectiveNationById,
  lookupByNationId,
  fightingOpponentIdsByNationId,
  warFactsByNationId,
  warFacts,
  legalOpponentIdsByNationId,
  traceByNationId,
  selectedNationIds,
  onSelectedNationIdsChange,
  containerRef,
  onRemoveManualWar,
  onRemoveExistingWar,
  onRemoveAssignment,
  canRemoveWarFacts,
  expandedRowIds,
  onExpandedRowIdsChange,
}: {
  title: string;
  rows: readonly BlitzNationRow[];
  nationEditsById: BlitzNationEditsById;
  // Page-level effective state map. Computed once at the page level and
  // shared across both NationTableSection instances so we don't pay the
  // applyBlitzNationEdit cost three times per render.
  effectiveNationById: Map<number, BlitzEffectiveNationMathView>;
  lookupByNationId: Map<number, BlitzNationLabel>;
  fightingOpponentIdsByNationId: Map<number, number[]>;
  warFactsByNationId: Map<number, DirectedWarFact[]>;
  warFacts: readonly DirectedWarFact[];
  legalOpponentIdsByNationId: Map<number, number[]>;
  traceByNationId: Map<number, BlitzNationReplayState>;
  selectedNationIds: ReadonlySet<number>;
  onSelectedNationIdsChange: (ids: Set<TableRowId>) => void;
  // Ref consumed by `useBlitzRowHover` at the page level for delegated
  // pointer event handling. Hover styling is applied imperatively via DOM
  // class toggles, so this section never re-renders on hover.
  containerRef: React.RefObject<HTMLElement | null>;
  onRemoveManualWar: (id: string) => void;
  onRemoveExistingWar: (warId: number) => void;
  onRemoveAssignment: (declarerNationId: number, targetNationId: number) => void;
  canRemoveWarFacts: boolean;
  expandedRowIds: readonly TableRowId[];
  onExpandedRowIdsChange: (ids: TableRowId[]) => void;
}) {
  const rules = useBlitzRulesOrNull();
  const tableData = useMemo(() => rules ? createNationTableData({
    rows,
    nationEditsById,
    effectiveNationById,
    lookupByNationId,
    fightingOpponentIdsByNationId,
    warFacts,
    legalOpponentIdsByNationId,
    traceByNationId,
    rules,
  }) : [], [effectiveNationById, fightingOpponentIdsByNationId, legalOpponentIdsByNationId, lookupByNationId, nationEditsById, rows, rules, traceByNationId, warFacts]);
  const rowByNationId = useMemo(() => new Map(rows.map((row) => [row.nationId, row])), [rows]);
  const rowSelection = useMemo<TableRowSelection>(() => ({
    selectedIds: selectedNationIds,
    onSelectedIdsChange: onSelectedNationIdsChange,
    selectedRowClassName: "bg-transparent",
    showRowNumber: false,
  }), [onSelectedNationIdsChange, selectedNationIds]);
  const getRowId = useCallback((row: JSONValue[]) => Number(row[9]), []);
  const resolveRowClassName = useCallback(() => "!bg-transparent hover:!bg-transparent", []);
  // Hover styling is applied imperatively by useBlitzRowHover via class
  // toggles on the `data-blitz-row-nation-id` attribute. The static
  // selection / edit decoration is the only React-driven row chrome.
  const resolveRowContainerClassName = useCallback((row: JSONValue[]) => {
    const nationId = Number(row[9]);
    return cn(
      "border-l-4 border-l-transparent",
      selectedNationIds.has(nationId) ? "outline outline-1 outline-orange-400/70 outline-offset-[-1px]" : undefined,
      hasNationEdit(nationEditsById, nationId) ? "shadow-[inset_0_0_0_1px_rgba(251,191,36,0.55)]" : undefined,
    );
  }, [nationEditsById, selectedNationIds]);
  const resolveRowContainerStyle = useCallback((row: JSONValue[]) => buildMilitarizationProgressStyle(row), []);
  const resolveRowContainerProps = useCallback((row: JSONValue[]) => {
    const nationId = Number(row[9]);
    return {
      "data-blitz-row-nation-id": String(nationId),
      title: String(row[16] ?? "") || undefined,
    };
  }, []);
  const renderNationRowDetails = useCallback(({ row }: { row: { id: TableRowId } }) => {
    const nationId = Number(row.id);
    const nation = rowByNationId.get(nationId);
    if (!nation) {
      return <div className="text-sm text-muted-foreground">Nation details are unavailable.</div>;
    }

    return (
      <NationReadOnlyDetails
        nation={nation}
        effectiveNation={effectiveNationById.get(nationId) ?? (rules ? applyBlitzNationEdit(nation, nationEditsById[nationId], rules) : passthroughEffectiveNation(nation))}
        edit={nationEditsById[nationId]}
        warFactsByNationId={warFactsByNationId}
        lookupByNationId={lookupByNationId}
        onRemoveManualWar={onRemoveManualWar}
        onRemoveExistingWar={onRemoveExistingWar}
        onRemoveAssignment={onRemoveAssignment}
        canRemoveWarFacts={canRemoveWarFacts}
      />
    );
  }, [canRemoveWarFacts, effectiveNationById, lookupByNationId, nationEditsById, onRemoveAssignment, onRemoveExistingWar, onRemoveManualWar, rowByNationId, rules, warFactsByNationId]);

  return (
    <section ref={containerRef as React.RefObject<HTMLElement>} className="min-w-0 space-y-2">
      <h2 className="text-base font-semibold">{title}</h2>
      {rows.length === 0 ? (
        <div className="border border-dashed border-border/70 px-3 py-4 text-sm text-muted-foreground">No rows.</div>
      ) : (
        <InMemoryDataTable
          columnsInfo={NATION_COLUMNS}
          data={tableData}
          getRowId={getRowId}
          rowSelection={rowSelection}
          shortTableRowThreshold={BLITZ_FULL_TABLE_ROW_THRESHOLD}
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
});

function WarningDisclosure({
  warnings,
  diagnostics,
  lookupByNationId,
}: {
  warnings: BlitzWarning[];
  diagnostics: PlannerDiagnostic[];
  lookupByNationId: Map<number, BlitzNationLabel>;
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
  return activeResponse.nations
    .filter((nation) => sideIds.has(nation.nationId))
    .sort((left, right) => {
      if (right.score !== left.score) {
        return right.score - left.score;
      }
      if (right.cities !== left.cities) {
        return right.cities - left.cities;
      }
      return left.nationId - right.nationId;
    });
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

function availableSlotsAfterDrafts(nation: BlitzNationRow | undefined, warFacts: readonly DirectedWarFact[]): { offensive: number; defensive: number } {
  if (!nation) {
    return { offensive: 0, defensive: 0 };
  }

  const used = countDraftSlotUse(warFacts, nation.nationId);
  return {
    offensive: Math.max(0, nation.freeOffensiveSlots - used.offensive),
    defensive: Math.max(0, nation.freeDefensiveSlots - used.defensive),
  };
}

function formatPairLabel(declarerNationId: number, targetNationId: number, lookupByNationId: Map<number, BlitzNationLabel>): string {
  return `${formatNationLabel(declarerNationId, lookupByNationId)} -> ${formatNationLabel(targetNationId, lookupByNationId)}`;
}

function formatInvalidDeclarationMessage(pairLabel: string, reasons: readonly string[]): string {
  return `${pairLabel}: ${Array.from(new Set(reasons)).join("; ")}`;
}

export default function BlitzPlannerPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [state, dispatch] = useReducer(blitzPlannerReducer, searchParams, (initialSearchParams) => {
    const initial = createInitialBlitzPlannerState();
    const params = parseBlitzPlannerSearchParamState(initialSearchParams);
    return {
      ...initial,
      attackers: params.attackers ?? initial.attackers,
      defenders: params.defenders ?? initial.defenders,
      includeExistingWars: parseIncludeExistingWarsSearchParam(initialSearchParams, initial.includeExistingWars),
    };
  });
  const queryClient = useQueryClient();
  const { showDialog } = useDialog();
  const [selectedNationIds, setSelectedNationIds] = useState<Set<number>>(new Set());
  const [rowMatchQuery, setRowMatchQuery] = useState("");
  const [initialStageOpen, setInitialStageOpen] = useState(true);
  const [bulkWarPolicy, setBulkWarPolicy] = useState("");
  const [bulkAvgInfra, setBulkAvgInfra] = useState("");
  const [bulkResetHour, setBulkResetHour] = useState("");
  const [bulkProjects, setBulkProjects] = useState("");
  const [bulkResearch, setBulkResearch] = useState("");
  const [bulkUnitMmr, setBulkUnitMmr] = useState("");
  const [bulkInitialBuyMmr, setBulkInitialBuyMmr] = useState("");
  const [bulkClearBeige, setBulkClearBeige] = useState(false);
  const [bulkClearVacationMode, setBulkClearVacationMode] = useState(false);
  const [expandedNationIds, setExpandedNationIds] = useState<TableRowId[]>([]);
  const [knownActiveWars, setKnownActiveWars] = useState<BlitzExistingWar[]>([]);
  const [removedExistingWarIds, setRemovedExistingWarIds] = useState<Set<number>>(new Set());
  const [removedAssignmentKeys, setRemovedAssignmentKeys] = useState<Set<string>>(new Set());
  const [requestStatus, setRequestStatus] = useState<"idle" | "loading-tables" | "running">("idle");
  const [requestError, setRequestError] = useState<string | null>(null);
  const [traceFrameIndex, setTraceFrameIndex] = useState(0);
  const [selectorDrafts, setSelectorDrafts] = useState<{ attackers: string; defenders: string }>(() => ({
    attackers: state.attackers,
    defenders: state.defenders,
  }));
  const deferredTraceFrameIndex = useDeferredValue(traceFrameIndex);

  const nationSetBreakdown = useMemo(() => getTypeBreakdown(CM, "Set<DBNation>"), []);
  const projectSetBreakdown = useMemo(() => getTypeBreakdown(CM, "Set<Project>"), []);
  const researchMapBreakdown = useMemo(() => getTypeBreakdown(CM, "Map<Research,Integer>"), []);
  const doubleBreakdown = useMemo(() => getTypeBreakdown(CM, "double"), []);
  const integerBreakdown = useMemo(() => getTypeBreakdown(CM, "Integer"), []);
  const mmrDoubleBreakdown = useMemo(() => getTypeBreakdown(CM, "MMRDouble"), []);
  const warPolicyBreakdown = useMemo(() => getTypeBreakdown(CM, "WarPolicy"), []);
  const activeResponse = useMemo(() => getActiveBlitzResponse(state), [state]);
  const rules = activeResponse?.rules ?? null;
  // Refs handed to NationTableSection so useBlitzRowHover can attach
  // delegated pointer handlers and toggle hover classes imperatively.
  const attackerSectionRef = React.useRef<HTMLElement | null>(null);
  const defenderSectionRef = React.useRef<HTMLElement | null>(null);
  const sectionRefs = React.useMemo(() => [attackerSectionRef, defenderSectionRef], []);
  // The run request payload is heavy (full nation/edits/manual draft serialization).
  // Building it eagerly per state change made every keystroke pay the cost.
  // Build it on demand from the latest state ref when the user clicks Run.
  const stateRef = React.useRef(state);
  stateRef.current = state;
  const removedExistingWarIdsRef = React.useRef(removedExistingWarIds);
  removedExistingWarIdsRef.current = removedExistingWarIds;
  const buildRunRequestJson = useCallback(() => JSON.stringify({
    ...buildBlitzPlanRequest(stateRef.current, "run"),
    excludedWarIds: Array.from(removedExistingWarIdsRef.current).sort((left, right) => left - right),
  }), []);
  const lookupByNationId = useMemo(() => {
    const map = new Map<number, BlitzNationLabel>();
    activeResponse?.nations.forEach((row) => map.set(row.nationId, row));
    activeResponse?.outsiderNations.forEach((row) => {
      if (!map.has(row.nationId)) {
        map.set(row.nationId, row);
      }
    });
    return map;
  }, [activeResponse]);


  const setSelectorValue = useCallback((key: string, value: string) => {
    if (key === "attackers" || key === "defenders") {
      setSelectorDrafts((current) => current[key] === value ? current : { ...current, [key]: value });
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
  const setOrdinalField = useCallback((field: "sideModeOrdinal" | "rebuyModeOrdinal", value: number) => {
    dispatch({ type: "set-ordinal-field", field, value });
  }, []);
  const setBooleanField = useCallback((field: "includeExistingWars" | "assume5553Buildings" | "captureTrace", value: boolean) => {
    dispatch({ type: "set-boolean-field", field, value });
  }, []);
  const addManualWars = useCallback((drafts: readonly Partial<Omit<BlitzManualWarDraft, "id">>[]) => {
    dispatch({ type: "add-manual-wars", drafts });
  }, []);

  const syncRouteSearchParams = useCallback((overrides?: BlitzRouteSearchParamOverrides) => {
    setSearchParams((previousSearchParams) => {
      const next = writeBlitzPlannerSearchParamState(previousSearchParams, {
        attackers: overrides?.attackers ?? state.attackers,
        defenders: overrides?.defenders ?? state.defenders,
      });
      next.set("includeExistingWars", (overrides?.includeExistingWars ?? state.includeExistingWars) ? "true" : "false");
      return next;
    }, { replace: true, preventScrollReset: true });
  }, [setSearchParams, state.attackers, state.defenders, state.includeExistingWars]);

  const commitSelectorDraft = useCallback((field: BlitzSelectorField, value: string) => {
    if (state[field] !== value) {
      dispatch({ type: "set-text-field", field, value });
    }

    syncRouteSearchParams({ [field]: value });
  }, [state, syncRouteSearchParams]);
  const handleSelectorFieldBlur = useCallback((field: BlitzSelectorField) => (event: React.FocusEvent<HTMLDivElement>) => {
    const nextTarget = event.relatedTarget;
    if (nextTarget instanceof Node && event.currentTarget.contains(nextTarget)) {
      return;
    }

    commitSelectorDraft(field, selectorDrafts[field]);
  }, [commitSelectorDraft, selectorDrafts]);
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
  const loadInitialTables = useCallback(async () => {
    const attackersSelection = selectorDrafts.attackers;
    const defendersSelection = selectorDrafts.defenders;
    if (state.attackers !== attackersSelection) {
      dispatch({ type: "set-text-field", field: "attackers", value: attackersSelection });
    }
    if (state.defenders !== defendersSelection) {
      dispatch({ type: "set-text-field", field: "defenders", value: defendersSelection });
    }
    syncRouteSearchParams({
      attackers: attackersSelection,
      defenders: defendersSelection,
    });

    setRequestStatus("loading-tables");
    setRequestError(null);
    try {
      const initialRequest: BlitzPlanRequest = {
        attackers: attackersSelection.trim() || "*",
        defenders: defendersSelection.trim() || "*",
        edits: [],
        plannedWars: [],
        sideModeOrdinal: state.sideModeOrdinal,
        rebuyModeOrdinal: state.rebuyModeOrdinal,
        horizonTurns: parseHorizonTurns(state.horizonTurns),
        includeExistingWars: state.includeExistingWars,
        assume5553Buildings: state.assume5553Buildings,
        stochasticSeed: 1,
        currentTurnOverride: null,
        excludedWarIds: [],
        runAssignment: false,
        captureTrace: false,
      };
      const result = await queryClient.fetchQuery(bulkQueryOptions(BLITZPLAN.endpoint, { request: JSON.stringify(initialRequest) }, undefined, 30, 10));
      if (!result.data) {
        throw new Error("Initial planner response was empty");
      }

      setKnownActiveWars(result.data.existingWars);
      setTraceFrameIndex(0);
      setExpandedNationIds([]);
      setRemovedExistingWarIds(new Set());
      setRemovedAssignmentKeys(new Set());
      setInitialStageOpen(false);
      dispatch({
        type: "apply-response",
        mode: "preview",
        response: result.data,
      });
    } catch (error) {
      setRequestError(error instanceof Error ? error.message : String(error));
    } finally {
      setRequestStatus("idle");
    }
  }, [queryClient, selectorDrafts.attackers, selectorDrafts.defenders, state.assume5553Buildings, state.attackers, state.defenders, state.horizonTurns, state.includeExistingWars, state.rebuyModeOrdinal, state.sideModeOrdinal, syncRouteSearchParams]);
  const runPlanner = useCallback(async () => {
    setRequestStatus("running");
    setRequestError(null);
    try {
      const result = await queryClient.fetchQuery(bulkQueryOptions(BLITZPLAN.endpoint, { request: buildRunRequestJson() }, undefined, 30, 10));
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
  }, [buildRunRequestJson, queryClient]);

  const attackerRows = useMemo(() => getSideRows(activeResponse, "attackers"), [activeResponse]);
  const defenderRows = useMemo(() => getSideRows(activeResponse, "defenders"), [activeResponse]);
  const nationRows = activeResponse?.nations ?? EMPTY_NATION_ROWS;
  const effectiveNationById = useMemo(
    () => new Map(nationRows.map((row) => [row.nationId, rules ? applyBlitzNationEdit(row, state.nationEditsById[row.nationId], rules) : passthroughEffectiveNation(row)])),
    [nationRows, rules, state.nationEditsById],
  );
  const hasTables = attackerRows.length > 0 || defenderRows.length > 0;
  const traceFrames = useMemo(() => buildReplayFrameViews(activeResponse?.trace), [activeResponse?.trace]);
  const traceFrame = traceFrames[Math.min(deferredTraceFrameIndex, Math.max(0, traceFrames.length - 1))];
  const traceByNationId = useMemo(() => new Map((traceFrame?.nations ?? []).map((nation) => [nation.nationId, nation])), [traceFrame?.nations]);
  const canRemoveWarFacts = traceFrameIndex === 0;
  const editLockedByTrace = traceFrames.length > 0 && !canRemoveWarFacts;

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
    if (bulkResearch.trim() && rules) {
      dispatch({ type: "replace-nation-bit-field-bulk", nationIds: selectedNationIdList, field: "researchBits", value: parseResearchBitsInput(bulkResearch, rules) });
    }
    if (bulkUnitMmr.trim()) {
      dispatch({ type: "set-nation-mmr-field-bulk", nationIds: selectedNationIdList, bucket: "unitCounts", value: bulkUnitMmr });
    }
    if (bulkInitialBuyMmr.trim()) {
      dispatch({ type: "set-nation-mmr-field-bulk", nationIds: selectedNationIdList, bucket: "unitsBoughtToday", value: bulkInitialBuyMmr });
    }
    if (bulkClearBeige) {
      dispatch({ type: "set-nation-toggle-field-bulk", nationIds: selectedNationIdList, field: "clearBeige", value: true });
    }
    if (bulkClearVacationMode) {
      dispatch({ type: "set-nation-toggle-field-bulk", nationIds: selectedNationIdList, field: "clearVacationMode", value: true });
    }
  }, [bulkAvgInfra, bulkClearBeige, bulkClearVacationMode, bulkInitialBuyMmr, bulkProjects, bulkResearch, bulkResetHour, bulkUnitMmr, bulkWarPolicy, rules, selectedNationIdList]);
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
    const nextValue = event.target.checked;
    setBooleanField("includeExistingWars", nextValue);
    syncRouteSearchParams({ includeExistingWars: nextValue });
    if ((activeResponse?.nations.length ?? 0) === 0 || nextValue === state.includeExistingWars) {
      return;
    }

    dispatch({ type: "clear-built-state" });
    setSelectedNationIds(new Set());
    setExpandedNationIds([]);
    setRemovedExistingWarIds(new Set());
    setRemovedAssignmentKeys(new Set());
    setTraceFrameIndex(0);
    setInitialStageOpen(true);
    setRequestError(null);
  }, [activeResponse?.nations.length, setBooleanField, state.includeExistingWars, syncRouteSearchParams]);
  const handleAssume5553BuildingsChange = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    setBooleanField("assume5553Buildings", event.target.checked);
  }, [setBooleanField]);
  const handleCaptureTraceChange = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    setBooleanField("captureTrace", event.target.checked);
  }, [setBooleanField]);
  const handleBulkClearBeigeChange = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    setBulkClearBeige(event.target.checked);
  }, []);
  const handleBulkClearVacationModeChange = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    setBulkClearVacationMode(event.target.checked);
  }, []);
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
  const activePairConflictWars = useMemo(() => {
    const byWarId = new Map<number, BlitzExistingWar>();
    knownActiveWars.forEach((war) => {
      if (!removedExistingWarIds.has(war.warId)) {
        byWarId.set(war.warId, war);
      }
    });
    existingWars.forEach((war) => byWarId.set(war.warId, war));
    return Array.from(byWarId.values());
  }, [existingWars, knownActiveWars, removedExistingWarIds]);
  const warFacts = useMemo(() => buildDirectedWarFacts({
    existingWars,
    assignments,
    manualWars: state.manualWars,
  }), [assignments, existingWars, state.manualWars]);
  const visibleWarFacts = useMemo(
    () => canRemoveWarFacts ? warFacts : buildTraceDirectedWarFacts(traceFrame?.wars ?? []),
    [canRemoveWarFacts, traceFrame?.wars, warFacts],
  );
  const warFactsByNationId = useMemo(() => buildWarFactLookup(visibleWarFacts), [visibleWarFacts]);
  const fightingOpponentIdsByNationId = useMemo(() => buildOpponentLookupFromFacts(visibleWarFacts), [visibleWarFacts]);
  const localLegalEdges = useMemo<LocalLegalEdges>(() => {
    if (!rules) {
      return {
        legalOffensiveByDeclarer: new Map<number, Set<number>>(),
        legalDefensiveByTarget: new Map<number, Set<number>>(),
        blockReasonsByKey: new Map<string, LegalEdgeBlockReason[]>(),
      };
    }
    return computeLocalLegalEdges({
      attackerRows,
      defenderRows,
      effectiveNationById,
      warFacts,
      activePairConflictWars,
      rules,
      sideModeOrdinal: state.sideModeOrdinal,
      passthroughEffective: passthroughEffectiveNation,
    });
  }, [activePairConflictWars, attackerRows, defenderRows, effectiveNationById, rules, state.sideModeOrdinal, warFacts]);
  const legalOpponentIdsByNationId = useMemo(() => {
    const merged = new Map<number, Set<number>>();
    localLegalEdges.legalOffensiveByDeclarer.forEach((targets, declarerId) => {
      const bucket = merged.get(declarerId) ?? new Set<number>();
      targets.forEach((targetId) => bucket.add(targetId));
      merged.set(declarerId, bucket);
    });
    localLegalEdges.legalDefensiveByTarget.forEach((declarers, targetId) => {
      const bucket = merged.get(targetId) ?? new Set<number>();
      declarers.forEach((declarerId) => bucket.add(declarerId));
      merged.set(targetId, bucket);
    });
    return new Map(Array.from(merged.entries()).map(([nationId, opponents]) => [nationId, Array.from(opponents).sort((left, right) => left - right)] as const));
  }, [localLegalEdges.legalDefensiveByTarget, localLegalEdges.legalOffensiveByDeclarer]);
  // useBlitzRowHover applies hover styling imperatively against the section
  // refs, so the React tree is not re-rendered on pointer enter/leave. The
  // facts/legality maps it reads from are passed via a ref so the listeners
  // attached once at mount stay current with state. `hasTables` is the
  // attach key — when sections mount/unmount the effect re-runs and the
  // delegated handlers re-attach to the live DOM.
  useBlitzRowHover(sectionRefs, {
    warFactsByNationId,
    legalOffensiveByDeclarer: localLegalEdges.legalOffensiveByDeclarer,
    legalDefensiveByTarget: localLegalEdges.legalDefensiveByTarget,
  }, hasTables);
  const tsvResponse = useMemo(() => activeResponse ? { ...activeResponse, assignments } : null, [activeResponse, assignments]);
  const tsvText = useMemo(() => buildBlitzSheetTsv(tsvResponse), [tsvResponse]);
  const warningCount = (activeResponse?.warnings.length ?? 0) + (activeResponse?.diagnostics.length ?? 0);
  const selectedAttackers = useMemo(() => selectedSideIds(selectedNationIds, attackerRows), [attackerRows, selectedNationIds]);
  const selectedDefenders = useMemo(() => selectedSideIds(selectedNationIds, defenderRows), [defenderRows, selectedNationIds]);
  const attackerNationIdSet = useMemo(() => new Set(attackerRows.map((row) => row.nationId)), [attackerRows]);
  const defenderNationIdSet = useMemo(() => new Set(defenderRows.map((row) => row.nationId)), [defenderRows]);
  const attackerOutgoingWarCount = useMemo(
    () => warFacts.filter((fact) => fact.source !== "existing" && attackerNationIdSet.has(fact.declarerNationId)).length,
    [attackerNationIdSet, warFacts],
  );
  const defenderOutgoingWarCount = useMemo(
    () => warFacts.filter((fact) => fact.source !== "existing" && defenderNationIdSet.has(fact.declarerNationId)).length,
    [defenderNationIdSet, warFacts],
  );
  const allRowsExpanded = hasTables && expandedNationIds.length >= nationRows.length;
  const toggleAllRowsExpanded = useCallback(() => {
    setExpandedNationIds((current) => current.length >= nationRows.length ? [] : nationRows.map((nation) => nation.nationId));
  }, [nationRows]);
  const clearOutgoingWars = useCallback((declarerNationIds: readonly number[]) => {
    if (declarerNationIds.length === 0 || editLockedByTrace) {
      return;
    }

    const declarerIdSet = new Set(declarerNationIds);
    dispatch({ type: "clear-manual-wars-by-declarers", nationIds: declarerNationIds });
    setRemovedAssignmentKeys((current) => {
      const next = new Set(current);
      assignments.forEach((assignment) => {
        if (declarerIdSet.has(assignment.declarerNationId)) {
          next.add(`${assignment.declarerNationId}:${assignment.targetNationId}`);
        }
      });
      return next;
    });
  }, [assignments, editLockedByTrace]);
  const clearAttackerOffWars = useCallback(() => {
    clearOutgoingWars(attackerRows.map((row) => row.nationId));
  }, [attackerRows, clearOutgoingWars]);
  const clearDefenderOffWars = useCallback(() => {
    clearOutgoingWars(defenderRows.map((row) => row.nationId));
  }, [clearOutgoingWars, defenderRows]);
  const declareSelectedManualWars = useCallback((direction: "offensive" | "defensive") => {
    if (editLockedByTrace) {
      showDialog("Trace Locked", "Return the trace to Turn 0 to edit declarations.");
      return;
    }

    if (selectedAttackers.length === 0 || selectedDefenders.length === 0) {
      showDialog("Invalid Declaration", "Select at least one attacker row and one defender row.");
      return;
    }

    if (!rules) {
      showDialog("Invalid Declaration", "Planner rules not loaded yet.");
      return;
    }

    const declarerIds = direction === "offensive" ? selectedAttackers : selectedDefenders;
    const targetIds = direction === "offensive" ? selectedDefenders : selectedAttackers;
    const drafts: Partial<Omit<BlitzManualWarDraft, "id">>[] = [];
    const invalidMessages: string[] = [];
    const rawNationById = new Map(nationRows.map((nation) => [nation.nationId, nation]));
    const existingDraftKeys = new Set(warFacts
      .filter((fact) => fact.source !== "existing")
      .map((fact) => fact.key));
    const existingDraftPairKeys = new Set(warFacts
      .filter((fact) => fact.source !== "existing")
      .map((fact) => [fact.declarerNationId, fact.targetNationId].sort((left, right) => left - right).join(":")));
    // Track slot accumulation across pairs in this batch so the second pair
    // for a declarer that's already filled its only off slot in this batch
    // gets a precise per-pair message rather than relying on stale memoized state.
    const inBatchSlotUseByNationId = new Map<number, { offensive: number; defensive: number }>();
    const bumpSlot = (nationId: number, key: "offensive" | "defensive") => {
      const bucket = inBatchSlotUseByNationId.get(nationId) ?? { offensive: 0, defensive: 0 };
      bucket[key] += 1;
      inBatchSlotUseByNationId.set(nationId, bucket);
    };

    declarerIds.forEach((declarerNationId) => {
      targetIds.forEach((targetNationId) => {
        const key = directedWarKey(declarerNationId, targetNationId);
        const declarer = rawNationById.get(declarerNationId);
        const target = rawNationById.get(targetNationId);
        const effectiveDeclarer = declarer ? effectiveNationById.get(declarerNationId) : undefined;
        const effectiveTarget = target ? effectiveNationById.get(targetNationId) : undefined;
        const pairLabel = formatPairLabel(declarerNationId, targetNationId, lookupByNationId);
        const reasons: string[] = [];

        if (declarerNationId === targetNationId) {
          reasons.push("same nation selected on both sides");
        }
        if (existingDraftKeys.has(key)) {
          reasons.push("same declaration already assigned");
        }
        if (existingDraftPairKeys.has([declarerNationId, targetNationId].sort((left, right) => left - right).join(":"))) {
          reasons.push("same pair already assigned");
        }

        const localBlockReasons = localLegalEdges.blockReasonsByKey.get(key) ?? [];
        // Slot reasons get re-checked below against in-batch usage; surface
        // every other reason directly from the shared local-legality computation.
        localBlockReasons
          .filter((reason) => reason !== "declarer-no-offensive-slot" && reason !== "target-no-defensive-slot")
          .forEach((reason) => {
            reasons.push(formatLocalBlockReason(reason, declarer, target, effectiveDeclarer, effectiveTarget, rules, lookupByNationId));
          });

        const declarerExtraOffensive = inBatchSlotUseByNationId.get(declarerNationId)?.offensive ?? 0;
        const targetExtraDefensive = inBatchSlotUseByNationId.get(targetNationId)?.defensive ?? 0;
        const declarerSlots = availableSlotsAfterDrafts(declarer, warFacts);
        const targetSlots = availableSlotsAfterDrafts(target, warFacts);
        if (declarerSlots.offensive - declarerExtraOffensive <= 0) {
          reasons.push(`${formatNationLabel(declarerNationId, lookupByNationId)} has no free offensive slot`);
        }
        if (targetSlots.defensive - targetExtraDefensive <= 0) {
          reasons.push(`${formatNationLabel(targetNationId, lookupByNationId)} has no free defensive slot`);
        }

        if (reasons.length > 0) {
          invalidMessages.push(formatInvalidDeclarationMessage(pairLabel, reasons));
          return;
        }

        drafts.push({
          declarerNationId: String(declarerNationId),
          targetNationId: String(targetNationId),
          warTypeOrdinal: 1,
          userPinned: true,
        });
        bumpSlot(declarerNationId, "offensive");
        bumpSlot(targetNationId, "defensive");
      });
    });

    if (invalidMessages.length > 0) {
      showDialog("Invalid Declaration", invalidMessages.join("\n"));
      return;
    }

    addManualWars(drafts);
  }, [addManualWars, editLockedByTrace, effectiveNationById, localLegalEdges, lookupByNationId, nationRows, rules, selectedAttackers, selectedDefenders, showDialog, warFacts]);
  const handleDeclareMenuClick = useCallback((event: React.MouseEvent<HTMLDivElement>) => {
    const direction = event.currentTarget.dataset.direction === "defensive" ? "defensive" : "offensive";
    declareSelectedManualWars(direction);
  }, [declareSelectedManualWars]);

  return (
    <BlitzRulesContext.Provider value={rules}>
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
              <div onBlurCapture={handleSelectorFieldBlur("attackers")}>
                <ArgInput argName="attackers" breakdown={nationSetBreakdown} initialValue={selectorDrafts.attackers} setOutputValue={setSelectorValue} forceMountAll />
              </div>
            </FieldShell>
            <FieldShell label="Defenders Expression">
              <div onBlurCapture={handleSelectorFieldBlur("defenders")}>
                <ArgInput argName="defenders" breakdown={nationSetBreakdown} initialValue={selectorDrafts.defenders} setOutputValue={setSelectorValue} forceMountAll />
              </div>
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
          </div>
        </div>
      </details>

      {hasTables ? (
        <section className="space-y-2 border-y border-border/70 bg-background py-2">
          <div className="grid gap-2">
              <div className="border-l-2 border-l-sky-500 bg-muted/10 px-2 py-1.5">
                <div className="mb-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-sky-700 dark:text-sky-300">Select rows</div>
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

              <div className="border-l-2 border-l-amber-500 bg-muted/10 px-2 py-1.5">
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                  <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-amber-700 dark:text-amber-300">Override selected rows</div>
                  <Button size="sm" onClick={applyBulkOverrides} disabled={selectedNationIds.size === 0 || editLockedByTrace}>Apply overrides</Button>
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

                  <FieldShell label="State">
                    <div className="flex flex-wrap gap-2">
                      <label className="flex items-center gap-2 rounded-sm border border-border/70 px-2 py-1 text-sm">
                        <Input type="checkbox" checked={bulkClearBeige} onChange={handleBulkClearBeigeChange} />
                        Clear beige
                      </label>
                      <label className="flex items-center gap-2 rounded-sm border border-border/70 px-2 py-1 text-sm">
                        <Input type="checkbox" checked={bulkClearVacationMode} onChange={handleBulkClearVacationModeChange} />
                        Clear VM
                      </label>
                    </div>
                  </FieldShell>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <Button size="sm" variant="outline" onClick={expandSelectedToCaps} disabled={selectedNationIds.size === 0 || editLockedByTrace}>Max units</Button>
                  <Button size="sm" variant="outline" onClick={clearSelectedOverrides} disabled={selectedNationIds.size === 0 || editLockedByTrace}>Reset selected overrides</Button>
                </div>
              </div>
              <div className="border-l-2 border-l-violet-500 bg-muted/10 px-2 py-1.5">
                <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.16em] text-violet-700 dark:text-violet-300">Plan run settings</div>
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

              <div className="border-l-2 border-l-emerald-500 bg-muted/10 px-2 py-1.5">
                <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.16em] text-emerald-700 dark:text-emerald-300">Execute declarations</div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button size="sm" disabled={editLockedByTrace}>Declare</Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start" className="w-44">
                      <DropdownMenuItem data-direction="offensive" onClick={handleDeclareMenuClick}>Offensive declarations</DropdownMenuItem>
                      <DropdownMenuItem data-direction="defensive" onClick={handleDeclareMenuClick}>Defensive declarations</DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                  <Button size="sm" variant="outline" onClick={clearAttackerOffWars} disabled={editLockedByTrace || attackerOutgoingWarCount === 0}>Clear attacker off wars</Button>
                  <Button size="sm" variant="outline" onClick={clearDefenderOffWars} disabled={editLockedByTrace || defenderOutgoingWarCount === 0}>Clear defender off wars</Button>
                  <Button size="sm" variant="outline" onClick={toggleAllRowsExpanded} disabled={nationRows.length === 0}>{allRowsExpanded ? "Collapse rows" : "Expand rows"}</Button>
                  <Button size="sm" onClick={runPlanner} disabled={requestStatus !== "idle"}>{requestStatus === "running" ? "Running..." : "Run planner"}</Button>
                  {assignments.length > 0 ? <CopyToClipboard text="Copy TSV" copy={tsvText} /> : null}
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
            <span className="text-muted-foreground">
              {traceFrame?.label} · active {traceFrame?.wars.length ?? 0} · declared {traceFrame?.declaredWarCount ?? 0} · concluded {traceFrame?.concludedWarCount ?? 0}
            </span>
          </div>
        ) : null}

      {hasTables ? (
        <div className="grid gap-3 xl:grid-cols-2">
          <NationTableSection
            title="Attackers"
            rows={attackerRows}
            nationEditsById={state.nationEditsById}
            effectiveNationById={effectiveNationById}
            lookupByNationId={lookupByNationId}
            fightingOpponentIdsByNationId={fightingOpponentIdsByNationId}
            warFactsByNationId={warFactsByNationId}
            warFacts={warFacts}
            legalOpponentIdsByNationId={legalOpponentIdsByNationId}
            traceByNationId={traceByNationId}
            selectedNationIds={selectedNationIds}
            onSelectedNationIdsChange={handleSelectedNationIdsChange}
            containerRef={attackerSectionRef}
            onRemoveManualWar={removeManualWar}
            onRemoveExistingWar={removeExistingWar}
            onRemoveAssignment={removeAssignment}
            canRemoveWarFacts={canRemoveWarFacts}
            expandedRowIds={expandedNationIds}
            onExpandedRowIdsChange={handleExpandedNationIdsChange}
          />
          <NationTableSection
            title="Defenders"
            rows={defenderRows}
            nationEditsById={state.nationEditsById}
            effectiveNationById={effectiveNationById}
            lookupByNationId={lookupByNationId}
            fightingOpponentIdsByNationId={fightingOpponentIdsByNationId}
            warFactsByNationId={warFactsByNationId}
            warFacts={warFacts}
            legalOpponentIdsByNationId={legalOpponentIdsByNationId}
            traceByNationId={traceByNationId}
            selectedNationIds={selectedNationIds}
            onSelectedNationIdsChange={handleSelectedNationIdsChange}
            containerRef={defenderSectionRef}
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
    </BlitzRulesContext.Provider>
  );
}
