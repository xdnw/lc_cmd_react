import React from "react";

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
} from "./blitzLegality";
import type { BlitzEffectiveNationMathView } from "./blitzNationMath";
import type { BlitzPlannerState } from "./blitzState";
import { NationTableSection } from "./BlitzNationTable";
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
  legalOpponentIdsByNationId: Map<number, number[]>;
  traceByNationId: Map<number, BlitzNationReplayState>;
  selectedNationIds: ReadonlySet<number>;
  onSelectedNationIdsChange: (ids: Set<TableRowId>) => void;
  attackerSectionRef: React.RefObject<HTMLElement | null>;
  defenderSectionRef: React.RefObject<HTMLElement | null>;
  onRemoveManualWar: (id: string) => void;
  onRemoveExistingWar: (warId: number) => void;
  onRemoveAssignment: (declarerNationId: number, targetNationId: number) => void;
  canRemoveWarFacts: boolean;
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
  const sharedSectionProps = {
    nationEditsById: props.nationEditsById,
    effectiveNationById: props.effectiveNationById,
    lookupByNationId: props.lookupByNationId,
    fightingOpponentIdsByNationId: props.fightingOpponentIdsByNationId,
    warFactsByNationId: props.warFactsByNationId,
    warFacts: props.warFacts,
    legalOpponentIdsByNationId: props.legalOpponentIdsByNationId,
    traceByNationId: props.traceByNationId,
    selectedNationIds: props.selectedNationIds,
    onSelectedNationIdsChange: props.onSelectedNationIdsChange,
    onRemoveManualWar: props.onRemoveManualWar,
    onRemoveExistingWar: props.onRemoveExistingWar,
    onRemoveAssignment: props.onRemoveAssignment,
    canRemoveWarFacts: props.canRemoveWarFacts,
  };
  const warningCount = props.warnings.length + props.diagnostics.length;

  return (
    <>
      <div className="grid gap-3 xl:grid-cols-2">
        <NationTableSection
          title="Attackers"
          rows={props.attackerRows}
          containerRef={props.attackerSectionRef}
          expandedRowIds={attackerExpandedRowIds}
          onExpandedRowIdsChange={handleAttackerExpandedRowIdsChange}
          {...sharedSectionProps}
        />
        <NationTableSection
          title="Defenders"
          rows={props.defenderRows}
          containerRef={props.defenderSectionRef}
          expandedRowIds={defenderExpandedRowIds}
          onExpandedRowIdsChange={handleDefenderExpandedRowIdsChange}
          {...sharedSectionProps}
        />
      </div>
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
