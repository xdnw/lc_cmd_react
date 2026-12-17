import { useMemo } from "react";

import type { BlitzMilitaryRules } from "@/lib/apitypes";

import type {
  BlitzAssignedWar,
  BlitzExistingWar,
  BlitzNationRow,
  BlitzPairLockout,
  BlitzPlanResponse,
  BlitzWarReplayState,
} from "./blitzApi";
import {
  assignments as decodeAssignments,
  existingWars as decodeExistingWars,
  pairLockouts as decodePairLockouts,
} from "./blitzApi";
import {
  applyLocalPairExclusions,
  buildOpponentLookupFromFacts,
  buildWarFactLookup,
  indexLocalLegality,
  EMPTY_LOCAL_LEGALITY,
  type DirectedWarFact,
  type LocalLegality,
} from "./blitzLegality";
import type { BlitzEffectiveNationMathView } from "./blitzNationMath";
import {
  buildDirectedWarFacts,
  buildTraceDirectedWarFacts,
  passthroughEffectiveNation,
} from "./BlitzNationTable";
import type { BlitzManualWarDraft } from "./blitzState";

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

export type BlitzDerivedDataInput = {
  activeResponse: BlitzPlanResponse | null;
  removedExistingWarIds: ReadonlySet<number>;
  removedAssignmentKeys: ReadonlySet<string>;
  manualWars: readonly BlitzManualWarDraft[];
  attackerRows: readonly BlitzNationRow[];
  defenderRows: readonly BlitzNationRow[];
  effectiveNationById: Map<number, BlitzEffectiveNationMathView>;
  rules: BlitzMilitaryRules | null;
  sideModeOrdinal: number;
  showingReplay: boolean;
  traceFrameWars: readonly BlitzWarReplayState[] | undefined;
};

export type BlitzDerivedData = {
  assignments: BlitzAssignedWar[];
  existingWars: BlitzExistingWar[];
  pairLockouts: BlitzPairLockout[];
  warFacts: DirectedWarFact[];
  visibleWarFacts: DirectedWarFact[];
  warFactsByNationId: Map<number, DirectedWarFact[]>;
  fightingOpponentIdsByNationId: Map<number, number[]>;
  legality: LocalLegality;
};

/**
 * Pure-keyed draft/visible facts and one role-aware eligibility index.
 * Reuse unchanged fighting buckets and avoid materializing opposing pairs.
 * Replay has no draft eligibility, and unrelated renders reuse the index.
 */
export function useBlitzDerivedData(input: BlitzDerivedDataInput): BlitzDerivedData {
  const {
    activeResponse, removedExistingWarIds, removedAssignmentKeys,
    manualWars, attackerRows, defenderRows, effectiveNationById, rules,
    sideModeOrdinal, showingReplay, traceFrameWars,
  } = input;

  const assignments = useMemo(
    () => decodeAssignments(activeResponse).filter((assignment) => !removedAssignmentKeys.has(`${assignment.declarerNationId}:${assignment.targetNationId}`)),
    [activeResponse, removedAssignmentKeys],
  );
  const responseExistingWars = useMemo(() => decodeExistingWars(activeResponse), [activeResponse]);
  const existingWars = useMemo(
    () => responseExistingWars.filter((war) => !removedExistingWarIds.has(war.warId)),
    [responseExistingWars, removedExistingWarIds],
  );
  const responsePairLockouts = useMemo(() => decodePairLockouts(activeResponse), [activeResponse]);
  const pairLockouts = useMemo(
    () => applyLocalPairExclusions(responsePairLockouts, responseExistingWars, removedExistingWarIds),
    [responsePairLockouts, responseExistingWars, removedExistingWarIds],
  );

  const warFacts = useMemo(
    () => buildDirectedWarFacts({ existingWars, assignments, manualWars }),
    [assignments, existingWars, manualWars],
  );
  const visibleWarFacts = useMemo(
    () => showingReplay ? buildTraceDirectedWarFacts(traceFrameWars ?? []) : warFacts,
    [showingReplay, traceFrameWars, warFacts],
  );
  const warFactsByNationId = useMemo(() => buildWarFactLookup(visibleWarFacts), [visibleWarFacts]);
  const fightingOpponentIdsCache = useMemo(() => createNumberArrayByIdCache(), []);
  const fightingOpponentIdsByNationId = useMemo(
    () => fightingOpponentIdsCache.stabilize(buildOpponentLookupFromFacts(visibleWarFacts)),
    [fightingOpponentIdsCache, visibleWarFacts],
  );

  const legality = useMemo<LocalLegality>(() => {
    if (!rules || showingReplay) return EMPTY_LOCAL_LEGALITY;
    return indexLocalLegality({
      attackerRows, defenderRows, effectiveNationById, warFacts, pairLockouts,
      rules, sideModeOrdinal, passthroughEffective: passthroughEffectiveNation,
    });
  }, [attackerRows, defenderRows, effectiveNationById, pairLockouts, rules, sideModeOrdinal, showingReplay, warFacts]);

  return {
    assignments,
    existingWars,
    pairLockouts,
    warFacts,
    visibleWarFacts,
    warFactsByNationId,
    fightingOpponentIdsByNationId,
    legality,
  };
}
