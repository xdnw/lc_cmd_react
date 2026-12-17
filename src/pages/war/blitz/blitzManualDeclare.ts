import type { BlitzMilitaryRules } from "@/lib/apitypes";

import type { BlitzNationRow } from "./blitzApi";
import {
  indexDraftSlots,
  remainingDraftSlots,
  directedWarKey,
  formatLocalBlockReason,
  formatNationLabel,
  type BlitzNationLabel,
  type DirectedWarFact,
  type LocalLegality,
} from "./blitzLegality";
import type { BlitzEffectiveNationMathView } from "./blitzNationMath";
import type { BlitzManualWarDraft } from "./blitzState";

export type ManualDeclarationDraft = Partial<Omit<BlitzManualWarDraft, "id">>;

export type ManualDeclarationValidationResult = {
  drafts: ManualDeclarationDraft[];
  invalidMessages: string[];
};

function pairLabel(declarerNationId: number, targetNationId: number, lookupByNationId: Map<number, BlitzNationLabel>): string {
  return `${formatNationLabel(declarerNationId, lookupByNationId)} -> ${formatNationLabel(targetNationId, lookupByNationId)}`;
}

export type ManualDeclarationContext = {
  nationRows: readonly BlitzNationRow[];
  effectiveNationById: Map<number, BlitzEffectiveNationMathView>;
  warFacts: readonly DirectedWarFact[];
  legality: LocalLegality;
  rules: BlitzMilitaryRules;
  lookupByNationId: Map<number, BlitzNationLabel>;
};

/**
 * One prepared draft reservation view for a whole picker or checked-row batch.
 * A replacement skips exactly its old proposed war before evaluating any
 * pair. The eligibility index retains original slot/pair rejection reasons; those
 * three dynamic constraints are rechecked against this reservation view.
 */
export function prepareManualDeclarations(options: ManualDeclarationContext, replacingKey?: string) {
  const draftFacts = options.warFacts.filter(fact =>
    (fact.source === "assignment" || fact.source === "manual") && fact.key !== replacingKey);
  const rows = new Map(options.nationRows.map(nation => [nation.nationId, nation]));
  const occupiedPairs = new Set(draftFacts.flatMap(fact => [
    fact.key, directedWarKey(fact.targetNationId, fact.declarerNationId),
  ]));
  const slotUse = indexDraftSlots(draftFacts);
  const slots = (id: number) => remainingDraftSlots(rows.get(id), slotUse.get(id));
  const reserve = (declarerId: number, targetId: number) => {
    const add = (id: number, key: "offensive" | "defensive") => {
      const count = slotUse.get(id) ?? { offensive: 0, defensive: 0 };
      count[key] += 1;
      slotUse.set(id, count);
    };
    occupiedPairs.add(directedWarKey(declarerId, targetId));
    occupiedPairs.add(directedWarKey(targetId, declarerId));
    add(declarerId, "offensive");
    add(targetId, "defensive");
  };
  const reasons = (declarerId: number, targetId: number): string[] => {
    const key = directedWarKey(declarerId, targetId);
    const declarer = rows.get(declarerId);
    const target = rows.get(targetId);
    if (!declarer || !target || declarer.sideOrdinal === target.sideOrdinal) return ["Choose opposing nations"];
    const result: string[] = [];
    if (occupiedPairs.has(key)) result.push("Same pair already assigned");
    const graphReasons = options.legality.reasons(declarerId, targetId);
    if (!graphReasons) return ["Matchup is not available"];
    for (const reason of graphReasons) {
      if (reason === "declarer-no-offensive-slot" || reason === "target-no-defensive-slot" || reason === "planned-war-pair") continue;
      result.push(formatLocalBlockReason(reason, declarer, target,
        options.effectiveNationById.get(declarerId), options.effectiveNationById.get(targetId),
        options.rules, options.lookupByNationId));
    }
    if (slots(declarerId).offensive <= 0) result.push(`${formatNationLabel(declarerId, options.lookupByNationId)} has no free offensive slot`);
    if (slots(targetId).defensive <= 0) result.push(`${formatNationLabel(targetId, options.lookupByNationId)} has no free defensive slot`);
    return result;
  };
  return { reasons, slots, reserve };
}

export function manualDeclarationDraft(declarerId: number, targetId: number, warTypeOrdinal = 1): ManualDeclarationDraft {
  return { declarerNationId: String(declarerId), targetNationId: String(targetId), warTypeOrdinal, userPinned: true };
}

/** The checked-row action is atomic. Reject a capacity-impossible cross
 * product before evaluating or formatting thousands of pairs; its remaining
 * explicit candidate work is bounded by the physical slot caps. */
export function validateManualDeclarations(options: ManualDeclarationContext & {
  declarerIds: readonly number[];
  targetIds: readonly number[];
}): ManualDeclarationValidationResult {
  const prepared = prepareManualDeclarations(options);
  const declarerIds = [...new Set(options.declarerIds)];
  const targetIds = [...new Set(options.targetIds)];
  const rows = new Map(options.nationRows.map(row => [row.nationId,row]));
  if (!declarerIds.length || !targetIds.length) return { drafts:[], invalidMessages:["Choose at least one nation on each side."] };
  const side = rows.get(declarerIds[0])?.sideOrdinal;
  if ((side !== 0 && side !== 1)
    || declarerIds.some(id => rows.get(id)?.sideOrdinal !== side)
    || targetIds.some(id => rows.get(id)?.sideOrdinal !== 1 - side)) {
    return { drafts:[], invalidMessages:["Choose opposing nations."] };
  }
  const invalidMessages: string[] = [];
  for (const [ids, count, role] of [
    [declarerIds, targetIds.length, "offensive"],
    [targetIds, declarerIds.length, "defensive"],
  ] as const) {
    let first: { id: number; free: number } | undefined;
    let insufficient = 0;
    for (const id of ids) {
      const free = prepared.slots(id)[role];
      if (free < count) {
        insufficient++;
        first ??= { id, free };
      }
    }
    if (first) {
      const label = formatNationLabel(first.id, options.lookupByNationId);
      invalidMessages.push(`${label} has ${first.free} free ${role} ${first.free === 1 ? "slot" : "slots"} but needs ${count}${insufficient > 1 ? ` (${insufficient-1} other selected nations also lack room)` : ""}. Select a smaller opposing group.`);
    }
  }
  if (invalidMessages.length) return { drafts:[], invalidMessages };
  const drafts: ManualDeclarationDraft[] = [];
  for (const declarerId of declarerIds) {
    for (const targetId of targetIds) {
      const reasons = prepared.reasons(declarerId, targetId);
      if (reasons.length) {
        invalidMessages.push(`${pairLabel(declarerId, targetId, options.lookupByNationId)}: ${reasons.join("; ")}`);
      } else {
        drafts.push(manualDeclarationDraft(declarerId, targetId));
        prepared.reserve(declarerId, targetId);
      }
    }
  }
  return { drafts: invalidMessages.length ? [] : drafts, invalidMessages };
}
