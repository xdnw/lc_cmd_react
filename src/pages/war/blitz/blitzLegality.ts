import type { BlitzMilitaryRules } from "@/lib/apitypes";
import { formatDecimal } from "@/lib/utils";

import type {
  BlitzNationRow,
  BlitzExistingWar,
  BlitzPairLockout,
  BlitzWarReplayState,
} from "./blitzApi";
import type { BlitzEffectiveNationMathView } from "./blitzNationMath";

// Frontend-owned legality computation.
//
// The backend validates submitted declarations for the state it sees during a
// planner run. After the response arrives, edits to beige/vacation state,
// activity, policy, MMR, projects, and research are frontend-local, so the
// hover overlay and manual-declare validator both consume this computation.
// Pair lockouts stay backend-owned and arrive as compact directed lanes.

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
  initialAttackTypeOrdinal?: number;
  traceWar?: BlitzWarReplayState;
};

export type LegalEdgeBlockReason =
  | "outside-score-range"
  | "declarer-vm"
  | "target-vm"
  | "target-beige"
  | "declarer-inactive"
  | "active-war-pair"
  | "planned-war-pair"
  | "recent-war-pair"
  | "declarer-no-offensive-slot"
  | "target-no-defensive-slot"
  | "side-mode";

export type LegalOpponentCounts = { outgoing: number; incoming: number; either: number };

export type LocalLegality = {
  countsByNationId: ReadonlyMap<number, LegalOpponentCounts>;
  isLegal: (declarerId: number, targetId: number) => boolean;
  reasons: (declarerId: number, targetId: number) => LegalEdgeBlockReason[] | undefined;
};

export const EMPTY_LOCAL_LEGALITY: LocalLegality = {
  countsByNationId: new Map(),
  isLegal: () => false,
  reasons: () => undefined,
};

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
  if (!validScore(declarerScore) || !validScore(targetScore)) {
    return false;
  }
  return targetScore >= declarerScore * rules.warRangeMin && targetScore <= declarerScore * rules.warRangeMax;
}

function isPairLegalForSideMode(sideModeOrdinal: number, declarerOnAttackerSide: boolean): boolean {
  if (sideModeOrdinal === SIDE_MODE_ATTACKERS_ONLY) return declarerOnAttackerSide;
  if (sideModeOrdinal === SIDE_MODE_DEFENDERS_ONLY) return !declarerOnAttackerSide;
  return true;
}

function validScore(score: number): boolean {
  return Number.isFinite(score) && score > 0;
}

type NationEligibility = {
  id: number;
  side: 0 | 1;
  score: number;
  outgoingBlocks: LegalEdgeBlockReason[];
  incomingBlocks: LegalEdgeBlockReason[];
};

/** Independent nation constraints, shared by range counts and detailed pair validation. */
function nationEligibility(
  row: BlitzNationRow,
  effective: BlitzEffectiveNationMathView,
  side: 0 | 1,
  sideModeOrdinal: number,
  slots: DraftSlotUse,
): NationEligibility {
  const vm = (effective.vmTurns ?? 0) > 0;
  const outgoingBlocks: LegalEdgeBlockReason[] = [];
  const incomingBlocks: LegalEdgeBlockReason[] = [];
  if (!isPairLegalForSideMode(sideModeOrdinal, side === 0)) outgoingBlocks.push("side-mode");
  if (vm) {
    outgoingBlocks.push("declarer-vm");
    incomingBlocks.push("target-vm");
  }
  if ((effective.beigeTurns ?? 0) > 0) incomingBlocks.push("target-beige");
  if (effective.activeOrdinal === 1) outgoingBlocks.push("declarer-inactive");
  if (slots.offensive <= 0) outgoingBlocks.push("declarer-no-offensive-slot");
  if (slots.defensive <= 0) incomingBlocks.push("target-no-defensive-slot");
  return { id: row.nationId, side, score: effective.effectiveScore, outgoingBlocks, incomingBlocks };
}

/** Adjust the backend's opening free-slot lanes only for wars still present in
 * that response and newly excluded in the local draft. A new response has
 * already applied its exclusions, so no slot can be released twice. */
export function applyLocalWarExclusions(
  rows: BlitzNationRow[],
  existingWars: readonly BlitzExistingWar[],
  excludedWarIds: ReadonlySet<number>,
  defensiveSlotCap: number,
): BlitzNationRow[] {
  if (!excludedWarIds.size) return rows;
  const released = new Map<number, DraftSlotUse>();
  const retained = new Map<number, DraftSlotUse>();
  for (const war of existingWars) {
    const counts = excludedWarIds.has(war.warId) ? released : retained;
    bumpDraftSlot(counts, war.attackerNationId, "offensive");
    bumpDraftSlot(counts, war.defenderNationId, "defensive");
  }
  return rows.map(row => {
    const slots = released.get(row.nationId);
    const stillOccupied = retained.get(row.nationId) ?? ZERO_DRAFT_SLOTS;
    return slots ? {
      ...row,
      freeOffensiveSlots: Math.max(0, Math.min(row.maxOffensiveSlots - stillOccupied.offensive, row.freeOffensiveSlots + slots.offensive)),
      freeDefensiveSlots: Math.max(0, Math.min(defensiveSlotCap - stillOccupied.defensive, row.freeDefensiveSlots + slots.defensive)),
    } : row;
  });
}

/** Active locks are reciprocally removed only for a returned war explicitly
 * excluded from the scenario. Historical locks and unmodeled active wars stay. */
export function applyLocalPairExclusions(
  lockouts: BlitzPairLockout[],
  existingWars: readonly BlitzExistingWar[],
  excludedWarIds: ReadonlySet<number>,
): BlitzPairLockout[] {
  if (!excludedWarIds.size) return lockouts;
  const removed = new Set<string>();
  const retained = new Set<string>();
  for (const war of existingWars) {
    const store = excludedWarIds.has(war.warId) ? removed : retained;
    store.add(directedWarKey(war.attackerNationId, war.defenderNationId));
    store.add(directedWarKey(war.defenderNationId, war.attackerNationId));
  }
  return lockouts.filter(lock => {
    const key = directedWarKey(lock.declarerNationId, lock.targetNationId);
    return !lock.active || !removed.has(key) || retained.has(key);
  });
}

export type DraftSlotUse = { offensive: number; defensive: number };
const ZERO_DRAFT_SLOTS: DraftSlotUse = { offensive: 0, defensive: 0 };

function bumpDraftSlot(map: Map<number, DraftSlotUse>, nationId: number, key: keyof DraftSlotUse) {
  const bucket = map.get(nationId) ?? { offensive: 0, defensive: 0 };
  bucket[key] += 1;
  map.set(nationId, bucket);
}

/** New opening declarations only; existing wars are already in free-slot lanes. */
export function indexDraftSlots(facts: readonly DirectedWarFact[]): Map<number, DraftSlotUse> {
  const result = new Map<number, DraftSlotUse>();
  for (const fact of facts) {
    if (fact.source !== "assignment" && fact.source !== "manual") continue;
    bumpDraftSlot(result, fact.declarerNationId, "offensive");
    bumpDraftSlot(result, fact.targetNationId, "defensive");
  }
  return result;
}

export function remainingDraftSlots(row: BlitzNationRow | undefined, used: DraftSlotUse = ZERO_DRAFT_SLOTS): DraftSlotUse {
  if (!row) return ZERO_DRAFT_SLOTS;
  return {
    offensive: Math.max(0, row.freeOffensiveSlots - used.offensive),
    defensive: Math.max(0, row.freeDefensiveSlots - used.defensive),
  };
}

type ScorePools = {
  outgoing: number[];
  incoming: number[];
  both: number[];
};

function firstIndex(scores: readonly number[], predicate: (score: number) => boolean): number {
  let low = 0;
  let high = scores.length;
  while (low < high) {
    const mid = low + Math.floor((high - low) / 2);
    if (predicate(scores[mid])) high = mid;
    else low = mid + 1;
  }
  return low;
}

/**
 * A single immutable draft eligibility index, not an all-pairs graph. Compute
 * exact counts from sorted role-eligible scores, then correct the sparse
 * exceptional pairs (cooldowns/active and planned pairs).
 * Build O(N log N + W + L), space O(N + W + L). Each direct pair is O(1);
 * a focused roster visits only the opposing rows it needs.
 */
export function indexLocalLegality(options: {
  attackerRows: readonly BlitzNationRow[];
  defenderRows: readonly BlitzNationRow[];
  effectiveNationById: Map<number, BlitzEffectiveNationMathView>;
  warFacts: readonly DirectedWarFact[];
  pairLockouts: readonly BlitzPairLockout[];
  rules: BlitzMilitaryRules;
  sideModeOrdinal: number;
  passthroughEffective: (row: BlitzNationRow) => BlitzEffectiveNationMathView;
}): LocalLegality {
  const { rules } = options;
  const nodes = new Map<number, NationEligibility>();
  const pools: [ScorePools, ScorePools] = [
    { outgoing: [], incoming: [], both: [] },
    { outgoing: [], incoming: [], both: [] },
  ];
  const slotUse = indexDraftSlots(options.warFacts);
  const addRows = (rows: readonly BlitzNationRow[], side: 0 | 1) => {
    for (const row of rows) {
      const node = nationEligibility(row,
        options.effectiveNationById.get(row.nationId) ?? options.passthroughEffective(row),
        side, options.sideModeOrdinal, remainingDraftSlots(row, slotUse.get(row.nationId)));
      nodes.set(node.id, node);
      if (!validScore(node.score)) continue;
      const outgoing = !node.outgoingBlocks.length;
      const incoming = !node.incomingBlocks.length;
      if (outgoing) pools[side].outgoing.push(node.score);
      if (incoming) pools[side].incoming.push(node.score);
      if (outgoing && incoming) pools[side].both.push(node.score);
    }
  };
  addRows(options.attackerRows, 0);
  addRows(options.defenderRows, 1);
  for (const pool of pools)
    for (const scores of [pool.outgoing, pool.incoming, pool.both]) scores.sort((a, b) => a - b);

  const lockouts = new Map<string, boolean>();
  const plannedPairs = new Set<string>();
  const exceptionalNeighbors = new Map<number, Set<number>>();
  const notePair = (a: number, b: number) => {
    for (const [id, other] of [[a, b], [b, a]]) {
      const neighbors = exceptionalNeighbors.get(id) ?? new Set<number>();
      neighbors.add(other);
      exceptionalNeighbors.set(id, neighbors);
    }
  };
  for (const lock of options.pairLockouts) {
    lockouts.set(directedWarKey(lock.declarerNationId, lock.targetNationId), lock.active);
    notePair(lock.declarerNationId, lock.targetNationId);
  }
  for (const fact of options.warFacts) {
    if (fact.source !== "assignment" && fact.source !== "manual") continue;
    const a = fact.declarerNationId;
    const b = fact.targetNationId;
    // A new war reserves the pair in both directions.
    plannedPairs.add(directedWarKey(a, b));
    plannedPairs.add(directedWarKey(b, a));
    notePair(a, b);
  }
  const rawLegal = (a: NationEligibility | undefined, b: NationEligibility | undefined) =>
    !!a && !!b && a.side !== b.side && !a.outgoingBlocks.length && !b.incomingBlocks.length
    && isInWarRange(a.score, b.score, rules);
  const blocked = (a: number, b: number) => {
    const key = directedWarKey(a, b);
    return lockouts.has(key) || plannedPairs.has(key);
  };
  const isLegal = (a: number, b: number) => rawLegal(nodes.get(a), nodes.get(b)) && !blocked(a, b);
  const reasons = (a: number, b: number): LegalEdgeBlockReason[] | undefined => {
    const declarer = nodes.get(a);
    const target = nodes.get(b);
    if (!declarer || !target || declarer.side === target.side) return undefined;
    const result = [...declarer.outgoingBlocks, ...target.incomingBlocks];
    if (!isInWarRange(declarer.score, target.score, rules)) result.push("outside-score-range");
    const key = directedWarKey(a, b);
    if (plannedPairs.has(key)) result.push("planned-war-pair");
    const active = lockouts.get(key);
    if (active === true) result.push("active-war-pair");
    else if (active === false) result.push("recent-war-pair");
    return result;
  };

  const countsByNationId = new Map<number, LegalOpponentCounts>();
  for (const node of nodes.values()) {
    const count = { outgoing: 0, incoming: 0, either: 0 };
    countsByNationId.set(node.id, count);
    if (!validScore(node.score)) continue;
    const other = pools[1 - node.side];
    const outgoing = !node.outgoingBlocks.length;
    const incoming = !node.incomingBlocks.length;
    const lowerForward = node.score * rules.warRangeMin;
    const upperForward = node.score * rules.warRangeMax;
    // Use the exact forward inequalities in reverse queries (rather than
    // division), including a score exactly on a floating-point boundary.
    if (outgoing) count.outgoing = Math.max(0,
      firstIndex(other.incoming, s => s > upperForward)
      - firstIndex(other.incoming, s => s >= lowerForward));
    if (incoming) count.incoming = Math.max(0,
      firstIndex(other.outgoing, s => s * rules.warRangeMin > node.score)
      - firstIndex(other.outgoing, s => s * rules.warRangeMax >= node.score));
    const overlap = outgoing && incoming ? Math.max(0,
      firstIndex(other.both, s => s > upperForward || s * rules.warRangeMin > node.score)
      - firstIndex(other.both, s => s >= lowerForward && s * rules.warRangeMax >= node.score)) : 0;
    count.either = count.outgoing + count.incoming - overlap;
    // A directed lock may still allow its inverse. Subtract the union only
    // when neither direction survives, not once for each blocked direction.
    for (const otherId of exceptionalNeighbors.get(node.id) ?? []) {
      const opponent = nodes.get(otherId);
      const rawOut = rawLegal(node, opponent);
      const rawIn = rawLegal(opponent, node);
      const legalOut = rawOut && !blocked(node.id, otherId);
      const legalIn = rawIn && !blocked(otherId, node.id);
      if (rawOut && !legalOut) count.outgoing--;
      if (rawIn && !legalIn) count.incoming--;
      if ((rawOut || rawIn) && !legalOut && !legalIn) count.either--;
    }
  }
  return { countsByNationId, isLegal, reasons };
}

const LOCAL_BLOCK_REASON_LABELS: Record<LegalEdgeBlockReason, string> = {
  "outside-score-range": "outside score range",
  "declarer-vm": "declarer in vacation mode",
  "target-vm": "target in vacation mode",
  "target-beige": "target on beige",
  "declarer-inactive": "declarer forced inactive",
  "active-war-pair": "active war on same opponent pair",
  "planned-war-pair": "same pair already assigned",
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
