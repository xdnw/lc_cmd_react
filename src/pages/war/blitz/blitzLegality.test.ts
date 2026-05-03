import { describe, expect, it } from "vitest";

import type { BlitzMilitaryRules } from "@/lib/apitypes";

import type { BlitzNationRow } from "./blitzApi";
import {
  computeLocalLegalEdges,
  formatLocalBlockReason,
} from "./blitzLegality";
import type { BlitzEffectiveNationMathView } from "./blitzNationMath";

const RULES: BlitzMilitaryRules = {
  warRangeMin: 0.75,
  warRangeMax: 2.5,
  defensiveSlotCap: 3,
  baseOffensiveSlotCap: 5,
  sameOpponentLockoutTurns: 12,
  researchMaxLevel: 20,
  bitsPerResearchSlot: 5,
  mmrUnitOrdinals: [0, 1, 2, 3],
  mmrMaxByUnitOrdinal: [],
  capacityPerBuildingByUnitOrdinal: [],
  dailyBuyPerBuildingByUnitOrdinal: [],
  capacityResearchOrdinalByUnitOrdinal: [],
  capacityResearchBonusByUnitOrdinal: [],
  dailyBuyResearchOrdinalByUnitOrdinal: [],
  dailyBuyResearchBonusByUnitOrdinal: [],
  propagandaAffectsDailyBuyByUnitOrdinal: [],
  militaryProjectOrdinals: [],
  propagandaProjectOrdinal: -1,
  missileLaunchPadProjectOrdinal: -1,
  spaceProgramProjectOrdinal: -1,
  nuclearResearchProjectOrdinal: -1,
  nuclearLaunchProjectOrdinal: -1,
  intelligenceAgencyProjectOrdinal: -1,
  spySatelliteProjectOrdinal: -1,
  propagandaDailyBuyMultiplier: 1.1,
  missileLaunchPadDailyBuy: 2,
  spaceProgramDailyBuy: 3,
  nuclearResearchDailyBuy: 1,
  nuclearLaunchDailyBuy: 1,
  spyBaseDailyBuy: 2,
  spyIntelligenceAgencyDailyBuyBonus: 1,
  spySatelliteDailyBuyBonus: 1,
  spyBaseUnitCap: 50,
  spyIntelligenceAgencyUnitCap: 60,
  researchScoreByOrdinal: [],
  projectScore: 20,
  unitScoreByOrdinal: [],
  unitScoreCappedAt50ByOrdinal: [],
  unitBaseCostByOrdinal: [],
};

function row(nationId: number, nationName: string): BlitzNationRow {
  return {
    nationId,
    nationName,
    allianceId: nationId,
    allianceName: `Alliance ${nationId}`,
    cities: 10,
    unitsByMilitaryUnitOrdinal: [],
    unitCapsByMilitaryUnitOrdinal: [],
    unitsBoughtTodayByMilitaryUnitOrdinal: [],
    avgInfraCents: 250000,
    beigeTurns: 0,
    vmTurns: 0,
    inactiveMinutes: 0,
    activityBp: 10000,
    loginDayChangeBp: 10000,
    weeklyActivityBp: 10000,
    freeOffensiveSlots: 1,
    freeDefensiveSlots: 1,
    maxOffensiveSlots: 5,
    policyOrdinal: 0,
    projectBits: 0,
    researchBits: 0,
    activeOrdinal: 2,
    resetHourUtc: 0,
    resetHourUtcFallback: false,
    colorOrdinal: -1,
    sideOrdinal: nationId < 200 ? 0 : 1,
  };
}

function effective(score: number): BlitzEffectiveNationMathView {
  return {
    unitsByMilitaryUnitOrdinal: [],
    unitCapsByMilitaryUnitOrdinal: [],
    unitsBoughtTodayByMilitaryUnitOrdinal: [],
    avgInfraCents: 250000,
    beigeTurns: 0,
    vmTurns: 0,
    policyOrdinal: 0,
    projectBits: 0,
    researchBits: 0,
    activeOrdinal: 2,
    effectiveScore: score,
  };
}

describe("computeLocalLegalEdges", () => {
  it("blocks directed active and recent same-opponent lockouts from the backend response", () => {
    const attacker = row(101, "Attacker");
    const activeTarget = row(201, "Active Target");
    const recentTarget = row(202, "Recent Target");
    const effectiveNationById = new Map([
      [101, effective(1000)],
      [201, effective(1000)],
      [202, effective(1000)],
    ]);

    const result = computeLocalLegalEdges({
      attackerRows: [attacker],
      defenderRows: [activeTarget, recentTarget],
      effectiveNationById,
      warFacts: [],
      pairLockouts: [
        { declarerNationId: 101, targetNationId: 201, turnsRemaining: 0, active: true },
        { declarerNationId: 101, targetNationId: 202, turnsRemaining: 12, active: false },
      ],
      rules: RULES,
      sideModeOrdinal: 0,
      passthroughEffective: () => effective(1000),
    });

    expect(result.legalOffensiveByDeclarer.get(101)).toBeUndefined();
    expect(result.blockReasonsByKey.get("101:201")).toEqual(["active-war-pair"]);
    expect(result.blockReasonsByKey.get("101:202")).toEqual(["recent-war-pair"]);
  });

  it("formats recent lockouts with the backend supplied lockout window", () => {
    const attacker = row(101, "Attacker");
    const target = row(202, "Recent Target");
    const labels = new Map([
      [101, attacker],
      [202, target],
    ]);

    expect(formatLocalBlockReason(
      "recent-war-pair",
      attacker,
      target,
      effective(1000),
      effective(1000),
      RULES,
      labels,
    )).toBe("Attacker and Recent Target fought within the last 12 turns");
  });
});