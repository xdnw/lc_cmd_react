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

  const fixedByPair = new Map(options.manualWars.map(war => [directedWarKey(Number(war.declarerNationId), Number(war.targetNationId)), war]));
  options.assignments.forEach((assignment) => {
    addWarFact(result, {
      key: directedWarKey(assignment.declarerNationId, assignment.targetNationId),
      source: "assignment",
      declarerNationId: assignment.declarerNationId,
      targetNationId: assignment.targetNationId,
      warTypeOrdinal: assignment.warTypeOrdinal,
      assignmentSourceOrdinal: assignment.sourceOrdinal,
      initialAttackTypeOrdinal: assignment.initialAttackTypeOrdinal,
      manualWarId: fixedByPair.get(directedWarKey(assignment.declarerNationId, assignment.targetNationId))?.id,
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

/** The opening shown by buildDirectedWarFacts, never existing/trace wars.
 * Preserve server attack/type metadata where present; manual-only rows have no suggested attack. */
export function reviewedOpeningAssignments(
  facts: readonly DirectedWarFact[],
  assignments: readonly BlitzAssignedWar[],
): BlitzAssignedWar[] {
  const byPair = new Map(assignments.map(war => [directedWarKey(war.declarerNationId, war.targetNationId), war]));
  return facts.flatMap(fact => {
    if (fact.source === "assignment") {
      const assignment = byPair.get(fact.key);
      return assignment ? [assignment] : [];
    }
    if (fact.source !== "manual") return [];
    return [{
      declarerNationId: fact.declarerNationId,
      targetNationId: fact.targetNationId,
      warTypeOrdinal: fact.warTypeOrdinal,
      sourceOrdinal: 0,
      initialAttackTypeOrdinal: -1,
    }];
  });
}

export function buildTraceDirectedWarFacts(wars: readonly BlitzWarReplayState[]): DirectedWarFact[] {
  return wars.map((war) => ({
    key: directedWarKey(war.declarerNationId, war.targetNationId),
    source: "trace",
    traceWar: war,
    declarerNationId: war.declarerNationId,
    targetNationId: war.targetNationId,
    warTypeOrdinal: war.warTypeOrdinal,
  }));
}
