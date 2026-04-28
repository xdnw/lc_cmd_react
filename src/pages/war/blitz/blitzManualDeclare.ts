import type { BlitzMilitaryRules } from "@/lib/apitypes";

import type { BlitzNationRow } from "./blitzApi";
import {
  countDraftSlotUse,
  directedWarKey,
  formatLocalBlockReason,
  formatNationLabel,
  type BlitzNationLabel,
  type DirectedWarFact,
  type LocalLegalEdges,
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

function availableSlotsAfterDrafts(
  nation: BlitzNationRow | undefined,
  warFacts: readonly DirectedWarFact[],
): { offensive: number; defensive: number } {
  if (!nation) return { offensive: 0, defensive: 0 };
  const used = countDraftSlotUse(warFacts, nation.nationId);
  return {
    offensive: Math.max(0, nation.freeOffensiveSlots - used.offensive),
    defensive: Math.max(0, nation.freeDefensiveSlots - used.defensive),
  };
}

/**
 * Pure validation of a batched manual-declare action. Splits the requested
 * (declarer × target) cross-product into accepted drafts and per-pair
 * rejection messages. Tracks slot accumulation across pairs in this batch
 * so the second pair for a declarer that just consumed its only off-slot
 * gets a precise message rather than depending on stale legality state.
 *
 * Reasons come from the shared `LocalLegalEdges` graph — the same one the
 * hover overlay reads — except for slot reasons which are recomputed
 * against in-batch usage, and "duplicate / reciprocal draft pair" which
 * are batch-local checks.
 */
export function validateManualDeclarations(options: {
  declarerIds: readonly number[];
  targetIds: readonly number[];
  nationRows: readonly BlitzNationRow[];
  effectiveNationById: Map<number, BlitzEffectiveNationMathView>;
  warFacts: readonly DirectedWarFact[];
  localLegalEdges: LocalLegalEdges;
  rules: BlitzMilitaryRules;
  lookupByNationId: Map<number, BlitzNationLabel>;
}): ManualDeclarationValidationResult {
  const drafts: ManualDeclarationDraft[] = [];
  const invalidMessages: string[] = [];
  const rawNationById = new Map(options.nationRows.map((nation) => [nation.nationId, nation]));
  const existingDraftKeys = new Set(options.warFacts
    .filter((fact) => fact.source !== "existing")
    .map((fact) => fact.key));
  const existingDraftPairKeys = new Set(options.warFacts
    .filter((fact) => fact.source !== "existing")
    .map((fact) => [fact.declarerNationId, fact.targetNationId].sort((left, right) => left - right).join(":")));
  const inBatchSlotUseByNationId = new Map<number, { offensive: number; defensive: number }>();
  const bumpSlot = (nationId: number, key: "offensive" | "defensive") => {
    const bucket = inBatchSlotUseByNationId.get(nationId) ?? { offensive: 0, defensive: 0 };
    bucket[key] += 1;
    inBatchSlotUseByNationId.set(nationId, bucket);
  };

  options.declarerIds.forEach((declarerNationId) => {
    options.targetIds.forEach((targetNationId) => {
      const key = directedWarKey(declarerNationId, targetNationId);
      const declarer = rawNationById.get(declarerNationId);
      const target = rawNationById.get(targetNationId);
      const effectiveDeclarer = declarer ? options.effectiveNationById.get(declarerNationId) : undefined;
      const effectiveTarget = target ? options.effectiveNationById.get(targetNationId) : undefined;
      const reasons: string[] = [];

      if (declarerNationId === targetNationId) {
        reasons.push("same nation selected on both sides");
      }
      if (existingDraftKeys.has(key)) {
        reasons.push("same declaration already assigned");
      }
      if (existingDraftPairKeys.has([declarerNationId, targetNationId].sort((left, right) => left - right).join(":"))) {
        reasons.push("same pair already assigned");
      }

      const localBlockReasons = options.localLegalEdges.blockReasonsByKey.get(key) ?? [];
      localBlockReasons
        .filter((reason) => reason !== "declarer-no-offensive-slot" && reason !== "target-no-defensive-slot")
        .forEach((reason) => {
          reasons.push(formatLocalBlockReason(reason, declarer, target, effectiveDeclarer, effectiveTarget, options.rules, options.lookupByNationId));
        });

      const declarerExtraOffensive = inBatchSlotUseByNationId.get(declarerNationId)?.offensive ?? 0;
      const targetExtraDefensive = inBatchSlotUseByNationId.get(targetNationId)?.defensive ?? 0;
      const declarerSlots = availableSlotsAfterDrafts(declarer, options.warFacts);
      const targetSlots = availableSlotsAfterDrafts(target, options.warFacts);
      if (declarerSlots.offensive - declarerExtraOffensive <= 0) {
        reasons.push(`${formatNationLabel(declarerNationId, options.lookupByNationId)} has no free offensive slot`);
      }
      if (targetSlots.defensive - targetExtraDefensive <= 0) {
        reasons.push(`${formatNationLabel(targetNationId, options.lookupByNationId)} has no free defensive slot`);
      }

      if (reasons.length > 0) {
        invalidMessages.push(`${pairLabel(declarerNationId, targetNationId, options.lookupByNationId)}: ${Array.from(new Set(reasons)).join("; ")}`);
        return;
      }

      drafts.push({
        declarerNationId: String(declarerNationId),
        targetNationId: String(targetNationId),
        warTypeOrdinal: 1,
        userPinned: true,
      });
      bumpSlot(declarerNationId, "offensive");
      bumpSlot(targetNationId, "defensive");
    });
  });

  return { drafts, invalidMessages };
}
