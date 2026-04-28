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

/**
 * Result-tables block: the two side-by-side `NationTableSection`s plus the
 * shared `WarningDisclosure`. Pulled out of `index.tsx` so the page only
 * threads props once and the rendering tree is testable in isolation.
 */
export function BlitzResultTables(props: BlitzResultTablesProps) {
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
    expandedRowIds: props.expandedNationIds,
    onExpandedRowIdsChange: props.onExpandedNationIdsChange,
  };
  const warningCount = props.warnings.length + props.diagnostics.length;

  return (
    <>
      <div className="grid gap-3 xl:grid-cols-2">
        <NationTableSection
          title="Attackers"
          rows={props.attackerRows}
          containerRef={props.attackerSectionRef}
          {...sharedSectionProps}
        />
        <NationTableSection
          title="Defenders"
          rows={props.defenderRows}
          containerRef={props.defenderSectionRef}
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
