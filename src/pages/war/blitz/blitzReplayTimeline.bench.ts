import { bench, describe } from "vitest";

import type { BlitzMilitaryRules } from "@/lib/apitypes";

import {
  ATTACK_TYPE_LABELS,
  SUCCESS_TYPE_LABELS,
  WAR_TYPE_LABELS,
  type BlitzNationRow,
  type BlitzPlanResponse,
} from "./blitzApi";
import { buildReplayTimeline } from "./blitzState";
import { createCompactResponse, packCombatState, packFlags } from "./blitzTestUtils";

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
const SUMMARY_UNIT_LOSS_STRIDE = 12;

function syntheticNation(nationId: number, allianceId: number, nationName: string, sideOrdinal: number): BlitzNationRow {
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
    sideOrdinal,
  };
}

function createSyntheticReplayResponse(populationPerSide: number, horizonTurns: number): BlitzPlanResponse {
  const attackerNationIds = Array.from({ length: populationPerSide }, (_, index) => 1_000 + index);
  const defenderNationIds = Array.from({ length: populationPerSide }, (_, index) => 200_000 + index);
  const nations = [
    ...attackerNationIds.map((nationId) => syntheticNation(nationId, 1, `Attacker ${nationId}`, 0)),
    ...defenderNationIds.map((nationId) => syntheticNation(nationId, 2, `Defender ${nationId}`, 1)),
  ];

  const existingWars = [];
  for (let index = 0; index < Math.min(6, populationPerSide); index += 1) {
    existingWars.push({
      attackerNationId: attackerNationIds[index]!,
      defenderNationId: defenderNationIds[index]!,
      warId: 9_000 + index,
      startTurn: TURN_START,
      turnsLeft: 60,
      warTypeOrdinal: 1,
      statusOrdinal: 0,
      attackerMaps: 12,
      defenderMaps: 12,
      attackerResistance: 100,
      defenderResistance: 100,
      groundControlOwnerOrdinal: 0,
      airSuperiorityOwnerOrdinal: 0,
      blockadeOwnerOrdinal: 0,
      attackerFortified: false,
      defenderFortified: false,
    });
  }

  let nextWarIndex = existingWars.length;
  const activeDeclaredWarIndexes: number[] = Array.from({ length: nextWarIndex }, (_, index) => index);
  const declaredWarPairs: number[] = [];
  const declaredWarLanes: number[] = [];
  const concludedWarLanes: number[] = [];
  const changedNationIndexes: number[] = [];
  const changedNationMasks: number[] = [];
  const changedNationLanes: number[] = [];
  const turnMetaLanes: number[] = [];
  const summaryScalarLanes: number[] = [];
  const summaryWarTypeCounts: number[] = [];
  const summaryAttackOutcomeCounts: number[] = [];
  const summaryUnitLossCounts: number[] = [];
  const summaryInfraLossCents: number[] = [];
  const summaryStrategicUnitLossCents: number[] = [];
  Array.from({ length: horizonTurns }, (_, turnIndex) => {
    const attackerIndex = turnIndex % populationPerSide;
    const defenderIndex = populationPerSide + ((turnIndex * 3) % populationPerSide);
    const attackerUnits = [...UNIT_TEMPLATE];
    attackerUnits[0] = Math.max(0, attackerUnits[0] - ((turnIndex % 5) * 120));
    attackerUnits[2] = Math.max(0, attackerUnits[2] - (turnIndex % 3));
    const turnChangedNationEntryStart = changedNationIndexes.length;
    const turnChangedNationLaneStart = changedNationLanes.length;
    changedNationIndexes.push(attackerIndex, defenderIndex);
    changedNationMasks.push(0x3, 0x1);
    changedNationLanes.push(
      280000 - (turnIndex * 25),
      ...attackerUnits,
      275000 - (turnIndex * 15),
    );

    const turnDeclaredWarPairStart = declaredWarPairs.length;
    const turnDeclaredWarLaneStart = declaredWarLanes.length;
    if (turnIndex % 8 === 0) {
      const declarerNationId = attackerNationIds[attackerIndex]!;
      const targetNationId = defenderNationIds[(turnIndex * 7) % populationPerSide]!;
      declaredWarPairs.push(declarerNationId, targetNationId);
      declaredWarLanes.push(
        TURN_START + turnIndex + 1,
        packCombatState(12, 12, 100, 100),
        packFlags((turnIndex % 3) + 1, 0, 0, 0, 0),
      );
      activeDeclaredWarIndexes.push(nextWarIndex);
      nextWarIndex += 1;
    }

    const turnConcludedWarLaneStart = concludedWarLanes.length;
    if (turnIndex % 12 === 6 && activeDeclaredWarIndexes.length > 0) {
      concludedWarLanes.push(activeDeclaredWarIndexes.shift()!, (turnIndex % 2 === 0) ? 2 : 3);
    }

    const turnSummaryScalarStart = summaryScalarLanes.length;
    summaryScalarLanes.push(turnDeclaredWarPairStart !== declaredWarPairs.length ? 1 : 0, turnConcludedWarLaneStart !== concludedWarLanes.length ? 1 : 0, 0, 0, 0, 0, turnConcludedWarLaneStart !== concludedWarLanes.length ? 1 : 0, 0);
    const turnSummaryWarTypeStart = summaryWarTypeCounts.length;
    summaryWarTypeCounts.push(...Array.from({ length: 2 * WAR_TYPE_LABELS.length }, (_, index) => index === 0 && turnDeclaredWarPairStart !== declaredWarPairs.length ? 1 : 0));
    const turnSummaryAttackOutcomeStart = summaryAttackOutcomeCounts.length;
    const attackOutcomeCounts = new Array(2 * ATTACK_TYPE_LABELS.length * SUCCESS_TYPE_LABELS.length).fill(0);
    attackOutcomeCounts[0] = 1;
    summaryAttackOutcomeCounts.push(...attackOutcomeCounts);
    const turnSummaryUnitLossStart = summaryUnitLossCounts.length;
    const unitLossCounts = new Array(SUMMARY_UNIT_LOSS_STRIDE).fill(0);
    unitLossCounts[6] = 75;
    summaryUnitLossCounts.push(...unitLossCounts);
    const turnSummaryInfraStart = summaryInfraLossCents.length;
    summaryInfraLossCents.push(0, 5000);
    const turnSummaryStrategicUnitLossStart = summaryStrategicUnitLossCents.length;
    summaryStrategicUnitLossCents.push(0, 7500);
    turnMetaLanes.push(
      turnChangedNationEntryStart,
      turnChangedNationLaneStart,
      0,
      0,
      turnDeclaredWarPairStart,
      turnDeclaredWarLaneStart,
      turnConcludedWarLaneStart,
      turnSummaryScalarStart,
      turnSummaryWarTypeStart,
      turnSummaryAttackOutcomeStart,
      turnSummaryUnitLossStart,
      turnSummaryInfraStart,
      turnSummaryStrategicUnitLossStart,
    );
  });

  return createCompactResponse({
    currentTurn: TURN_START,
    horizonTurns,
    rows: nations,
    existingWars,
    objective: null,
    trace: {
      startTurn: TURN_START,
      turnMetaLanes,
      changedNationIndexes,
      changedNationMasks,
      changedNationLanes,
      changedWarIndexes: [],
      changedWarMasks: [],
      changedWarLanes: [],
      declaredWarPairs,
      declaredWarLanes,
      concludedWarLanes,
      summaryScalarLanes,
      summaryWarTypeCounts,
      summaryAttackOutcomeCounts,
      summaryUnitLossCounts,
      summaryInfraLossCents,
      summaryStrategicUnitLossCents,
    },
  });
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
    const finalFrameIndex = response.trace ? response.horizonTurns : 0;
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

    bench(`selector render prep ${label}`, () => {
      const timeline = buildReplayTimeline(response);
      const frame = timeline.getFrame(midFrameIndex);
      JSON.stringify({
        responseBytes: responseJson.length,
        frames: timeline.frameCount,
        visibleWars: frame?.wars.length ?? 0,
        summaryScalars: response.trace?.summaryScalarLanes.length ?? 0,
      });
    });
  });
});
