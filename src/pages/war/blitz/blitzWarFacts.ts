import type {
  BlitzAssignedWar,
  BlitzExistingWar,
  BlitzWarReplayState,
} from "./blitzApi";
import { directedWarKey, type DirectedWarFact } from "./blitzLegality";
import type { BlitzManualWarDraft } from "./blitzState";

function addWarFact(result: Map<string, DirectedWarFact>, fact: DirectedWarFact): void {
  if (!result.has(fact.key)) {
    result.set(fact.key, fact);
  }
}

export function buildDirectedWarFacts(options: {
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
    if (
      !Number.isFinite(declarerNationId) ||
      !Number.isFinite(targetNationId) ||
      declarerNationId <= 0 ||
      targetNationId <= 0 ||
      declarerNationId === targetNationId
    ) {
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

export function buildTraceDirectedWarFacts(wars: readonly BlitzWarReplayState[]): DirectedWarFact[] {
  return wars.map((war) => ({
    key: directedWarKey(war.declarerNationId, war.targetNationId),
    source: "trace",
    declarerNationId: war.declarerNationId,
    targetNationId: war.targetNationId,
    warTypeOrdinal: war.warTypeOrdinal,
  }));
}
