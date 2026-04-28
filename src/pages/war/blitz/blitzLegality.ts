import type { BlitzMilitaryRules } from "@/lib/apitypes";
import { formatDecimal } from "@/lib/utils";

import type {
  BlitzNationRow,
  BlitzPairLockout,
} from "./blitzApi";
import type { BlitzEffectiveNationMathView } from "./blitzNationMath";

// Frontend-owned legality computation.
//
// Backend `BlitzPlanResponse.legalEdges` is the canonical answer for the
// state THE BACKEND SAW LAST PLANNER RUN, but it goes stale the moment the
// user edits anything (clearBeige, clearVacationMode, forceActive, MMR,
// projects, research, etc.). The hover overlay and the manual-declare
// validator both need to match what the user is looking at right now, so
// they both consume the local computation here. A planner re-run still
// re-derives canonical legality (slot accounting, 12-turn lockouts, etc.).

export type DirectedWarFactSource = "existing" | "assignment" | "manual" | "trace";

export type DirectedWarFact = {
  key: string;
  source: DirectedWarFactSource;
  declarerNationId: number;
  targetNationId: number;
  warTypeOrdinal: number;
  warId?: number;
  manualWarId?: string;
  assignmentSourceOrdinal?: number;
};

export type LegalEdgeBlockReason =
  | "outside-score-range"
  | "declarer-vm"
  | "target-vm"
  | "target-beige"
  | "declarer-inactive"
  | "target-inactive"
  | "active-war-pair"
  | "recent-war-pair"
  | "declarer-no-offensive-slot"
  | "target-no-defensive-slot"
  | "side-mode";

export type LocalLegalEdges = {
  legalOffensiveByDeclarer: Map<number, Set<number>>;
  legalDefensiveByTarget: Map<number, Set<number>>;
  blockReasonsByKey: Map<string, LegalEdgeBlockReason[]>;
};

// Per-directed-pair cache reused across calls so unchanged pairs skip the
// `evaluatePairLegality` allocation. Hand a stable cache object in via
// `computeLocalLegalEdges({ cache })`; the function mutates entries in
// place. For a 200×200 population, editing one nation only invalidates the
// O(N) pairs that touch it; the remaining O(N²) pairs reuse cached reasons.
type LegalEdgeCacheEntry = {
  declarerView: BlitzEffectiveNationMathView;
  targetView: BlitzEffectiveNationMathView;
  declarerSlotsRemaining: number;
  targetSlotsRemaining: number;
  pairLockoutActive: boolean | null;
  sideModeOrdinal: number;
  rules: BlitzMilitaryRules;
  reasons: LegalEdgeBlockReason[];
};
export type LocalLegalEdgesCache = {
  entries: Map<string, LegalEdgeCacheEntry>;
};
export function createLocalLegalEdgesCache(): LocalLegalEdgesCache {
  return { entries: new Map() };
}

export type BlitzNationLabel = Pick<BlitzNationRow, "nationName" | "allianceId" | "allianceName">;

const SIDE_MODE_ATTACKERS_ONLY = 0;
const SIDE_MODE_DEFENDERS_ONLY = 1;

export function directedWarKey(declarerNationId: number, targetNationId: number): string {
  return `${declarerNationId}:${targetNationId}`;
}

export function formatNationLabel(nationId: number, labelById: Map<number, BlitzNationLabel>): string {
  return labelById.get(nationId)?.nationName || `Nation ${nationId}`;
}

export function isInWarRange(declarerScore: number, targetScore: number, rules: BlitzMilitaryRules): boolean {
  if (declarerScore <= 0 || targetScore <= 0) {
    return false;
  }
  return targetScore >= declarerScore * rules.warRangeMin && targetScore <= declarerScore * rules.warRangeMax;
}

function isPairLegalForSideMode(sideModeOrdinal: number, declarerOnAttackerSide: boolean): boolean {
  if (sideModeOrdinal === SIDE_MODE_ATTACKERS_ONLY) return declarerOnAttackerSide;
  if (sideModeOrdinal === SIDE_MODE_DEFENDERS_ONLY) return !declarerOnAttackerSide;
  return true;
}

function recordLegal(map: Map<number, Set<number>>, key: number, value: number): void {
  const bucket = map.get(key) ?? new Set<number>();
  bucket.add(value);
  map.set(key, bucket);
}

function evaluatePairLegality(options: {
  declarer: BlitzNationRow;
  target: BlitzNationRow;
  declarerEffective: BlitzEffectiveNationMathView;
  targetEffective: BlitzEffectiveNationMathView;
  declarerOnAttackerSide: boolean;
  rules: BlitzMilitaryRules;
  sideModeOrdinal: number;
  declarerSlotsRemaining: number;
  targetSlotsRemaining: number;
  pairLockoutActive: boolean | null;
}): LegalEdgeBlockReason[] {
  const reasons: LegalEdgeBlockReason[] = [];
  if (!isPairLegalForSideMode(options.sideModeOrdinal, options.declarerOnAttackerSide)) {
    reasons.push("side-mode");
  }
  if (!isInWarRange(options.declarerEffective.effectiveScore, options.targetEffective.effectiveScore, options.rules)) {
    reasons.push("outside-score-range");
  }
  if ((options.declarerEffective.vmTurns ?? 0) > 0) {
    reasons.push("declarer-vm");
  }
  if ((options.targetEffective.vmTurns ?? 0) > 0) {
    reasons.push("target-vm");
  }
  // P&W rule: beige nations may DECLARE freely; only the target's beige
  // state blocks the edge. Declarer beige is intentionally not in this list.
  if ((options.targetEffective.beigeTurns ?? 0) > 0) {
    reasons.push("target-beige");
  }
  if (options.declarerEffective.activeOrdinal === 1) {
    reasons.push("declarer-inactive");
  }
  if (options.targetEffective.activeOrdinal === 1) {
    reasons.push("target-inactive");
  }
  if (options.pairLockoutActive === true) {
    reasons.push("active-war-pair");
  } else if (options.pairLockoutActive === false) {
    reasons.push("recent-war-pair");
  }
  if (options.declarerSlotsRemaining <= 0) {
    reasons.push("declarer-no-offensive-slot");
  }
  if (options.targetSlotsRemaining <= 0) {
    reasons.push("target-no-defensive-slot");
  }
  return reasons;
}

export function computeLocalLegalEdges(options: {
  attackerRows: readonly BlitzNationRow[];
  defenderRows: readonly BlitzNationRow[];
  effectiveNationById: Map<number, BlitzEffectiveNationMathView>;
  warFacts: readonly DirectedWarFact[];
  pairLockouts: readonly BlitzPairLockout[];
  rules: BlitzMilitaryRules;
  sideModeOrdinal: number;
  passthroughEffective: (row: BlitzNationRow) => BlitzEffectiveNationMathView;
  cache?: LocalLegalEdgesCache;
}): LocalLegalEdges {
  const legalOffensiveByDeclarer = new Map<number, Set<number>>();
  const legalDefensiveByTarget = new Map<number, Set<number>>();
  const blockReasonsByKey = new Map<string, LegalEdgeBlockReason[]>();
  const cacheEntries = options.cache?.entries;
  const seenKeys = cacheEntries ? new Set<string>() : null;

  const effectiveFor = (row: BlitzNationRow): BlitzEffectiveNationMathView =>
    options.effectiveNationById.get(row.nationId) ?? options.passthroughEffective(row);

  const pairLockoutByKey = new Map<string, BlitzPairLockout>();
  options.pairLockouts.forEach((lockout) => {
    pairLockoutByKey.set(directedWarKey(lockout.declarerNationId, lockout.targetNationId), lockout);
  });

  // Slot accounting matches `countDraftSlotUse` in BlitzNationTable so the
  // hover legality and the off|def column count from the same source of
  // truth.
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

  const slotsRemaining = (row: BlitzNationRow): { offensive: number; defensive: number } => {
    const used = draftSlotUseByNationId.get(row.nationId) ?? { offensive: 0, defensive: 0 };
    return {
      offensive: Math.max(0, row.freeOffensiveSlots - used.offensive),
      defensive: Math.max(0, row.freeDefensiveSlots - used.defensive),
    };
  };

  const evaluate = (declarer: BlitzNationRow, target: BlitzNationRow, declarerOnAttackerSide: boolean): void => {
    const key = directedWarKey(declarer.nationId, target.nationId);
    if (blockReasonsByKey.has(key)) return;
    const declarerEffective = effectiveFor(declarer);
    const targetEffective = effectiveFor(target);
    const declarerSlots = slotsRemaining(declarer);
    const targetSlots = slotsRemaining(target);
    const pairLockoutActive = pairLockoutByKey.get(key)?.active ?? null;

    let reasons: LegalEdgeBlockReason[] | undefined;
    const cached = cacheEntries?.get(key);
    if (
      cached
      && cached.declarerView === declarerEffective
      && cached.targetView === targetEffective
      && cached.declarerSlotsRemaining === declarerSlots.offensive
      && cached.targetSlotsRemaining === targetSlots.defensive
      && cached.pairLockoutActive === pairLockoutActive
      && cached.sideModeOrdinal === options.sideModeOrdinal
      && cached.rules === options.rules
    ) {
      reasons = cached.reasons;
    } else {
      reasons = evaluatePairLegality({
        declarer,
        target,
        declarerEffective,
        targetEffective,
        declarerOnAttackerSide,
        rules: options.rules,
        sideModeOrdinal: options.sideModeOrdinal,
        declarerSlotsRemaining: declarerSlots.offensive,
        targetSlotsRemaining: targetSlots.defensive,
        pairLockoutActive,
      });
      cacheEntries?.set(key, {
        declarerView: declarerEffective,
        targetView: targetEffective,
        declarerSlotsRemaining: declarerSlots.offensive,
        targetSlotsRemaining: targetSlots.defensive,
        pairLockoutActive,
        sideModeOrdinal: options.sideModeOrdinal,
        rules: options.rules,
        reasons,
      });
    }
    seenKeys?.add(key);

    if (reasons.length === 0) {
      recordLegal(legalOffensiveByDeclarer, declarer.nationId, target.nationId);
      recordLegal(legalDefensiveByTarget, target.nationId, declarer.nationId);
    }
    blockReasonsByKey.set(key, reasons);
  };

  options.attackerRows.forEach((attacker) => {
    options.defenderRows.forEach((defender) => {
      evaluate(attacker, defender, true);
      evaluate(defender, attacker, false);
    });
  });

  // Drop cache entries for pairs that no longer exist (population changes).
  if (cacheEntries && seenKeys) {
    for (const key of Array.from(cacheEntries.keys())) {
      if (!seenKeys.has(key)) cacheEntries.delete(key);
    }
  }

  return { legalOffensiveByDeclarer, legalDefensiveByTarget, blockReasonsByKey };
}

const LOCAL_BLOCK_REASON_LABELS: Record<LegalEdgeBlockReason, string> = {
  "outside-score-range": "outside score range",
  "declarer-vm": "declarer in vacation mode",
  "target-vm": "target in vacation mode",
  "target-beige": "target on beige",
  "declarer-inactive": "declarer forced inactive",
  "target-inactive": "target forced inactive",
  "active-war-pair": "active war on same opponent pair",
  "recent-war-pair": "war on same opponent pair within the lockout window",
  "declarer-no-offensive-slot": "declarer has no free offensive slot",
  "target-no-defensive-slot": "target has no free defensive slot",
  "side-mode": "not allowed by current side mode",
};

export function formatLocalBlockReason(
  reason: LegalEdgeBlockReason,
  declarer: BlitzNationRow | undefined,
  target: BlitzNationRow | undefined,
  declarerEffective: BlitzEffectiveNationMathView | undefined,
  targetEffective: BlitzEffectiveNationMathView | undefined,
  rules: BlitzMilitaryRules,
  lookupByNationId: Map<number, BlitzNationLabel>,
): string {
  switch (reason) {
    case "outside-score-range": {
      const declarerScore = declarerEffective?.effectiveScore ?? 0;
      const targetScore = targetEffective?.effectiveScore ?? 0;
      if (declarer && target && declarerScore > 0 && targetScore > 0) {
        return `${formatNationLabel(target.nationId, lookupByNationId)} score ${formatDecimal(targetScore)} not in ${formatDecimal(declarerScore * rules.warRangeMin)}-${formatDecimal(declarerScore * rules.warRangeMax)}`;
      }
      return LOCAL_BLOCK_REASON_LABELS[reason];
    }
    case "declarer-vm":
      return declarer
        ? `${formatNationLabel(declarer.nationId, lookupByNationId)} is in vacation mode (VM:${declarerEffective?.vmTurns ?? 0})`
        : LOCAL_BLOCK_REASON_LABELS[reason];
    case "target-vm":
      return target
        ? `${formatNationLabel(target.nationId, lookupByNationId)} is in vacation mode (VM:${targetEffective?.vmTurns ?? 0})`
        : LOCAL_BLOCK_REASON_LABELS[reason];
    case "target-beige":
      return target
        ? `${formatNationLabel(target.nationId, lookupByNationId)} is on beige (${targetEffective?.beigeTurns ?? 0}t)`
        : LOCAL_BLOCK_REASON_LABELS[reason];
    case "declarer-inactive":
      return declarer
        ? `${formatNationLabel(declarer.nationId, lookupByNationId)} is forced inactive`
        : LOCAL_BLOCK_REASON_LABELS[reason];
    case "target-inactive":
      return target
        ? `${formatNationLabel(target.nationId, lookupByNationId)} is forced inactive`
        : LOCAL_BLOCK_REASON_LABELS[reason];
    case "active-war-pair":
      return declarer && target
        ? `${formatNationLabel(declarer.nationId, lookupByNationId)} and ${formatNationLabel(target.nationId, lookupByNationId)} already have an active war`
        : LOCAL_BLOCK_REASON_LABELS[reason];
    case "recent-war-pair":
      return declarer && target
        ? `${formatNationLabel(declarer.nationId, lookupByNationId)} and ${formatNationLabel(target.nationId, lookupByNationId)} fought within the last ${rules.sameOpponentLockoutTurns} turns`
        : LOCAL_BLOCK_REASON_LABELS[reason];
    case "declarer-no-offensive-slot":
      return declarer
        ? `${formatNationLabel(declarer.nationId, lookupByNationId)} has no free offensive slot`
        : LOCAL_BLOCK_REASON_LABELS[reason];
    case "target-no-defensive-slot":
      return target
        ? `${formatNationLabel(target.nationId, lookupByNationId)} has no free defensive slot`
        : LOCAL_BLOCK_REASON_LABELS[reason];
    default:
      return LOCAL_BLOCK_REASON_LABELS[reason];
  }
}

export function buildWarFactLookup(facts: readonly DirectedWarFact[]): Map<number, DirectedWarFact[]> {
  const result = new Map<number, DirectedWarFact[]>();
  facts.forEach((fact) => {
    [fact.declarerNationId, fact.targetNationId].forEach((nationId) => {
      const bucket = result.get(nationId) ?? [];
      bucket.push(fact);
      result.set(nationId, bucket);
    });
  });
  return result;
}

export function buildOpponentLookupFromFacts(facts: readonly DirectedWarFact[]): Map<number, number[]> {
  const result = new Map<number, Set<number>>();
  facts.forEach((fact) => {
    const declarerBucket = result.get(fact.declarerNationId) ?? new Set<number>();
    declarerBucket.add(fact.targetNationId);
    result.set(fact.declarerNationId, declarerBucket);

    const targetBucket = result.get(fact.targetNationId) ?? new Set<number>();
    targetBucket.add(fact.declarerNationId);
    result.set(fact.targetNationId, targetBucket);
  });

  return new Map(Array.from(result.entries()).map(([nationId, opponents]) => [
    nationId,
    Array.from(opponents).sort((left, right) => left - right),
  ]));
}

export function countDraftSlotUse(facts: readonly DirectedWarFact[], nationId: number): { offensive: number; defensive: number } {
  return facts.reduce((counts, fact) => {
    if (fact.source === "existing") {
      return counts;
    }
    if (fact.declarerNationId === nationId) {
      counts.offensive += 1;
    }
    if (fact.targetNationId === nationId) {
      counts.defensive += 1;
    }
    return counts;
  }, { offensive: 0, defensive: 0 });
}
