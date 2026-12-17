import React, { useCallback, useMemo } from "react";

import { cn, formatDecimal } from "@/lib/utils";
import type { JSONValue } from "@/lib/internaltypes";
import type { BlitzMilitaryRules } from "@/lib/apitypes";
import type { TableRowSelection } from "@/pages/custom_table/DataTable";
import type { TableRowId } from "@/pages/custom_table/grid/types";
import { InMemoryDataTable } from "@/pages/custom_table/InMemoryDataTable";

import {
  NATION_COLOR_LABELS,
  type BlitzNationReplayState,
  type BlitzNationRow,
} from "./blitzApi";
import {
  applyBlitzNationEdit,
  type BlitzEffectiveNationMathView,
} from "./blitzNationMath";
import {
  formatNationLabel,
  indexDraftSlots,
  type BlitzNationLabel,
  type DirectedWarFact,
  type LegalOpponentCounts,
} from "./blitzLegality";
import type { BlitzNationEditDraft, BlitzPlannerState } from "./blitzState";
import { NATION_COLUMNS } from "./BlitzNationColumns";
import { NationReadOnlyDetails } from "./BlitzNationRowDetails";
import type { BlitzReplayFocus } from "./BlitzReplayActions";
import { BlitzRulesContext, useBlitzRulesOrNull } from "./BlitzRulesContext";
import { BLITZ_COMPACT_TABLE_UNITS, blitzUnitByName } from "./blitzMilitaryUnits";

// Re-exports kept so existing import paths from `index.tsx` and tests do not
// have to chase every module move. New code should import from the targeted
// module directly.
export { BlitzRulesContext, useBlitzRulesOrNull } from "./BlitzRulesContext";
export {
  buildDirectedWarFacts,
  buildTraceDirectedWarFacts,
} from "./blitzWarFacts";

const BLITZ_FULL_TABLE_ROW_THRESHOLD = 24;
const BLITZ_TABLE_VIRTUALIZATION = {
  overscan: 48,
  increaseViewportBy: { top: 120, bottom: 240 },
  defaultItemHeight: 24,
  useFixedRowHeightWhenCollapsed: false,
} as const;
// Roadmap §1.3: when a beige override clears the remaining turns, the swatch
// must reflect that the nation is no longer beige. Pull the ordinals from the
// generated NationColor enum so a backend rename surfaces as a TS hint.
const BEIGE_COLOR_ORDINAL = NATION_COLOR_LABELS.indexOf("BEIGE");
const GRAY_COLOR_ORDINAL = NATION_COLOR_LABELS.indexOf("GRAY");

export function effectiveColorOrdinal(nation: BlitzNationRow, effectiveBeigeTurns: number): number {
  if (effectiveBeigeTurns > 0) {
    return BEIGE_COLOR_ORDINAL >= 0 ? BEIGE_COLOR_ORDINAL : nation.colorOrdinal;
  }
  if (BEIGE_COLOR_ORDINAL >= 0 && GRAY_COLOR_ORDINAL >= 0 && nation.colorOrdinal === BEIGE_COLOR_ORDINAL) {
    return GRAY_COLOR_ORDINAL;
  }
  return nation.colorOrdinal;
}

export function passthroughEffectiveNation(row: BlitzNationRow): BlitzEffectiveNationMathView {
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
    // Without rules we cannot recompute; callers that hit this path do not
    // run war-range / score-sort logic.
    effectiveScore: 0,
  };
}

export function hasNationEdit(nationEditsById: BlitzPlannerState["nationEditsById"], nationId: number): boolean {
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

function unitPercent(units: readonly number[], caps: readonly number[], ordinal: number): number {
  const cap = caps[ordinal] ?? 0;
  if (!Number.isFinite(cap) || cap <= 0) {
    return 0;
  }

  return Math.max(0, Math.min(100, Math.round(((units[ordinal] ?? 0) / cap) * 100)));
}

function militaryStrength(units: readonly number[], rules: BlitzMilitaryRules): number {
  return Math.round(units.reduce((total, amount, ordinal) => total + ((rules.unitScoreByOrdinal[ordinal] ?? 0) * amount), 0));
}

function unitCountByName(units: readonly number[], name: "MISSILE" | "NUKE"): number {
  const ordinal = blitzUnitByName(name)?.ordinal;
  return ordinal == null ? 0 : (units[ordinal] ?? 0);
}

function compactUnitPercents(units: readonly number[], caps: readonly number[]): number[] {
  return BLITZ_COMPACT_TABLE_UNITS.map((unit) => {
    return unitPercent(units, caps, unit.ordinal);
  });
}

function toNationIdListLabel(ids: readonly number[], labelById: Map<number, BlitzNationLabel>): string {
  if (ids.length === 0) {
    return "";
  }

  return ids.map((id) => formatNationLabel(id, labelById)).join(", ");
}

type NationRowTuple = JSONValue[];
type NationRowCacheEntry = {
  nation: BlitzNationRow;
  edit: BlitzNationEditDraft | undefined;
  effective: BlitzEffectiveNationMathView;
  trace: BlitzNationReplayState | undefined;
  fightingIds: readonly number[] | undefined;
  legalOutgoing: number;
  legalIncoming: number;
  visibleOffensive: number;
  visibleDefensive: number;
  draftOffensive: number;
  draftDefensive: number;
  rules: BlitzMilitaryRules;
  labelMap: Map<number, BlitzNationLabel>;
  tuple: NationRowTuple;
};
export type NationRowCache = Map<number, NationRowCacheEntry>;

export function createNationRowCache(): NationRowCache {
  return new Map();
}

/**
 * Build the row tuples for a side's nation table. The cache reuses unchanged
 * row tuples across renders so editing one nation's overrides only rebuilds
 * that one tuple — the other ~199 rows are returned by reference. Tuple
 * identity stability is what lets the underlying virtualized table avoid
 * re-rendering rows whose data didn't change.
 */
export function buildNationTableData(options: {
  rows: readonly BlitzNationRow[];
  nationEditsById: BlitzPlannerState["nationEditsById"];
  effectiveNationById: Map<number, BlitzEffectiveNationMathView>;
  lookupByNationId: Map<number, BlitzNationLabel>;
  fightingOpponentIdsByNationId: Map<number, number[]>;
  warFacts: readonly DirectedWarFact[];
  legalOpponentCounts: ReadonlyMap<number, LegalOpponentCounts>;
  traceByNationId: Map<number, BlitzNationReplayState>;
  rules: BlitzMilitaryRules;
  cache: NationRowCache;
}): NationRowTuple[] {
  const defensiveSlotCap = options.rules.defensiveSlotCap;
  // Precompute visible slot use across the current war facts ONCE per call
  // instead of re-iterating wars per row.
  const visibleSlotUseByNationId = new Map<number, { offensive: number; defensive: number }>();
  options.warFacts.forEach((fact) => {
    const declarerBucket = visibleSlotUseByNationId.get(fact.declarerNationId) ?? { offensive: 0, defensive: 0 };
    declarerBucket.offensive += 1;
    visibleSlotUseByNationId.set(fact.declarerNationId, declarerBucket);
    const targetBucket = visibleSlotUseByNationId.get(fact.targetNationId) ?? { offensive: 0, defensive: 0 };
    targetBucket.defensive += 1;
    visibleSlotUseByNationId.set(fact.targetNationId, targetBucket);
  });

  const draftSlotsByNationId = indexDraftSlots(options.warFacts);
  const seen = new Set<number>();
  const result: NationRowTuple[] = options.rows.map((nation) => {
    seen.add(nation.nationId);
    const edit = options.nationEditsById[nation.nationId];
    const effectiveNation = options.effectiveNationById.get(nation.nationId)
      ?? applyBlitzNationEdit(nation, edit, options.rules);
    const trace = options.traceByNationId.get(nation.nationId);
    const fightingIds = options.fightingOpponentIdsByNationId.get(nation.nationId);
    const legal = options.legalOpponentCounts.get(nation.nationId);
    const legalOutgoing = legal?.outgoing ?? 0;
    const legalIncoming = legal?.incoming ?? 0;
    const visibleSlotUse = visibleSlotUseByNationId.get(nation.nationId) ?? { offensive: 0, defensive: 0 };

    const draftSlots = draftSlotsByNationId.get(nation.nationId) ?? { offensive: 0, defensive: 0 };
    const cached = options.cache.get(nation.nationId);
    if (
      cached
      && cached.nation === nation
      && cached.edit === edit
      && cached.effective === effectiveNation
      && cached.trace === trace
      && cached.fightingIds === fightingIds
      && cached.legalOutgoing === legalOutgoing
      && cached.legalIncoming === legalIncoming
      && cached.visibleOffensive === visibleSlotUse.offensive
      && cached.visibleDefensive === visibleSlotUse.defensive
      && cached.draftOffensive === draftSlots.offensive
      && cached.draftDefensive === draftSlots.defensive
      && cached.rules === options.rules
      && cached.labelMap === options.lookupByNationId
    ) {
      return cached.tuple;
    }

    const units = trace?.unitsByMilitaryUnitOrdinal ?? effectiveNation.unitsByMilitaryUnitOrdinal;
    const infra = (trace?.avgInfraCents ?? effectiveNation.avgInfraCents) / 100;
    const missiles = unitCountByName(units, "MISSILE");
    const nukes = unitCountByName(units, "NUKE");
    // Opening lanes already account for included existing and outside wars.
    // Replay has represented war facts, but not exact per-nation free-slot lanes.
    const existingOffensive = trace ? visibleSlotUse.offensive : Math.max(0, nation.maxOffensiveSlots - nation.freeOffensiveSlots);
    const existingDefensive = trace ? visibleSlotUse.defensive : Math.max(0, defensiveSlotCap - nation.freeDefensiveSlots);
    const usedOffensiveSlots = existingOffensive + draftSlots.offensive;
    const usedDefensiveSlots = existingDefensive + draftSlots.defensive;
    const effectiveBeigeTurns = Math.max(0, trace?.beigeTurns ?? effectiveNation.beigeTurns ?? 0);
    const effectiveVmTurns = Math.max(0, trace?.vmTurns ?? effectiveNation.vmTurns ?? 0);

    const opponentLabel = [
      fightingIds && fightingIds.length > 0 ? `Fighting: ${toNationIdListLabel(fightingIds, options.lookupByNationId)}` : "",
      legalOutgoing > 0 ? `Can declare on ${legalOutgoing}` : "",
      legalIncoming > 0 ? `Can be declared on by ${legalIncoming}` : "",
    ].filter(Boolean).join("\n");

    const tuple: NationRowTuple = [
      formatNationLabel(nation.nationId, options.lookupByNationId),
      nation.cities,
      formatDecimal(infra),
      ...compactUnitPercents(units, effectiveNation.unitCapsByMilitaryUnitOrdinal),
      `${missiles}|${nukes}`,
      usedOffensiveSlots,
      nation.nationId,
      nation.activityBp,
      militaryStrength(units, options.rules),
      Boolean(edit?.forceActive && edit.forceActive !== "AUTO"),
      Boolean(edit?.avgInfraCents.trim()),
      Boolean(edit && (Object.values(edit.unitCounts).some((value) => value?.trim()) || Object.values(edit.unitsBoughtToday).some((value) => value?.trim()))),
      Boolean(edit && (edit.projectBitsSet || edit.projectBitsClear || edit.researchBitsSet || edit.researchBitsClear)),
      opponentLabel,
      effectiveColorOrdinal(nation, effectiveBeigeTurns),
      effectiveBeigeTurns,
      existingOffensive,
      draftSlots.offensive,
      nation.maxOffensiveSlots,
      existingDefensive,
      draftSlots.defensive,
      defensiveSlotCap,
      effectiveVmTurns,
      Boolean(trace),
      usedDefensiveSlots,
    ];

    options.cache.set(nation.nationId, {
      nation,
      edit,
      effective: effectiveNation,
      trace,
      fightingIds,
      legalOutgoing,
      legalIncoming,
      visibleOffensive: visibleSlotUse.offensive,
      visibleDefensive: visibleSlotUse.defensive,
      draftOffensive: draftSlots.offensive,
      draftDefensive: draftSlots.defensive,
      rules: options.rules,
      labelMap: options.lookupByNationId,
      tuple,
    });
    return tuple;
  });

  // Drop entries for nations that are no longer in the table so the cache
  // cannot grow unbounded across population changes.
  if (options.cache.size > seen.size) {
    for (const id of Array.from(options.cache.keys())) {
      if (!seen.has(id)) options.cache.delete(id);
    }
  }

  return result;
}

export const NationTableSection = React.memo(function NationTableSection({
  title,
  rows,
  nationEditsById,
  effectiveNationById,
  lookupByNationId,
  fightingOpponentIdsByNationId,
  warFactsByNationId,
  warFacts,
  legalOpponentCounts,
  traceByNationId,
  selectedNationIds,
  onSelectedNationIdsChange,
  containerRef,
  onRemoveManualWar,
  onRemoveExistingWar,
  onRemoveAssignment,
  onSetAssignmentPin,
  canRemoveWarFacts,
  focusedNationIds,
  onReplayFocus,
  expandedRowIds,
  onExpandedRowIdsChange,
  headerControl,
  visibleCount,
}: {
  title: string;
  rows: readonly BlitzNationRow[];
  nationEditsById: BlitzPlannerState["nationEditsById"];
  // Page-level effective state map. Computed once at the page level and
  // shared across both NationTableSection instances so we don't pay the
  // applyBlitzNationEdit cost three times per render.
  effectiveNationById: Map<number, BlitzEffectiveNationMathView>;
  lookupByNationId: Map<number, BlitzNationLabel>;
  fightingOpponentIdsByNationId: Map<number, number[]>;
  warFactsByNationId: Map<number, DirectedWarFact[]>;
  warFacts: readonly DirectedWarFact[];
  legalOpponentCounts: ReadonlyMap<number, LegalOpponentCounts>;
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
  onSetAssignmentPin: (declarerNationId: number, targetNationId: number, warTypeOrdinal: number, pinned: boolean) => void;
  canRemoveWarFacts: boolean;
  focusedNationIds: ReadonlySet<number>;
  onReplayFocus: (focus: BlitzReplayFocus) => void;
  expandedRowIds: readonly TableRowId[];
  onExpandedRowIdsChange: (ids: TableRowId[]) => void;
  headerControl?: React.ReactNode;
  visibleCount?: number;
}) {
  const rules = useBlitzRulesOrNull();
  // Per-section row tuple cache — see buildNationTableData.
  const rowCache = useMemo<NationRowCache>(() => createNationRowCache(), []);
  const tableData = useMemo(() => rules ? buildNationTableData({
    rows,
    nationEditsById,
    effectiveNationById,
    lookupByNationId,
    fightingOpponentIdsByNationId,
    warFacts,
    legalOpponentCounts,
    traceByNationId,
    rules,
    cache: rowCache,
  }) : [], [effectiveNationById, fightingOpponentIdsByNationId, legalOpponentCounts, lookupByNationId, nationEditsById, rowCache, rows, rules, traceByNationId, warFacts]);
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
      "border-l-4", focusedNationIds.has(nationId) ? "border-l-primary bg-primary/5" : "border-l-transparent",
      selectedNationIds.has(nationId) ? "outline outline-1 outline-orange-400/70 outline-offset-[-1px]" : undefined,
      hasNationEdit(nationEditsById, nationId) ? "shadow-[inset_0_0_0_1px_rgba(251,191,36,0.55)]" : undefined,
    );
  }, [focusedNationIds, nationEditsById, selectedNationIds]);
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
        trace={traceByNationId.get(nationId)}
        edit={nationEditsById[nationId]}
        warFactsByNationId={warFactsByNationId}
        lookupByNationId={lookupByNationId}
        onRemoveManualWar={onRemoveManualWar}
        onRemoveExistingWar={onRemoveExistingWar}
        onRemoveAssignment={onRemoveAssignment}
        onSetAssignmentPin={onSetAssignmentPin}
        canRemoveWarFacts={canRemoveWarFacts}
        onReplayFocus={onReplayFocus}
      />
    );
  }, [canRemoveWarFacts, effectiveNationById, lookupByNationId, nationEditsById, onRemoveAssignment, onRemoveExistingWar, onRemoveManualWar, onSetAssignmentPin, onReplayFocus, rowByNationId, rules, traceByNationId, warFactsByNationId]);

  return (
    <section ref={containerRef as React.RefObject<HTMLElement>} className="min-w-0 space-y-1.5">
      <div className="flex min-h-7 items-center gap-x-2 gap-y-1 flex-wrap">
        <h2 className="text-sm font-semibold">{title} <span className="font-normal text-muted-foreground tabular-nums">{rows.length}{visibleCount !== undefined && rows.length !== visibleCount ? `/${visibleCount}` : ""}</span></h2>
        {headerControl}
      </div>
      {rows.length === 0 ? (
        <div className="border border-dashed border-border/70 px-3 py-4 text-sm text-muted-foreground">No matching nations.</div>
      ) : (
        <InMemoryDataTable
          columnsInfo={NATION_COLUMNS}
          data={tableData}
          getRowId={getRowId}
          rowSelection={rowSelection}
          density="compact"
          shortTableRowThreshold={BLITZ_FULL_TABLE_ROW_THRESHOLD}
          showExports
          showFilters
          searchLabel={`Find ${title.toLowerCase()}`}
          expandedRowIds={expandedRowIds}
          onExpandedRowIdsChange={onExpandedRowIdsChange}
          rowDetailsMode="client"
          virtualizationTuning={BLITZ_TABLE_VIRTUALIZATION}
          preserveRowsDuringModelUpdates
          rowClassName={resolveRowClassName}
          rowContainerClassName={resolveRowContainerClassName}
          rowContainerProps={resolveRowContainerProps}
          renderRowDetails={renderNationRowDetails}
        />
      )}
    </section>
  );
});

// Silence unused-import warnings for re-exported context (kept above for
// backwards compatibility with existing import sites).
void BlitzRulesContext;
