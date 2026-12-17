import React from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CompactSegmentedControl } from "@/components/ui/compact-segmented-control";
import { BlitzOpeningEditorContext, type BlitzOpeningEditorModel } from "./BlitzOpeningEditor";
import { BlitzRosterFocusContext } from "./BlitzNationColumns";
import { buildRosterCoverage, filterRoster, rosterCoverageCounts, relatedRoster, type RelationFilter, type RosterCoverageFilter } from "./blitzRosterCoverage";

import type { TableRowId } from "@/pages/custom_table/grid/types";

import type { PlannerDiagnostic } from "@/lib/apitypes";
import type {
  BlitzNationReplayState,
  BlitzNationRow,
  BlitzWarning,
} from "./blitzApi";
import {
  type BlitzNationLabel,
  type DirectedWarFact,
  type LocalLegality,
} from "./blitzLegality";
import type { BlitzEffectiveNationMathView } from "./blitzNationMath";
import type { BlitzPlannerState } from "./blitzState";
import { NationTableSection } from "./BlitzNationTable";
import type { BlitzReplayFocus } from "./BlitzReplayActions";
import { WarningDisclosure } from "./BlitzWarningDisclosure";

export type BlitzResultTablesProps = {
  attackerRows: readonly BlitzNationRow[];
  defenderRows: readonly BlitzNationRow[];
  nationEditsById: BlitzPlannerState["nationEditsById"];
  effectiveNationById: Map<number, BlitzEffectiveNationMathView>;
  lookupByNationId: Map<number, BlitzNationLabel>;
  fightingOpponentIdsByNationId: Map<number, number[]>;
  warFactsByNationId: Map<number, DirectedWarFact[]>;
  warFacts: readonly DirectedWarFact[];
  legality: LocalLegality;
  traceByNationId: Map<number, BlitzNationReplayState>;
  selectedNationIds: ReadonlySet<number>;
  onSelectedNationIdsChange: (ids: Set<TableRowId>) => void;
  attackerSectionRef: React.RefObject<HTMLElement | null>;
  defenderSectionRef: React.RefObject<HTMLElement | null>;
  onRemoveManualWar: (id: string) => void;
  onRemoveExistingWar: (warId: number) => void;
  onRemoveAssignment: (declarerNationId: number, targetNationId: number) => void;
  onSetAssignmentPin: (declarerNationId: number, targetNationId: number, warTypeOrdinal: number, pinned: boolean) => void;
  canRemoveWarFacts: boolean;
  openingEditor: BlitzOpeningEditorModel | null;
  focusedNationIds: ReadonlySet<number>;
  onReplayFocus: (focus: BlitzReplayFocus) => void;
  expandedNationIds: TableRowId[];
  onExpandedNationIdsChange: (ids: TableRowId[]) => void;
  warnings: BlitzWarning[];
  diagnostics: PlannerDiagnostic[];
};

function expandedRowKeyForScope(expandedRowIds: readonly TableRowId[], scopedNationIds: ReadonlySet<number>): string {
  return expandedRowIds
    .filter((rowId) => scopedNationIds.has(Number(rowId)))
    .map((rowId) => String(rowId))
    .join("\u0000");
}

function expandedRowIdsFromKey(key: string): TableRowId[] {
  if (!key) {
    return [];
  }

  return key.split("\u0000").map((rowId) => Number(rowId));
}

function mergeScopedExpandedRowIds(current: readonly TableRowId[], nextScoped: readonly TableRowId[], scopedNationIds: ReadonlySet<number>): TableRowId[] {
  const next = current.filter((rowId) => !scopedNationIds.has(Number(rowId)));
  nextScoped.forEach((rowId) => {
    const numericRowId = Number(rowId);
    if (scopedNationIds.has(numericRowId)) {
      next.push(numericRowId);
    }
  });
  return next;
}

/**
 * Result-tables block: the two side-by-side `NationTableSection`s plus the
 * shared `WarningDisclosure`. Pulled out of `index.tsx` so the page only
 * threads props once and the rendering tree is testable in isolation.
 */
export function BlitzResultTables(props: BlitzResultTablesProps) {
  const { onExpandedNationIdsChange } = props;
  const expandedNationIdsRef = React.useRef(props.expandedNationIds);
  React.useEffect(() => {
    expandedNationIdsRef.current = props.expandedNationIds;
  }, [props.expandedNationIds]);
  const attackerNationIdSet = React.useMemo(() => new Set(props.attackerRows.map((row) => row.nationId)), [props.attackerRows]);
  const defenderNationIdSet = React.useMemo(() => new Set(props.defenderRows.map((row) => row.nationId)), [props.defenderRows]);
  const attackerExpandedRowKey = React.useMemo(() => expandedRowKeyForScope(props.expandedNationIds, attackerNationIdSet), [attackerNationIdSet, props.expandedNationIds]);
  const defenderExpandedRowKey = React.useMemo(() => expandedRowKeyForScope(props.expandedNationIds, defenderNationIdSet), [defenderNationIdSet, props.expandedNationIds]);
  const attackerExpandedRowIds = React.useMemo(() => expandedRowIdsFromKey(attackerExpandedRowKey), [attackerExpandedRowKey]);
  const defenderExpandedRowIds = React.useMemo(() => expandedRowIdsFromKey(defenderExpandedRowKey), [defenderExpandedRowKey]);
  const handleAttackerExpandedRowIdsChange = React.useCallback((nextScopedIds: TableRowId[]) => {
    onExpandedNationIdsChange(mergeScopedExpandedRowIds(expandedNationIdsRef.current, nextScopedIds, attackerNationIdSet));
  }, [attackerNationIdSet, onExpandedNationIdsChange]);
  const handleDefenderExpandedRowIdsChange = React.useCallback((nextScopedIds: TableRowId[]) => {
    onExpandedNationIdsChange(mergeScopedExpandedRowIds(expandedNationIdsRef.current, nextScopedIds, defenderNationIdSet));
  }, [defenderNationIdSet, onExpandedNationIdsChange]);
  // Focus is inspection, never a change to the checked declaration selection.
  const [focusId, setFocusId] = React.useState<number | null>(null);
  const [relationFilter, setRelationFilter] = React.useState<RelationFilter>("related");
  const [mobileSide, setMobileSide] = React.useState<"attackers" | "defenders">("attackers");
  const [attackerFilter, setAttackerFilter] = React.useState<RosterCoverageFilter>("all");
  const [defenderFilter, setDefenderFilter] = React.useState<RosterCoverageFilter>("all");
  const focusBandRef = React.useRef<HTMLDivElement>(null);
  const populationRows = React.useMemo(() => [...props.attackerRows, ...props.defenderRows], [props.attackerRows, props.defenderRows]);
  const coverage = React.useMemo(() => buildRosterCoverage(populationRows, props.warFacts), [populationRows, props.warFacts]);
  const focusNation = props.canRemoveWarFacts ? populationRows.find(row => row.nationId === focusId) : undefined;
  const attackerFocused = focusNation?.sideOrdinal === 0;
  const defenderFocused = focusNation?.sideOrdinal === 1;
  const onFocus = React.useCallback((id: number) => {
    if (focusId === id) { setFocusId(null); return; }
    setFocusId(id);
    const opposingIds = attackerNationIdSet.has(id) ? defenderNationIdSet : attackerNationIdSet;
    const hasOpponentWar = props.fightingOpponentIdsByNationId.get(id)?.some(opponent => opposingIds.has(opponent));
    const counts = props.legality.countsByNationId.get(id);
    setRelationFilter(hasOpponentWar ? "wars" : counts?.outgoing && counts?.incoming ? "eligible" : counts?.incoming ? "incoming" : "outgoing");
    // On a single-roster view, show the related side without losing checked rows.
    setMobileSide(attackerNationIdSet.has(id) ? "defenders" : "attackers");
  }, [focusId, props.fightingOpponentIdsByNationId, props.legality.countsByNationId, attackerNationIdSet, defenderNationIdSet]);
  React.useEffect(() => {
    if (focusId !== null && !attackerNationIdSet.has(focusId) && !defenderNationIdSet.has(focusId)) setFocusId(null);
  }, [focusId, attackerNationIdSet, defenderNationIdSet]);
  // Keep the related roster in view on narrow/touch layouts when switching sides.
  React.useEffect(() => {
    if (focusNation && window.matchMedia("(max-width: 1279px)").matches) {
      focusBandRef.current?.scrollIntoView({ block: "start" });
    }
  }, [focusNation?.nationId]);
  // Replay actions can focus a single nation on either side. Reveal its roster,
  // but leave the chosen side alone for a two-party war focus.
  React.useEffect(() => {
    if (props.canRemoveWarFacts || props.focusedNationIds.size !== 1) return;
    const id = [...props.focusedNationIds][0];
    if (attackerNationIdSet.has(id)) setMobileSide("attackers");
    else if (defenderNationIdSet.has(id)) setMobileSide("defenders");
  }, [props.canRemoveWarFacts, props.focusedNationIds, attackerNationIdSet, defenderNationIdSet]);
  const inspectNation = React.useCallback((id: number) => props.onReplayFocus({
    kind: "nation", id, label: props.lookupByNationId.get(id)?.nationName ?? `Nation ${id}`, nationIds: [id],
  }), [props.onReplayFocus, props.lookupByNationId]);
  const replayFocusId = props.focusedNationIds.size === 1 ? [...props.focusedNationIds][0] : null;
  const focusContext = React.useMemo(() => props.canRemoveWarFacts
    ? { mode: "opponents" as const, nationId: focusNation?.nationId ?? null, onFocus }
    : { mode: "replay" as const, nationId: replayFocusId, onFocus: inspectNation },
    [props.canRemoveWarFacts, focusNation?.nationId, onFocus, replayFocusId, inspectNation]);
  const filterForSide = (rows: readonly BlitzNationRow[], filter: RosterCoverageFilter, isOpposing: boolean) => {
    if (!props.canRemoveWarFacts) return rows;
    if (focusNation && isOpposing) return relatedRoster(rows, focusNation.nationId, relationFilter, props.fightingOpponentIdsByNationId, props.legality);
    return filterRoster(rows, filter, coverage, props.legality.countsByNationId);
  };
  const visibleAttackers = React.useMemo(() => filterForSide(props.attackerRows, attackerFilter, defenderFocused), [props.attackerRows, attackerFilter, defenderFocused, focusNation, relationFilter, props.canRemoveWarFacts, coverage, props.fightingOpponentIdsByNationId, props.legality]);
  const visibleDefenders = React.useMemo(() => filterForSide(props.defenderRows, defenderFilter, attackerFocused), [props.defenderRows, defenderFilter, attackerFocused, focusNation, relationFilter, props.canRemoveWarFacts, coverage, props.fightingOpponentIdsByNationId, props.legality]);
  const attackerCounts = React.useMemo(() => rosterCoverageCounts(props.attackerRows, coverage, props.legality.countsByNationId), [props.attackerRows, coverage, props.legality.countsByNationId]);
  const defenderCounts = React.useMemo(() => rosterCoverageCounts(props.defenderRows, coverage, props.legality.countsByNationId), [props.defenderRows, coverage, props.legality.countsByNationId]);
  const filterControl = (side: string, filter: RosterCoverageFilter, change: (filter: RosterCoverageFilter) => void, counts: ReturnType<typeof rosterCoverageCounts>, isOpposing: boolean) =>
    props.canRemoveWarFacts && !isOpposing ? <><span className="text-[11px] text-muted-foreground tabular-nums whitespace-nowrap" title="Nations with opposing incoming wars / nations declaring new openings">{counts.all - counts.uncovered} targeted · {counts.all - counts["no-openings"]} declaring</span><select aria-label={`${side} coverage filter`} className="h-7 max-w-[12rem] rounded border border-input bg-background px-1.5 text-xs" value={filter} onChange={event => change(event.target.value as RosterCoverageFilter)}>
      <option value="all">All nations ({counts.all})</option>
      <option value="no-openings">No outgoing opening ({counts["no-openings"]})</option>
      <option value="uncovered">No opposing war incoming ({counts.uncovered})</option>
      <option value="eligible">Additional matchup available ({counts.eligible})</option>
    </select></> : null;
  const relationCounts = React.useMemo(() => {
    if (!focusNation) return null;
    const id = focusNation.nationId;
    const opposingIds = attackerFocused ? defenderNationIdSet : attackerNationIdSet;
    const opponents = props.fightingOpponentIdsByNationId.get(id) ?? [];
    let wars = 0;
    let overlap = 0;
    for (const other of opponents) {
      if (!opposingIds.has(other)) continue;
      wars++;
      if (props.legality.isLegal(id, other) || props.legality.isLegal(other, id)) overlap++;
    }
    const counts = props.legality.countsByNationId.get(id);
    const eligible = counts?.either ?? 0;
    return { wars, eligible, outgoing: counts?.outgoing ?? 0, incoming: counts?.incoming ?? 0, related: wars + eligible - overlap };
  }, [focusNation, attackerFocused, defenderNationIdSet, attackerNationIdSet, props.fightingOpponentIdsByNationId, props.legality]);
  const sharedSectionProps = {
    nationEditsById: props.nationEditsById,
    effectiveNationById: props.effectiveNationById,
    lookupByNationId: props.lookupByNationId,
    fightingOpponentIdsByNationId: props.fightingOpponentIdsByNationId,
    warFactsByNationId: props.warFactsByNationId,
    warFacts: props.warFacts,
    legalOpponentCounts: props.legality.countsByNationId,
    traceByNationId: props.traceByNationId,
    selectedNationIds: props.selectedNationIds,
    onSelectedNationIdsChange: props.onSelectedNationIdsChange,
    onRemoveManualWar: props.onRemoveManualWar,
    onRemoveExistingWar: props.onRemoveExistingWar,
    onRemoveAssignment: props.onRemoveAssignment,
    onSetAssignmentPin: props.onSetAssignmentPin,
    canRemoveWarFacts: props.canRemoveWarFacts,
    focusedNationIds: focusNation ? new Set([focusNation.nationId]) : props.focusedNationIds,
    onReplayFocus: props.onReplayFocus,
  };
  const warningCount = props.warnings.length + props.diagnostics.length;

  return (
    <>
      <BlitzOpeningEditorContext.Provider value={props.openingEditor}>
      <BlitzRosterFocusContext.Provider value={focusContext}>
      {focusNation && relationCounts && <div ref={focusBandRef} className="flex scroll-mt-20 items-center flex-wrap gap-2 border-l-2 border-primary bg-primary/5 px-2 py-1">
        <span className="text-xs font-medium">{focusNation.nationName} <span className="text-muted-foreground">· {attackerFocused ? "Defenders" : "Attackers"}</span></span>
        <CompactSegmentedControl ariaLabel="Focused opponent filter" value={relationFilter} onChange={setRelationFilter} options={[
          { value: "wars", label: `Wars ${relationCounts.wars}` },
          { value: "outgoing", label: `Declare ${relationCounts.outgoing}`, title: `Nations ${focusNation.nationName} can declare on` },
          { value: "incoming", label: `Incoming ${relationCounts.incoming}`, title: `Nations that can declare on ${focusNation.nationName}` },
          { value: "eligible", label: `Either ${relationCounts.eligible}`, title: "Eligible in either direction" },
          { value: "related", label: `All ${relationCounts.related}`, title: "Existing, planned and eligible matchups" },
        ]} />
        <Button variant="ghost" size="sm" onClick={() => setFocusId(null)} aria-label="Clear matchup focus"><X className="size-3.5"/> Clear</Button>
      </div>}
      <div className="xl:hidden">
        <CompactSegmentedControl ariaLabel="Roster side" value={mobileSide} onChange={setMobileSide} options={[
          { value: "attackers", label: `Attackers ${visibleAttackers.length}` },
          { value: "defenders", label: `Defenders ${visibleDefenders.length}` },
        ]} />
      </div>
      <div className="grid gap-2 xl:grid-cols-2">
        <div className={mobileSide === "attackers" ? "min-w-0" : "hidden min-w-0 xl:block"}>
        <NationTableSection
          title="Attackers"
          rows={visibleAttackers}
          visibleCount={props.attackerRows.length}
          headerControl={filterControl("Attackers", attackerFilter, setAttackerFilter, attackerCounts, !!defenderFocused)}
          containerRef={props.attackerSectionRef}
          expandedRowIds={attackerExpandedRowIds}
          onExpandedRowIdsChange={handleAttackerExpandedRowIdsChange}
          {...sharedSectionProps}
        />
        </div>
        <div className={mobileSide === "defenders" ? "min-w-0" : "hidden min-w-0 xl:block"}>
        <NationTableSection
          title="Defenders"
          rows={visibleDefenders}
          visibleCount={props.defenderRows.length}
          headerControl={filterControl("Defenders", defenderFilter, setDefenderFilter, defenderCounts, !!attackerFocused)}
          containerRef={props.defenderSectionRef}
          expandedRowIds={defenderExpandedRowIds}
          onExpandedRowIdsChange={handleDefenderExpandedRowIdsChange}
          {...sharedSectionProps}
        />
        </div>
      </div>
      </BlitzRosterFocusContext.Provider>
      </BlitzOpeningEditorContext.Provider>
      {warningCount > 0 ? (
        <WarningDisclosure
          warnings={props.warnings}
          diagnostics={props.diagnostics}
          lookupByNationId={props.lookupByNationId}
        />
      ) : null}
    </>
  );
}
