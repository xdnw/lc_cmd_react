import { useMemo } from "react";

import type { BlitzMilitaryRules } from "@/lib/apitypes";

import type {
  BlitzAssignedWar,
  BlitzExistingWar,
  BlitzNationRow,
  BlitzPlanResponse,
  BlitzWarReplayState,
} from "./blitzApi";
import {
  buildOpponentLookupFromFacts,
  buildWarFactLookup,
  computeLocalLegalEdges,
  createLocalLegalEdgesCache,
  type DirectedWarFact,
  type LegalEdgeBlockReason,
  type LocalLegalEdges,
} from "./blitzLegality";
import type { BlitzEffectiveNationMathView } from "./blitzNationMath";
import {
  buildDirectedWarFacts,
  buildTraceDirectedWarFacts,
  passthroughEffectiveNation,
} from "./BlitzNationTable";
import type { BlitzManualWarDraft } from "./blitzState";

const EMPTY_LOCAL_LEGAL_EDGES: LocalLegalEdges = {
  legalOffensiveByDeclarer: new Map<number, Set<number>>(),
  legalDefensiveByTarget: new Map<number, Set<number>>(),
  blockReasonsByKey: new Map<string, LegalEdgeBlockReason[]>(),
};

type LegalOpponentIdsCache = {
  stabilize: (opponentsByNationId: Map<number, Set<number>>) => Map<number, number[]>;
};

type NumberArrayByIdCache = {
  stabilize: (valuesById: Map<number, readonly number[]>) => Map<number, number[]>;
};

function areNumberArraysEqual(left: readonly number[] | undefined, right: readonly number[]): boolean {
  return Boolean(left && left.length === right.length && left.every((value, index) => value === right[index]));
}

function createNumberArrayByIdCache(): NumberArrayByIdCache {
  let previous = new Map<number, number[]>();
  return {
    stabilize(valuesById) {
      const next = new Map<number, number[]>();
      valuesById.forEach((values, id) => {
        const nextValues = Array.from(values);
        const cached = previous.get(id);
        next.set(id, cached && areNumberArraysEqual(cached, nextValues) ? cached : nextValues);
      });
      previous = next;
      return next;
    },
  };
}

function createLegalOpponentIdsCache(): LegalOpponentIdsCache {
  let previous = new Map<number, number[]>();
  return {
    stabilize(opponentsByNationId) {
      const next = new Map<number, number[]>();
      opponentsByNationId.forEach((opponents, nationId) => {
        const sorted = Array.from(opponents).sort((left, right) => left - right);
        const cached = previous.get(nationId);
        if (cached && areNumberArraysEqual(cached, sorted)) {
          next.set(nationId, cached);
        } else {
          next.set(nationId, sorted);
        }
      });
      previous = next;
      return next;
    },
  };
}

export type BlitzDerivedDataInput = {
  activeResponse: BlitzPlanResponse | null;
  knownActiveWars: readonly BlitzExistingWar[];
  removedExistingWarIds: ReadonlySet<number>;
  removedAssignmentKeys: ReadonlySet<string>;
  manualWars: readonly BlitzManualWarDraft[];
  attackerRows: readonly BlitzNationRow[];
  defenderRows: readonly BlitzNationRow[];
  effectiveNationById: Map<number, BlitzEffectiveNationMathView>;
  rules: BlitzMilitaryRules | null;
  sideModeOrdinal: number;
  canRemoveWarFacts: boolean;
  traceFrameWars: readonly BlitzWarReplayState[] | undefined;
};

export type BlitzDerivedData = {
  assignments: BlitzAssignedWar[];
  existingWars: BlitzExistingWar[];
  activePairConflictWars: BlitzExistingWar[];
  warFacts: DirectedWarFact[];
  visibleWarFacts: DirectedWarFact[];
  warFactsByNationId: Map<number, DirectedWarFact[]>;
  fightingOpponentIdsByNationId: Map<number, number[]>;
  localLegalEdges: LocalLegalEdges;
  legalOpponentIdsByNationId: Map<number, number[]>;
};

/**
 * Derived data for the blitz planner page. Every output here is pure-keyed
 * on inputs and reuses cached arrays/maps where possible so editing one
 * nation only invalidates the buckets that actually changed.
 *
 * Caching ownership lives in this hook so the page component does not have
 * to thread `useRef`s for the legal-edges cache or the opponent-id array
 * cache. Consumers see referentially stable outputs across unrelated
 * renders.
 */
export function useBlitzDerivedData(input: BlitzDerivedDataInput): BlitzDerivedData {
  const {
    activeResponse, knownActiveWars, removedExistingWarIds, removedAssignmentKeys,
    manualWars, attackerRows, defenderRows, effectiveNationById, rules,
    sideModeOrdinal, canRemoveWarFacts, traceFrameWars,
  } = input;

  const assignments = useMemo(
    () => (activeResponse?.assignments ?? []).filter((assignment) => !removedAssignmentKeys.has(`${assignment.declarerNationId}:${assignment.targetNationId}`)),
    [activeResponse?.assignments, removedAssignmentKeys],
  );
  const existingWars = useMemo(
    () => (activeResponse?.existingWars ?? []).filter((war) => !removedExistingWarIds.has(war.warId)),
    [activeResponse?.existingWars, removedExistingWarIds],
  );
  const activePairConflictWars = useMemo(() => {
    const byWarId = new Map<number, BlitzExistingWar>();
    knownActiveWars.forEach((war) => {
      if (!removedExistingWarIds.has(war.warId)) byWarId.set(war.warId, war);
    });
    existingWars.forEach((war) => byWarId.set(war.warId, war));
    return Array.from(byWarId.values());
  }, [existingWars, knownActiveWars, removedExistingWarIds]);

  const warFacts = useMemo(
    () => buildDirectedWarFacts({ existingWars, assignments, manualWars }),
    [assignments, existingWars, manualWars],
  );
  const visibleWarFacts = useMemo(
    () => canRemoveWarFacts ? warFacts : buildTraceDirectedWarFacts(traceFrameWars ?? []),
    [canRemoveWarFacts, traceFrameWars, warFacts],
  );
  const warFactsByNationId = useMemo(() => buildWarFactLookup(visibleWarFacts), [visibleWarFacts]);
  const fightingOpponentIdsCache = useMemo(() => createNumberArrayByIdCache(), []);
  const fightingOpponentIdsByNationId = useMemo(
    () => fightingOpponentIdsCache.stabilize(buildOpponentLookupFromFacts(visibleWarFacts)),
    [fightingOpponentIdsCache, visibleWarFacts],
  );

  // Reused across `computeLocalLegalEdges` calls so unchanged directed pairs
  // skip the full evaluation. Editing one nation invalidates O(N) entries,
  // not O(N²).
  const localLegalEdgesCache = useMemo(() => createLocalLegalEdgesCache(), []);
  const localLegalEdges = useMemo<LocalLegalEdges>(() => {
    if (!rules) return EMPTY_LOCAL_LEGAL_EDGES;
    return computeLocalLegalEdges({
      attackerRows,
      defenderRows,
      effectiveNationById,
      warFacts,
      activePairConflictWars,
      rules,
      sideModeOrdinal,
      passthroughEffective: passthroughEffectiveNation,
      cache: localLegalEdgesCache,
    });
  }, [activePairConflictWars, attackerRows, defenderRows, effectiveNationById, localLegalEdgesCache, rules, sideModeOrdinal, warFacts]);

  // Per-nation opponent-id arrays. Held by a stable cache object so unchanged
  // buckets keep their array identity across renders even when
  // `localLegalEdges` recomputes — the row-tuple cache in BlitzNationTable
  // depends on this referential stability to avoid rebuilding every row
  // whenever any one nation's overrides change.
  const legalOpponentIdsCache = useMemo(() => createLegalOpponentIdsCache(), []);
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
    return legalOpponentIdsCache.stabilize(merged);
  }, [legalOpponentIdsCache, localLegalEdges.legalDefensiveByTarget, localLegalEdges.legalOffensiveByDeclarer]);

  return {
    assignments,
    existingWars,
    activePairConflictWars,
    warFacts,
    visibleWarFacts,
    warFactsByNationId,
    fightingOpponentIdsByNationId,
    localLegalEdges,
    legalOpponentIdsByNationId,
  };
}
