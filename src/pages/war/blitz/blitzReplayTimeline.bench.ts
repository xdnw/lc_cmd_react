import { bench, describe } from "vitest";

import type { BlitzMilitaryRules } from "@/lib/apitypes";

import type { BlitzPlanResponse } from "./blitzApi";
import { buildReplayTimeline } from "./blitzState";

const SYNTHETIC_RULES: BlitzMilitaryRules = {
  warRangeMin: 0.75,
  warRangeMax: 2.5,
  defensiveSlotCap: 3,
  baseOffensiveSlotCap: 5,
  sameOpponentLockoutTurns: 12,
  researchMaxLevel: 20,
  bitsPerResearchSlot: 5,
  mmrUnitOrdinals: [0, 1, 2, 3],
  mmrMaxByUnitOrdinal: [5, 5, 5, 3, 0, 0, 0, 0, 0],
  capacityPerBuildingByUnitOrdinal: [3000, 250, 15, 5, 0, 0, 0, 0, 0],
  dailyBuyPerBuildingByUnitOrdinal: [1000, 50, 3, 1, 0, 0, 0, 0, 0],
  capacityResearchOrdinalByUnitOrdinal: [-1, -1, -1, -1, -1, -1, -1, -1, -1],
  capacityResearchBonusByUnitOrdinal: [0, 0, 0, 0, 0, 0, 0, 0, 0],
  dailyBuyResearchOrdinalByUnitOrdinal: [-1, -1, -1, -1, -1, -1, -1, -1, -1],
  dailyBuyResearchBonusByUnitOrdinal: [0, 0, 0, 0, 0, 0, 0, 0, 0],
  propagandaAffectsDailyBuyByUnitOrdinal: [true, true, true, true, false, false, false, false, false],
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
  unitScoreByOrdinal: [0.025, 0.5, 1.5, 4, 0, 0, 0, 0, 0],
  unitScoreCappedAt50ByOrdinal: [true, true, false, false, false, false, true, false, true],
};

const UNIT_TEMPLATE = [12000, 1100, 220, 22, 0, 2, 1, 10, 0];
const TURN_START = 120;

function packCombatState(attackerMaps: number, defenderMaps: number, attackerResistance: number, defenderResistance: number): number {
  return (attackerMaps & 0xF)
    | ((defenderMaps & 0xF) << 4)
    | ((attackerResistance & 0x7F) << 8)
    | ((defenderResistance & 0x7F) << 15);
}

function packFlags(
  warTypeOrdinal: number,
  statusOrdinal: number,
  groundControlOwnerOrdinal: number,
  airSuperiorityOwnerOrdinal: number,
  blockadeOwnerOrdinal: number,
): number {
  return (warTypeOrdinal & 0x3F)
    | ((statusOrdinal & 0x1F) << 6)
    | ((groundControlOwnerOrdinal & 0x3) << 11)
    | ((airSuperiorityOwnerOrdinal & 0x3) << 13)
    | ((blockadeOwnerOrdinal & 0x3) << 15);
}

function syntheticNation(nationId: number, allianceId: number, nationName: string): BlitzPlanResponse["nations"][number] {
  return {
    nationId,
    nationName,
    allianceId,
    allianceName: `Alliance ${allianceId}`,
    cities: 18,
    unitsByMilitaryUnitOrdinal: [...UNIT_TEMPLATE],
    unitCapsByMilitaryUnitOrdinal: [240000, 20000, 240, 24, 0, 5, 2, 60, 0],
    unitsBoughtTodayByMilitaryUnitOrdinal: [0, 0, 0, 0, 0, 0, 0, 0, 0],
    avgInfraCents: 280000,
    beigeTurns: 0,
    vmTurns: 0,
    inactiveMinutes: 0,
    activityBp: 6000,
    loginDayChangeBp: 6000,
    weeklyActivityBp: 7000,
    freeOffensiveSlots: 5,
    freeDefensiveSlots: 3,
    maxOffensiveSlots: 5,
    policyOrdinal: 0,
    projectBits: 0,
    researchBits: 0,
    activeOrdinal: 2,
    resetHourUtc: 0,
    resetHourUtcFallback: false,
    colorOrdinal: -1,
  };
}

function createSyntheticReplayResponse(populationPerSide: number, horizonTurns: number): BlitzPlanResponse {
  const attackerNationIds = Array.from({ length: populationPerSide }, (_, index) => 1_000 + index);
  const defenderNationIds = Array.from({ length: populationPerSide }, (_, index) => 200_000 + index);
  const nations = [
    ...attackerNationIds.map((nationId) => syntheticNation(nationId, 1, `Attacker ${nationId}`)),
    ...defenderNationIds.map((nationId) => syntheticNation(nationId, 2, `Defender ${nationId}`)),
  ];

  const initialWarPairs: number[] = [];
  const initialWarLanes: number[] = [];
  for (let index = 0; index < Math.min(6, populationPerSide); index += 1) {
    initialWarPairs.push(attackerNationIds[index]!, defenderNationIds[index]!);
    initialWarLanes.push(TURN_START, packCombatState(12, 12, 100, 100), packFlags(1, 0, 0, 0, 0));
  }

  let nextWarIndex = initialWarPairs.length / 2;
  const activeDeclaredWarIndexes: number[] = Array.from({ length: nextWarIndex }, (_, index) => index);
  const turns = Array.from({ length: horizonTurns }, (_, turnIndex) => {
    const attackerIndex = turnIndex % populationPerSide;
    const defenderIndex = populationPerSide + ((turnIndex * 3) % populationPerSide);
    const attackerUnits = [...UNIT_TEMPLATE];
    attackerUnits[0] = Math.max(0, attackerUnits[0] - ((turnIndex % 5) * 120));
    attackerUnits[2] = Math.max(0, attackerUnits[2] - (turnIndex % 3));
    const changedNationIndexes = [attackerIndex, defenderIndex];
    const changedNationMasks = [0x3, 0x1];
    const changedNationLanes = [
      280000 - (turnIndex * 25),
      ...attackerUnits,
      275000 - (turnIndex * 15),
    ];

    const declaredWarLanes: number[] = [];
    if (turnIndex % 8 === 0) {
      const declarerNationId = attackerNationIds[attackerIndex]!;
      const targetNationId = defenderNationIds[(turnIndex * 7) % populationPerSide]!;
      declaredWarLanes.push(
        declarerNationId,
        targetNationId,
        TURN_START + turnIndex + 1,
        packCombatState(12, 12, 100, 100),
        packFlags((turnIndex % 3) + 1, 0, 0, 0, 0),
      );
      activeDeclaredWarIndexes.push(nextWarIndex);
      nextWarIndex += 1;
    }

    const concludedWarLanes: number[] = [];
    if (turnIndex % 12 === 6 && activeDeclaredWarIndexes.length > 0) {
      concludedWarLanes.push(activeDeclaredWarIndexes.shift()!, (turnIndex % 2 === 0) ? 2 : 3);
    }

    const summaryAttackOutcomeCounts = new Array(2 * 11 * 7).fill(0);
    summaryAttackOutcomeCounts[0] = 1;
    const summaryUnitLossCounts = new Array(12).fill(0);
    summaryUnitLossCounts[6] = 75;

    return {
      turn: TURN_START + turnIndex + 1,
      changedNationIndexes,
      changedNationMasks,
      changedNationLanes,
      changedWarIndexes: [],
      changedWarMasks: [],
      changedWarLanes: [],
      declaredWarLanes,
      concludedWarLanes,
      summaryScalarLanes: [declaredWarLanes.length > 0 ? 1 : 0, concludedWarLanes.length > 0 ? 1 : 0, 0, 0, 0, 0, concludedWarLanes.length > 0 ? 1 : 0, 0],
      summaryWarTypeCounts: [declaredWarLanes.length > 0 ? 1 : 0, 0, 0, 0, 0, 0],
      summaryAttackOutcomeCounts,
      summaryUnitLossCounts,
      summaryInfraLossCents: [0, 5000],
    };
  });

  return {
    currentTurn: TURN_START,
    horizonTurns,
    attackerNationIds,
    defenderNationIds,
    nations,
    existingWars: [],
    pairLockouts: [],
    outsiderNations: [],
    legalEdges: [],
    assignments: [],
    warnings: [],
    diagnostics: [],
    objective: null,
    rules: SYNTHETIC_RULES,
    trace: {
      startTurn: TURN_START,
      initialWarPairs,
      initialWarLanes,
      turns,
    },
  };
}

const scenarios = [
  { populationPerSide: 50, horizonTurns: 72 },
  { populationPerSide: 100, horizonTurns: 144 },
  { populationPerSide: 200, horizonTurns: 360 },
  { populationPerSide: 200, horizonTurns: 720 },
] as const;

describe("blitz replay timeline", () => {
  scenarios.forEach(({ populationPerSide, horizonTurns }) => {
    const response = createSyntheticReplayResponse(populationPerSide, horizonTurns);
    const responseJson = JSON.stringify(response);
    const finalFrameIndex = response.trace ? response.trace.turns.length : 0;
    const midFrameIndex = Math.max(0, Math.floor(finalFrameIndex / 2));
    const quarterFrameIndex = Math.max(0, Math.floor(finalFrameIndex / 4));
    const label = `${populationPerSide}x${populationPerSide}-${horizonTurns}`;

    bench(`parse compact replay ${label}`, () => {
      JSON.parse(responseJson);
    });

    bench(`build replay timeline ${label}`, () => {
      buildReplayTimeline(response);
    });

    bench(`scrub replay timeline ${label}`, () => {
      const timeline = buildReplayTimeline(response);
      timeline.getFrame(quarterFrameIndex);
      timeline.getFrame(midFrameIndex);
      timeline.getFrame(finalFrameIndex);
    });
  });
});