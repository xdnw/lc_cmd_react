import { describe, expect, it } from "vitest";

import type { BlitzMilitaryRules } from "@/lib/apitypes";
import {
  ATTACK_TYPE_LABELS,
  assignments as decodeAssignments,
  existingWars as decodeExistingWars,
  MILITARY_UNIT_LABELS,
  NATION_COLOR_LABELS,
  plannerNationRows,
  SUCCESS_TYPE_LABELS,
  type BlitzPlanResponse,
  WAR_TYPE_LABELS,
} from "./blitzApi";
import {
  buildNationTableData,
  buildTraceDirectedWarFacts,
  createNationRowCache,
  effectiveColorOrdinal,
  passthroughEffectiveNation,
} from "./BlitzNationTable";
import {
  assertExactPlanResponse,
  assertOpeningExclusions,
  assertPinnedOpenings,
  openingMatchesResponse,
  blitzPlannerReducer,
  buildBlitzPlanRequest,
  buildBlitzSheetTsv,
  buildReplayTimeline,
  buildReplayCampaignSeries,
  buildReplayActivityIndex,
  summarizeBlitzReplay,
  createInitialBlitzPlannerState,
  getMatchingBlitzNationIds,
  hasBlitzRouteOverrideValues,
  parseBlitzPlannerSearchParamState,
  pickBlitzRouteOverrideValues,
  writeBlitzPlannerSearchParamState,
} from "./blitzState";
import { applyLocalWarExclusions, applyLocalPairExclusions, indexLocalLegality, remainingDraftSlots, indexDraftSlots, type DirectedWarFact } from "./blitzLegality";
import { buildRosterCoverage, filterRoster, relatedRoster } from "./blitzRosterCoverage";
import { parseResearchBitsInput } from "./blitzNationMath";
import {
  appendPlannerNations,
  createCompactResponse,
  packCombatState,
  packFlags,
  plannerNation,
  replacePlannerNation,
  setAssignments,
  setExistingWars,
  setTrace,
} from "./blitzTestUtils";

const MOCK_BLITZ_MILITARY_RULES: BlitzMilitaryRules = {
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
  unitScoreByOrdinal: [
    // soldier, tank, aircraft, ship match the PnW score table; other slots
    // are 0 because tests only exercise these four units.
    0.025,
    0.5,
    1.5,
    4,
    0,
    0,
    0,
    0,
    0,
  ],
  unitScoreCappedAt50ByOrdinal: [true, true, false, false, false, false, true, false, true],
  unitBaseCostByOrdinal: [5, 60, 4000, 50000, 0, 150000, 1750000, 50000, 0],
};

function createResponse(): BlitzPlanResponse {
  return createCompactResponse({
    currentTurn: 120,
    horizonTurns: 6,
    rows: [
      {
        nationId: 101,
        nationName: "Alpha",
        allianceId: 1,
        allianceName: "A1",
        cities: 16,
        unitsByMilitaryUnitOrdinal: [10000, 1000, 200, 20, 0, 3, 1, 10, 0],
        unitCapsByMilitaryUnitOrdinal: [12000, 1200, 250, 25, 0, 5, 2, 60, 0],
        unitsBoughtTodayByMilitaryUnitOrdinal: [100, 10, 5, 1, 0, 0, 0, 0, 0],
        avgInfraCents: 285000,
        beigeTurns: 0,
        vmTurns: 0,
        inactiveMinutes: 90,
        activityBp: 6100,
        loginDayChangeBp: 6100,
        weeklyActivityBp: 7200,
        freeOffensiveSlots: 2,
        freeDefensiveSlots: 3,
        maxOffensiveSlots: 5,
        policyOrdinal: 2,
        projectBits: 0,
        researchBits: 0,
        activeOrdinal: 2,
        resetHourUtc: 10,
        resetHourUtcFallback: false,
        colorOrdinal: -1,
        sideOrdinal: 0,
      },
      {
        nationId: 102,
        nationName: "Bravo",
        allianceId: 1,
        allianceName: "A1",
        cities: 14,
        unitsByMilitaryUnitOrdinal: [9500, 900, 190, 18, 0, 2, 1, 8, 0],
        unitCapsByMilitaryUnitOrdinal: [11000, 1100, 220, 22, 0, 5, 2, 60, 0],
        unitsBoughtTodayByMilitaryUnitOrdinal: [90, 9, 4, 1, 0, 0, 0, 0, 0],
        avgInfraCents: 272500,
        beigeTurns: 0,
        vmTurns: 0,
        inactiveMinutes: 120,
        activityBp: 5800,
        loginDayChangeBp: 5800,
        weeklyActivityBp: 6900,
        freeOffensiveSlots: 2,
        freeDefensiveSlots: 3,
        maxOffensiveSlots: 5,
        policyOrdinal: 1,
        projectBits: 0,
        researchBits: 0,
        activeOrdinal: 2,
        resetHourUtc: 12,
        resetHourUtcFallback: false,
        colorOrdinal: -1,
        sideOrdinal: 0,
      },
      {
        nationId: 201,
        nationName: "Target One",
        allianceId: 2,
        allianceName: "Enemy A",
        cities: 18,
        unitsByMilitaryUnitOrdinal: [11000, 1200, 220, 22, 0, 2, 1, 12, 0],
        unitCapsByMilitaryUnitOrdinal: [12500, 1300, 240, 24, 0, 5, 2, 60, 0],
        unitsBoughtTodayByMilitaryUnitOrdinal: [50, 5, 2, 1, 0, 0, 0, 0, 0],
        avgInfraCents: 301250,
        beigeTurns: 1,
        vmTurns: 0,
        inactiveMinutes: 45,
        activityBp: 6500,
        loginDayChangeBp: 6500,
        weeklyActivityBp: 7400,
        freeOffensiveSlots: 1,
        freeDefensiveSlots: 2,
        maxOffensiveSlots: 5,
        policyOrdinal: 0,
        projectBits: 0,
        researchBits: 0,
        activeOrdinal: 2,
        resetHourUtc: 14,
        resetHourUtcFallback: false,
        colorOrdinal: -1,
        sideOrdinal: 1,
      },
      {
        nationId: 202,
        nationName: "Target Two",
        allianceId: 3,
        allianceName: "Enemy B",
        cities: 12,
        unitsByMilitaryUnitOrdinal: [9000, 850, 180, 17, 0, 1, 0, 7, 0],
        unitCapsByMilitaryUnitOrdinal: [10000, 1000, 200, 20, 0, 5, 2, 60, 0],
        unitsBoughtTodayByMilitaryUnitOrdinal: [40, 4, 2, 1, 0, 0, 0, 0, 0],
        avgInfraCents: 244000,
        beigeTurns: 0,
        vmTurns: 0,
        inactiveMinutes: 240,
        activityBp: 4700,
        loginDayChangeBp: 4700,
        weeklyActivityBp: 5100,
        freeOffensiveSlots: 1,
        freeDefensiveSlots: 1,
        maxOffensiveSlots: 5,
        policyOrdinal: 4,
        projectBits: 0,
        researchBits: 0,
        activeOrdinal: 2,
        resetHourUtc: 0,
        resetHourUtcFallback: true,
        colorOrdinal: -1,
        sideOrdinal: 1,
      },
    ],
    assignments: [
      { declarerNationId: 102, targetNationId: 201, warTypeOrdinal: 1, sourceOrdinal: 1, initialAttackTypeOrdinal: 0 },
      { declarerNationId: 101, targetNationId: 201, warTypeOrdinal: 2, sourceOrdinal: 0, initialAttackTypeOrdinal: 9 },
      { declarerNationId: 101, targetNationId: 202, warTypeOrdinal: 1, sourceOrdinal: 1, initialAttackTypeOrdinal: 10 },
    ],
    objective: {
      scoreMean: 12.5,
      scoreP10: 8.1,
      scoreP50: 12.0,
      scoreP90: 16.0,
      sampleCount: 1,
    },
    trace: null,
  });
}

function createStateWithRules() {
  return {
    ...createInitialBlitzPlannerState(),
    rules: MOCK_BLITZ_MILITARY_RULES,
  };
}

describe("reviewed roster coverage and local exclusions", () => {
  it("releases only returned excluded existing wars, preserving unrelated/history locks", () => {
    const response = createResponse();
    response.existingWarPairs = [0, 2];
    response.existingWarLanes = [700, 118, 58, packCombatState(6, 6, 100, 100), packFlags(1, 0, 0, 0, 0)];
    response.plannerScalarLanes[2 * 17 + 10] = 2;
    const rows = plannerNationRows(response);
    const war = decodeExistingWars(response)[0]!;
    const removed = new Set([war.warId]);
    const updated = applyLocalWarExclusions(rows, [war], removed, 3);
    expect(updated.find(n => n.nationId === war.attackerNationId)?.freeOffensiveSlots)
      .toBe(Math.min(rows.find(n => n.nationId === war.attackerNationId)!.maxOffensiveSlots, rows.find(n => n.nationId === war.attackerNationId)!.freeOffensiveSlots + 1));
    expect(updated.find(n => n.nationId === war.defenderNationId)?.freeDefensiveSlots).toBe(3);
    expect(applyLocalWarExclusions(rows, [], removed, 3)).toEqual(rows);
    const overCapRows = rows.map(row => row.nationId === war.attackerNationId ? {...row, freeOffensiveSlots: 0} : row);
    const occupied = Array.from({length: 5}, (_, i) => ({...war, warId: 800 + i, defenderNationId: 900 + i}));
    expect(applyLocalWarExclusions(overCapRows, [war, ...occupied], removed, 3).find(row => row.nationId === war.attackerNationId)?.freeOffensiveSlots).toBe(0);
    const a = war.attackerNationId, d = war.defenderNationId;
    const lockouts = [
      {declarerNationId:a,targetNationId:d,active:true,turnsRemaining:0},
      {declarerNationId:d,targetNationId:a,active:true,turnsRemaining:0},
      {declarerNationId:a,targetNationId:202,active:true,turnsRemaining:0},
      {declarerNationId:d,targetNationId:102,active:false,turnsRemaining:4},
    ];
    expect(applyLocalPairExclusions(lockouts, [war], removed)).toEqual(lockouts.slice(2));
  });
  it("counts opening slots and cross-side coverage independently of outside wars", () => {
    const rows = plannerNationRows(createResponse());
    const facts: DirectedWarFact[] = [
      {key:"101:201",source:"assignment",declarerNationId:101,targetNationId:201,warTypeOrdinal:1},
      {key:"999:202",source:"existing",declarerNationId:999,targetNationId:202,warTypeOrdinal:1},
      {key:"102:101",source:"existing",declarerNationId:102,targetNationId:101,warTypeOrdinal:1},
    ];
    const draftSlots = indexDraftSlots(facts);
    expect(remainingDraftSlots(rows[0], draftSlots.get(101))).toEqual({offensive:1,defensive:3});
    const coverage = buildRosterCoverage(rows, facts);
    expect([...coverage.covered]).toEqual([201]);
    expect([...coverage.outgoingOpening]).toEqual([101]);
    expect(filterRoster(rows.filter(n => n.sideOrdinal === 1), "uncovered", coverage, new Map()).map(n=>n.nationId)).toEqual([202]);
    expect(relatedRoster(rows.filter(n => n.sideOrdinal === 1), 101, "wars", new Map([[101,[201,999]]]), {isLegal: (declarer,target) => declarer===101 && target===202}).map(n=>n.nationId)).toEqual([201]);
    const directional = {isLegal: (declarer:number,target:number) => declarer===101 && target===202 || declarer===201 && target===101};
    const opposite = rows.filter(n=>n.sideOrdinal===1);
    expect(relatedRoster(opposite,101,"outgoing",new Map(),directional).map(n=>n.nationId)).toEqual([202]);
    expect(relatedRoster(opposite,101,"incoming",new Map(),directional).map(n=>n.nationId)).toEqual([201]);
    expect(relatedRoster(opposite,101,"eligible",new Map(),directional).map(n=>n.nationId)).toEqual([201,202]);
    const effectiveNationById = new Map(rows.map(row => [row.nationId, passthroughEffectiveNation(row)]));
    const result = buildNationTableData({rows, nationEditsById:{}, effectiveNationById, lookupByNationId:new Map(), fightingOpponentIdsByNationId:new Map(), warFacts:facts, legalOpponentCounts:new Map(), traceByNationId:new Map(), rules:MOCK_BLITZ_MILITARY_RULES, cache:createNationRowCache()});
    const legal = indexLocalLegality({
      attackerRows: rows.filter(n=>n.sideOrdinal===0), defenderRows: rows.filter(n=>n.sideOrdinal===1),
      effectiveNationById: new Map(rows.map(n=>[n.nationId,{...passthroughEffectiveNation(n),effectiveScore:100}])),
      warFacts:facts, pairLockouts:[], rules:MOCK_BLITZ_MILITARY_RULES, sideModeOrdinal:2, passthroughEffective:passthroughEffectiveNation,
    });
    expect(legal.reasons(101,201)).toContain("planned-war-pair");
    expect(legal.reasons(201,101)).toContain("planned-war-pair");
    expect(result[0]?.[8]).toBe(4); // Three current (opening lane) + one planned.
    expect([result[0]?.[19], result[0]?.[20]]).toEqual([3,1]);
  });
});

describe("buildBlitzPlanRequest", () => {
  it("merges edits into full ordinal arrays and filters incomplete manual wars", () => {
    const state = createInitialBlitzPlannerState();
    state.objectiveOrdinal = 3;
    state.turn1DeclarePolicyOrdinal = 1;
    state.previewResponse = createResponse();
    state.nationEditsById[101] = {
      nationId: 101,
      forceActive: "TRUE",
      policyOrdinal: "4",
      avgInfraCents: "290000",
      resetHour: "11",
      clearBeige: true,
      clearVacationMode: true,
      projectBitsSet: 0,
      projectBitsClear: 0,
      researchBitsSet: 0,
      researchBitsClear: 0,
      unitCounts: { 0: "12345", 5: "4", 6: "2" },
      unitsBoughtToday: { 2: "9" },
    };
    state.manualWars = [
      { id: "1", declarerNationId: "101", targetNationId: "201", warTypeOrdinal: 2, userPinned: true },
      { id: "2", declarerNationId: "", targetNationId: "202", warTypeOrdinal: 1, userPinned: true },
    ];

    const request = buildBlitzPlanRequest(state, "run");

    expect(request.runAssignment).toBe(true);
    expect(request.captureTrace).toBe(false);
    expect(request.objectiveOrdinal).toBe(3);
    expect(request.turn1DeclarePolicyOrdinal).toBe(1);
    expect(request.plannedWars).toEqual([
      { declarerNationId: 101, targetNationId: 201, warTypeOrdinal: 2, userPinned: true },
    ]);
    expect(request.edits).toEqual([
      expect.objectContaining({
        nationId: 101,
        forceActive: true,
        policyOrdinal: 4,
        avgInfraCents: 290000,
        resetHour: 11,
        clearBeige: true,
        clearVacationMode: true,
      }),
    ]);
    expect(request.edits[0]?.unitCountsByMilitaryUnitOrdinal?.[0]).toBe(12345);
    expect(request.edits[0]?.unitCountsByMilitaryUnitOrdinal?.[5]).toBe(4);
    expect(request.edits[0]?.unitCountsByMilitaryUnitOrdinal?.[6]).toBe(2);
    expect(request.edits[0]?.unitsBoughtTodayByMilitaryUnitOrdinal?.[2]).toBe(9);
  });

  it("clamps horizon turns to the backend-supported range", () => {
    const state = createInitialBlitzPlannerState();

    state.horizonTurns = "20";
    expect(buildBlitzPlanRequest(state, "preview").horizonTurns).toBe(20);

    state.horizonTurns = "999";
    expect(buildBlitzPlanRequest(state, "preview").horizonTurns).toBe(720);

    state.horizonTurns = "-1";
    expect(buildBlitzPlanRequest(state, "preview").horizonTurns).toBe(72);

    state.horizonTurns = "1";
    expect(buildBlitzPlanRequest(state, "preview").horizonTurns).toBe(1);
  });

  it("requests replay optionally for optimize and always for exact simulation", () => {
    const state = createInitialBlitzPlannerState();

    state.captureTrace = true;

    expect(buildBlitzPlanRequest(state, "preview").captureTrace).toBe(false);
    expect(buildBlitzPlanRequest(state, "run").captureTrace).toBe(true);
    state.captureTrace = false;
    expect(buildBlitzPlanRequest(state, "simulate")).toMatchObject({
      runAssignment: false, captureTrace: true, plannedWars: [],
    });
  });

  it("simulates the reviewed opening including retained generated assignments, without re-pinning them", () => {
    const state = blitzPlannerReducer({
      ...createInitialBlitzPlannerState(),
      manualWars: [
        { id: "pin", declarerNationId: "101", targetNationId: "201", warTypeOrdinal: 2, userPinned: true },
      ],
    }, { type: "apply-response", mode: "run", response: createResponse() });
    const request = buildBlitzPlanRequest(state, "simulate", new Set(["102:201"]));
    expect(request.plannedWars).toEqual([
      { declarerNationId: 101, targetNationId: 201, warTypeOrdinal: 2, userPinned: true },
      { declarerNationId: 101, targetNationId: 202, warTypeOrdinal: 1, userPinned: false },
    ]);
    expect(buildBlitzPlanRequest(state, "run").plannedWars).toEqual([request.plannedWars[0]]);
    const removed = blitzPlannerReducer(state, { type: "remove-manual-war-by-pair", declarerNationId: 101, targetNationId: 201 });
    expect(buildBlitzPlanRequest(removed, "simulate", new Set(["101:201", "102:201", "101:202"])).plannedWars).toEqual([]);
  });

  it("pins generated declarations without editing the reviewed opening, and releases accepted pins", () => {
    const response = createResponse();
    const state = blitzPlannerReducer(createInitialBlitzPlannerState(), { type: "apply-response", mode: "run", response });
    const pin = (declarerNationId: number, targetNationId: number, warTypeOrdinal: number, pinned: boolean) =>
      ({ type: "set-assignment-pin" as const, declarerNationId, targetNationId, warTypeOrdinal, pinned });
    const fixed = blitzPlannerReducer(state, pin(101, 202, 1, true));
    const request = buildBlitzPlanRequest(fixed, "run");
    expect(request.plannedWars).toEqual([{ declarerNationId: 101, targetNationId: 202, warTypeOrdinal: 1, userPinned: true }]);
    expect(openingMatchesResponse(response, fixed.manualWars, new Set(), new Set())).toBe(true);
    expect(buildBlitzPlanRequest(fixed, "simulate").plannedWars).toHaveLength(3);
    expect(() => assertPinnedOpenings(request, response)).not.toThrow();
    expect(() => assertPinnedOpenings(request, { ...response, assignmentPairs: [], assignmentLanes: [] })).toThrow(/pinned opening/i);
    const released = blitzPlannerReducer(fixed, pin(101, 202, 1, false));
    expect(buildBlitzPlanRequest(released, "run").plannedWars).toEqual([]);
    expect(buildBlitzPlanRequest(released, "simulate").plannedWars.every(war => !war.userPinned)).toBe(true);
    expect(openingMatchesResponse(response, released.manualWars, new Set(), new Set())).toBe(true);
    expect(openingMatchesResponse(response, released.manualWars, new Set(["101:202"]), new Set())).toBe(false);
  });

  it("sends opening exclusions only on optimization and refuses incompatible results", () => {
    const response = createResponse();
    const state = blitzPlannerReducer(createInitialBlitzPlannerState(), {
      type: "apply-response", mode: "run", response,
    });
    const excluded = new Set(["102:201", "201:101"]);
    const request = buildBlitzPlanRequest(state, "run", new Set(["102:201"]), new Set(), excluded);
    expect(request.excludedOpeningPairs).toEqual([102, 201, 201, 101]);
    expect(buildBlitzPlanRequest(state, "simulate", new Set(["102:201"]), new Set(), excluded).excludedOpeningPairs).toEqual([]);
    expect(() => assertOpeningExclusions(request, response)).toThrow(/excluded opening pair/i);
    expect(() => assertOpeningExclusions({...request, excludedOpeningPairs: [201, 101]}, response)).not.toThrow();
    expect(buildBlitzPlanRequest(state, "run", new Set(), new Set(), excluded).excludedOpeningPairs).toEqual([102, 201, 201, 101]);
  });

  it("does not omit invalid manual drafts in exact mode", () => {
    const state = blitzPlannerReducer(createInitialBlitzPlannerState(), {
      type: "add-manual-war",
      draft: { declarerNationId: "101", targetNationId: "" },
    });
    expect(() => buildBlitzPlanRequest(state, "simulate")).toThrow(/complete or remove/i);
  });

  it("rejects unexpected exact results rather than replacing the reviewed plan", () => {
    const response = createResponse();
    setTrace(response, {
      startTurn: 120,
      turnMetaLanes: new Array(12).fill(0),
      changedNationIndexes: [], changedNationMasks: [], changedNationLanes: [],
      changedWarIndexes: [], changedWarMasks: [], changedWarLanes: [],
      declaredWarPairs: [], declaredWarLanes: [], concludedWarLanes: [],
      summaryScalarLanes: [], summaryWarTypeCounts: [], summaryAttackOutcomeCounts: [],
      summaryUnitLossCounts: [], summaryInfraLossCents: [],
    });
    const state = blitzPlannerReducer(createInitialBlitzPlannerState(), {
      type: "apply-response", mode: "run", response,
    });
    const request = buildBlitzPlanRequest(state, "simulate");
    expect(() => assertExactPlanResponse(request, response)).not.toThrow();
    expect(() => assertExactPlanResponse({ ...request, plannedWars: [] }, response)).toThrow(/reviewed opening plan/i);
    expect(() => assertExactPlanResponse(request, { ...response, trace: null })).toThrow(/reviewed opening plan/i);
  });

  it("uses the built table ids as planner selectors after populations are loaded", () => {
    const withPreview = blitzPlannerReducer(createStateWithRules(), {
      type: "apply-response",
      mode: "preview",
      response: createResponse(),
    });

    const request = buildBlitzPlanRequest({
      ...withPreview,
      attackers: "alliance:1",
      defenders: "enemy alliances",
    }, "run");

    expect(request.attackers).toBe("101,102");
    expect(request.defenders).toBe("201,202");
  });
});


describe("blitz planner search params", () => {
  it("uses shared search-param helpers for selectors and bootstrap mode", () => {
    const next = writeBlitzPlannerSearchParamState(new URLSearchParams("x=1"), {
      attackers: "aa:1",
      defenders: "~enemies",
      includeExistingWars: false,
    });

    expect(next.toString()).toBe("x=1&attackers=aa%3A1&defenders=%7Eenemies&includeExistingWars=false");
    expect(parseBlitzPlannerSearchParamState(next)).toEqual({
      attackers: "aa:1",
      defenders: "~enemies",
      includeExistingWars: false,
    });
  });

  it("reads route-level override presets for all resolved nations", () => {
    const params = parseBlitzPlannerSearchParamState(new URLSearchParams(
      "attackers=aa&defenders=bb&mmr=5553&buyMmr=1111&avgInfra=2500&forceActive=true&clearBeige=1&clearVM=yes",
    ));
    const overrides = pickBlitzRouteOverrideValues(params);

    expect(overrides).toEqual({
      forceActive: "TRUE",
      clearBeige: true,
      clearVacationMode: true,
      avgInfra: "2500",
      unitMmr: "5553",
      buyMmr: "1111",
    });
    expect(hasBlitzRouteOverrideValues(overrides)).toBe(true);
  });
});

describe("blitzPlannerReducer", () => {
  it("tracks result mode transitions and clears targeted nation edits", () => {
    const state = createInitialBlitzPlannerState();
    const withEdit = blitzPlannerReducer(state, {
      type: "set-nation-edit-field",
      nationId: 101,
      field: "forceActive",
      value: "FALSE",
    });
    const withPreview = blitzPlannerReducer(withEdit, {
      type: "apply-response",
      mode: "preview",
      response: createResponse(),
    });
    const switched = blitzPlannerReducer(withPreview, {
      type: "set-active-result-mode",
      value: "run",
    });
    const cleared = blitzPlannerReducer(switched, {
      type: "clear-nation-edit",
      nationId: 101,
    });

    expect(withEdit.nationEditsById[101]?.forceActive).toBe("FALSE");
    expect(withPreview.activeResultMode).toBe("preview");
    expect(withPreview.previewResponse?.currentTurn).toBe(120);
    expect(switched.activeResultMode).toBe("run");
    expect(cleared.nationEditsById[101]).toBeUndefined();
  });

  it("passes through run response slot data without re-normalizing — backend honors includeExistingWars", () => {
    const response = createResponse();
    replacePlannerNation(response, {
      ...plannerNation(response, 101),
      freeOffensiveSlots: 6,
      freeDefensiveSlots: 3,
      maxOffensiveSlots: 6,
    });
    setExistingWars(response, []);

    const state = blitzPlannerReducer({
      ...createInitialBlitzPlannerState(),
      includeExistingWars: false,
    }, {
      type: "apply-response",
      mode: "run",
      response,
    });

    expect(decodeExistingWars(state.runResponse)).toEqual([]);
    expect(plannerNationRows(state.runResponse).find((nation) => nation.nationId === 101)).toEqual(expect.objectContaining({
      freeOffensiveSlots: 6,
      freeDefensiveSlots: 3,
    }));
  });

  it("does not convert run assignments into canonical planned wars", () => {
    const runResponse = createResponse();
    const withManual = {
      ...createInitialBlitzPlannerState(),
      manualWars: [
        { id: "existing", declarerNationId: "101", targetNationId: "201", warTypeOrdinal: 2, userPinned: true },
        { id: "incomplete", declarerNationId: "102", targetNationId: "", warTypeOrdinal: 1, userPinned: true },
      ],
    };
    const withRun = blitzPlannerReducer(withManual, {
      type: "apply-response",
      mode: "run",
      response: runResponse,
    });

    expect(buildBlitzPlanRequest(withRun, "run").plannedWars).toEqual([
      { declarerNationId: 101, targetNationId: 201, warTypeOrdinal: 2, userPinned: true },
    ]);
  });

  it("returns to draft without mutating retained planned wars", () => {
    const withRun = blitzPlannerReducer(createInitialBlitzPlannerState(), {
      type: "apply-response",
      mode: "run",
      response: createResponse(),
    });
    const draft = blitzPlannerReducer(withRun, { type: "back-to-draft" });

    expect(draft.activeResultMode).toBe("preview");
    expect(draft.manualWars).toEqual([]);
    expect(decodeAssignments(draft.runResponse)).toHaveLength(3);
  });

  it("clears only manual wars matching the requested endpoint ids", () => {
    const state = {
      ...createInitialBlitzPlannerState(),
      manualWars: [
        { id: "a", declarerNationId: "101", targetNationId: "201", warTypeOrdinal: 1, userPinned: true },
        { id: "b", declarerNationId: "201", targetNationId: "101", warTypeOrdinal: 1, userPinned: true },
        { id: "c", declarerNationId: "102", targetNationId: "202", warTypeOrdinal: 1, userPinned: true },
      ],
    };

    const clearedOutgoing = blitzPlannerReducer(state, {
      type: "clear-manual-wars-by-endpoint",
      endpoint: "declarer",
      nationIds: [101, 102],
    });

    expect(clearedOutgoing.manualWars).toEqual([
      { id: "b", declarerNationId: "201", targetNationId: "101", warTypeOrdinal: 1, userPinned: true },
    ]);

    const clearedIncoming = blitzPlannerReducer(state, {
      type: "clear-manual-wars-by-endpoint",
      endpoint: "target",
      nationIds: [101],
    });

    expect(clearedIncoming.manualWars).toEqual([
      { id: "a", declarerNationId: "101", targetNationId: "201", warTypeOrdinal: 1, userPinned: true },
      { id: "c", declarerNationId: "102", targetNationId: "202", warTypeOrdinal: 1, userPinned: true },
    ]);
  });

  it("clears stale run results when tables are rebuilt", () => {
    const withRun = blitzPlannerReducer(createInitialBlitzPlannerState(), {
      type: "apply-response",
      mode: "run",
      response: createResponse(),
    });
    const rebuilt = blitzPlannerReducer(withRun, {
      type: "apply-response",
      mode: "preview",
      response: createResponse(),
    });

    expect(rebuilt.activeResultMode).toBe("preview");
    expect(rebuilt.previewResponse).not.toBeNull();
    expect(rebuilt.runResponse).toBeNull();
  });

  it("clears built planner state when Stage 1 bootstrap mode changes", () => {
    const withRun = blitzPlannerReducer({
      ...createInitialBlitzPlannerState(),
      manualWars: [{ id: "1", declarerNationId: "101", targetNationId: "201", warTypeOrdinal: 1, userPinned: true }],
      nationEditsById: {
        101: {
          nationId: 101,
          forceActive: "FALSE",
          policyOrdinal: "",
          avgInfraCents: "",
          resetHour: "",
          clearBeige: false,
          clearVacationMode: false,
          projectBitsSet: 0,
          projectBitsClear: 0,
          researchBitsSet: 0,
          researchBitsClear: 0,
          unitCounts: {},
          unitsBoughtToday: {},
        },
      },
    }, {
      type: "apply-response",
      mode: "run",
      response: createResponse(),
    });

    const cleared = blitzPlannerReducer(withRun, { type: "clear-built-state" });

    expect(cleared.previewResponse).toBeNull();
    expect(cleared.runResponse).toBeNull();
    expect(cleared.manualWars).toEqual([]);
    expect(cleared.nationEditsById).toEqual({});
    expect(cleared.activeResultMode).toBe("preview");
  });

  it("applies selected bulk edits through the draft state", () => {
    const withPreview = blitzPlannerReducer(createStateWithRules(), {
      type: "apply-response",
      mode: "preview",
      response: createResponse(),
    });
    const withActive = blitzPlannerReducer(withPreview, {
      type: "set-nation-edit-field-bulk",
      nationIds: [101, 201],
      field: "forceActive",
      value: "FALSE",
    });
    const withPolicy = blitzPlannerReducer(withActive, {
      type: "set-nation-edit-field-bulk",
      nationIds: [101, 201],
      field: "policyOrdinal",
      value: "3",
    });
    const withInfra = blitzPlannerReducer(withActive, {
      type: "set-nation-edit-field-bulk",
      nationIds: [101, 201],
      field: "avgInfraCents",
      value: "250000",
    });
    const withBeigeClear = blitzPlannerReducer(withInfra, {
      type: "set-nation-toggle-field-bulk",
      nationIds: [101, 201],
      field: "clearBeige",
      value: true,
    });
    const withVmClear = blitzPlannerReducer(withBeigeClear, {
      type: "set-nation-toggle-field-bulk",
      nationIds: [101, 201],
      field: "clearVacationMode",
      value: true,
    });
    const withCaps = blitzPlannerReducer(withVmClear, {
      type: "set-selected-unit-counts-to-caps",
      nationIds: [101],
    });
    const withInitialBuy = blitzPlannerReducer(withCaps, {
      type: "set-nation-unit-field-bulk",
      nationIds: [101, 201],
      bucket: "unitsBoughtToday",
      ordinal: 2,
      value: "17",
    });
    const cleared = blitzPlannerReducer(withCaps, {
      type: "clear-nation-edits",
      nationIds: [201],
    });

    expect(cleared.nationEditsById[101]?.forceActive).toBe("FALSE");
    expect(withPolicy.nationEditsById[101]?.policyOrdinal).toBe("3");
    expect(cleared.nationEditsById[101]?.avgInfraCents).toBe("250000");
    expect(withVmClear.nationEditsById[101]?.clearBeige).toBe(true);
    expect(withVmClear.nationEditsById[201]?.clearVacationMode).toBe(true);
    expect(cleared.nationEditsById[101]?.unitCounts[0]).toBe("240000");
    expect(cleared.nationEditsById[101]?.unitCounts[5]).toBeUndefined();
    expect(cleared.nationEditsById[101]?.unitCounts[6]).toBeUndefined();
    expect(withInitialBuy.nationEditsById[201]?.unitsBoughtToday[2]).toBe("17");
    expect(cleared.nationEditsById[201]).toBeUndefined();
  });

  it("stores exact missile and nuke bulk overrides outside MMR shortcuts", () => {
    const withPreview = blitzPlannerReducer(createStateWithRules(), {
      type: "apply-response",
      mode: "preview",
      response: createResponse(),
    });

    const withMissiles = blitzPlannerReducer(withPreview, {
      type: "set-nation-unit-field-bulk",
      nationIds: [101, 201],
      bucket: "unitCounts",
      ordinal: 5,
      value: "4",
    });
    const withNukeBuys = blitzPlannerReducer(withMissiles, {
      type: "set-nation-unit-field-bulk",
      nationIds: [101, 201],
      bucket: "unitsBoughtToday",
      ordinal: 6,
      value: "1",
    });

    expect(withNukeBuys.nationEditsById[101]?.unitCounts[5]).toBe("4");
    expect(withNukeBuys.nationEditsById[201]?.unitCounts[5]).toBe("4");
    expect(withNukeBuys.nationEditsById[101]?.unitsBoughtToday[6]).toBe("1");
    expect(withNukeBuys.nationEditsById[201]?.unitsBoughtToday[6]).toBe("1");
  });

  it("stores exact project and typed research replacement diffs against the base row", () => {
    const response = createResponse();
    replacePlannerNation(response, {
      ...plannerNation(response, 101),
      projectBits: 3,
      researchBits: 1,
    });
    const withPreview = blitzPlannerReducer(createStateWithRules(), {
      type: "apply-response",
      mode: "preview",
      response,
    });

    const withProjects = blitzPlannerReducer(withPreview, {
      type: "replace-nation-bit-field-bulk",
      nationIds: [101],
      field: "projectBits",
      value: 2,
    });
    const withResearch = blitzPlannerReducer(withProjects, {
      type: "replace-nation-typed-bit-field-bulk",
      nationIds: [101],
      field: "research",
      value: "{ground_efficiency=2}",
    });

    expect(withResearch.nationEditsById[101]).toEqual(expect.objectContaining({
      projectBitsSet: 0,
      projectBitsClear: 1,
      researchBitsSet: parseResearchBitsInput("{ground_efficiency=2}", MOCK_BLITZ_MILITARY_RULES),
      researchBitsClear: 1,
    }));
  });

  it("expands MMR bulk edits into exact unit and buy overrides", () => {
    const withPreview = blitzPlannerReducer(createStateWithRules(), {
      type: "apply-response",
      mode: "preview",
      response: createResponse(),
    });

    const withUnits = blitzPlannerReducer(withPreview, {
      type: "set-nation-mmr-field-bulk",
      nationIds: [101],
      bucket: "unitCounts",
      value: "5/5/5/3",
    });
    const withBuys = blitzPlannerReducer(withUnits, {
      type: "set-nation-mmr-field-bulk",
      nationIds: [101],
      bucket: "unitsBoughtToday",
      value: "1/1/1/1",
    });

    expect(withBuys.nationEditsById[101]?.unitCounts[0]).toBe("240000");
    expect(withBuys.nationEditsById[101]?.unitCounts[3]).toBe("240");
    expect(withBuys.nationEditsById[101]?.unitsBoughtToday[0]).toBe("16000");
    expect(withBuys.nationEditsById[101]?.unitsBoughtToday[2]).toBe("48");
  });

  it("applies route override presets to every resolved nation through draft edits", () => {
    const withPreview = blitzPlannerReducer(createStateWithRules(), {
      type: "apply-response",
      mode: "preview",
      response: createResponse(),
    });
    const withOverrides = blitzPlannerReducer(withPreview, {
      type: "apply-route-overrides",
      nationIds: [101, 102, 201, 202],
      overrides: {
        forceActive: "TRUE",
        clearBeige: true,
        clearVacationMode: true,
        avgInfra: "2500",
        unitMmr: "5553",
        buyMmr: "1111",
      },
    });

    const request = buildBlitzPlanRequest(withOverrides, "run");

    expect(request.edits).toHaveLength(4);
    expect(request.edits).toEqual(expect.arrayContaining([
      expect.objectContaining({
        nationId: 101,
        forceActive: true,
        clearBeige: true,
        clearVacationMode: true,
        avgInfraCents: 250000,
      }),
      expect.objectContaining({ nationId: 201, forceActive: true, avgInfraCents: 250000 }),
    ]));
    const alpha = request.edits.find((edit) => edit.nationId === 101)!;
    expect(alpha.unitCountsByMilitaryUnitOrdinal?.[0]).toBe(240000);
    expect(alpha.unitCountsByMilitaryUnitOrdinal?.[3]).toBe(240);
    expect(alpha.unitCountsByMilitaryUnitOrdinal?.[5]).toBe(3);
    expect(alpha.unitsBoughtTodayByMilitaryUnitOrdinal?.[0]).toBe(16000);
    expect(alpha.unitsBoughtTodayByMilitaryUnitOrdinal?.[2]).toBe(48);
  });
});

describe("getMatchingBlitzNationIds", () => {
  it("matches current rows by id, nation label, alliance label, and wildcard", () => {
    const response = createResponse();

    expect(getMatchingBlitzNationIds("alpha, Enemy A", plannerNationRows(response))).toEqual([101, 201]);
    expect(getMatchingBlitzNationIds("202", plannerNationRows(response))).toEqual([202]);
    expect(getMatchingBlitzNationIds("*", plannerNationRows(response))).toEqual([101, 102, 201, 202]);
  });
});

describe("buildBlitzSheetTsv", () => {
  it("emits defender-row output with sorted defenders and attacker cells", () => {
    const response = createResponse();

    const tsv = buildBlitzSheetTsv(response, MOCK_BLITZ_MILITARY_RULES, { includeWarType: true });
    const rows = tsv.split("\n");

    expect(rows[0]).toBe("alliance\tnation\tcities\tinfra\tsoldiers\ttanks\tplanes\tships\tscore\tbeige\tinactive\tlogin_chance\tweekly_activity\tatt1\tatt2\tatt3");
    expect(rows[1]).toContain("Target One");
    expect(rows[1]).toContain("Bravo");
    expect(rows[1]).toContain("Alpha");
    expect(rows[1]).toContain("|type:Att");
    expect(rows[2]).toContain("Target Two");
  });

  it("exports only the reviewed directed wars, including manual declarations, with valid annotation formulas", () => {
    const response = createResponse();
    const retained = decodeAssignments(response).filter(war => war.declarerNationId === 101 && war.targetNationId === 202);
    const reviewed = [...retained, { declarerNationId: 201, targetNationId: 101, warTypeOrdinal: 2, sourceOrdinal: 0, initialAttackTypeOrdinal: -1 }];
    const tsv = buildBlitzSheetTsv(response, MOCK_BLITZ_MILITARY_RULES, { includeWarType: true, includeInitialAttacks: true }, reviewed);
    expect(tsv).not.toContain("Bravo");
    expect(tsv).toContain('=HYPERLINK("https://politicsandwar.com/nation/id=201","Target One|type:Att")');
    expect(tsv).not.toContain('")|type:');
    expect(tsv.split("\n")).toHaveLength(3);
  });

  it("omits war types by default", () => {
    const response = createResponse();

    const tsv = buildBlitzSheetTsv(response, MOCK_BLITZ_MILITARY_RULES);

    expect(tsv).not.toContain("|type:");
  });

  it("includes initial attacks only when requested and available", () => {
    const response = createResponse();

    expect(buildBlitzSheetTsv(response, MOCK_BLITZ_MILITARY_RULES)).not.toContain("|attack:");
    expect(buildBlitzSheetTsv(response, MOCK_BLITZ_MILITARY_RULES, { includeInitialAttacks: true })).toContain("|attack:Airstrike Aircraft");

    const assignments = decodeAssignments(response);
    assignments[0] = { ...assignments[0]!, initialAttackTypeOrdinal: -1 };
    setAssignments(response, assignments);
    const rows = buildBlitzSheetTsv(response, MOCK_BLITZ_MILITARY_RULES, { includeInitialAttacks: true }).split("\n");

    expect(rows[1]).not.toContain("Attack -1");
    expect(rows[1]).toContain("|attack:Airstrike Aircraft");
  });

  it("filters assignments by attacker alliance before rendering defender rows", () => {
    const response = createResponse();
    replacePlannerNation(response, {
      ...plannerNation(response, 102),
      allianceId: 4,
      allianceName: "A2",
    });

    const rows = buildBlitzSheetTsv(response, MOCK_BLITZ_MILITARY_RULES, { attackerAllianceIds: [4] }).split("\n");

    expect(rows).toHaveLength(2);
    expect(rows[1]).toContain("Target One");
    expect(rows[1]).toContain("Bravo");
    expect(rows[1]).not.toContain("Alpha");
    expect(rows.join("\n")).not.toContain("Target Two");
  });

  it("escapes formulas, preserves empty attacker cells, and refuses silently truncated plans", () => {
    const response = createResponse();
    replacePlannerNation(response, {
      ...plannerNation(response, 201),
      nationName: "Target \"One\"",
      allianceName: "Enemy \"A\"",
    });
    appendPlannerNations(response, [{
      ...plannerNation(response, 101),
      nationId: 103,
      nationName: "Quote \"Name\"",
      cities: 15,
    }, {
      ...plannerNation(response, 101),
      nationId: 104,
      nationName: "Fourth",
      cities: 13,
    }]);
    setAssignments(response, [
      { declarerNationId: 101, targetNationId: 201, warTypeOrdinal: 1, sourceOrdinal: 1, initialAttackTypeOrdinal: 0 },
      { declarerNationId: 102, targetNationId: 201, warTypeOrdinal: 1, sourceOrdinal: 1, initialAttackTypeOrdinal: 0 },
      { declarerNationId: 103, targetNationId: 201, warTypeOrdinal: 1, sourceOrdinal: 1, initialAttackTypeOrdinal: 0 },
      { declarerNationId: 104, targetNationId: 201, warTypeOrdinal: 1, sourceOrdinal: 1, initialAttackTypeOrdinal: 0 },
      { declarerNationId: 101, targetNationId: 202, warTypeOrdinal: 1, sourceOrdinal: 1, initialAttackTypeOrdinal: 0 },
    ]);

    expect(() => buildBlitzSheetTsv(response, MOCK_BLITZ_MILITARY_RULES)).toThrow(/at most three/);
    setAssignments(response, decodeAssignments(response).filter(war => war.declarerNationId !== 104));
    const rows = buildBlitzSheetTsv(response, MOCK_BLITZ_MILITARY_RULES).split("\n");
    const firstDefenderCells = rows[1]!.split("\t");
    const secondDefenderCells = rows[2]!.split("\t");

    expect(firstDefenderCells[0]).toContain('Enemy ""A""');
    expect(firstDefenderCells[1]).toContain('Target ""One""');
    expect(firstDefenderCells.slice(13)).toHaveLength(3);
    expect(firstDefenderCells[14]).toContain('Quote ""Name""');
    expect(firstDefenderCells.join("\t")).not.toContain("Fourth");
    expect(secondDefenderCells.slice(13)).toEqual([
      '=HYPERLINK("https://politicsandwar.com/nation/id=101","Alpha")',
      "",
      "",
    ]);
  });
});

describe("buildReplayTimeline", () => {
  it("reduces compact replay lanes into authoritative protection, war-table, and cumulative summary state", () => {
    const response = createResponse();
    replacePlannerNation(response, {
      ...plannerNation(response, 102),
      beigeTurns: 3,
    });
    setExistingWars(response, [{
      attackerNationId: 101,
      defenderNationId: 201,
      warId: 9001,
      startTurn: 120,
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
    }]);
    const alphaUnits = [...plannerNation(response, 101).unitsByMilitaryUnitOrdinal];
    alphaUnits[0] = 9800;
    const summaryScalarStride = 8;
    const summaryWarTypeStride = 2 * WAR_TYPE_LABELS.length;
    const summaryAttackOutcomeStride = 2 * ATTACK_TYPE_LABELS.length * SUCCESS_TYPE_LABELS.length;
    const summaryUnitLossStride = 12;
    const attackOutcomeCounts = new Array(summaryAttackOutcomeStride).fill(0);
    attackOutcomeCounts[0] = 2;
    const unitLossCounts = new Array(summaryUnitLossStride).fill(0);
    unitLossCounts[6] = 120;
    const firstSummaryScalarStart = 0;
    const secondSummaryScalarStart = summaryScalarStride;
    const firstSummaryWarTypeStart = 0;
    const secondSummaryWarTypeStart = summaryWarTypeStride;
    const firstSummaryAttackOutcomeStart = 0;
    const secondSummaryAttackOutcomeStart = summaryAttackOutcomeStride;
    const firstSummaryUnitLossStart = 0;
    const secondSummaryUnitLossStart = summaryUnitLossStride;
    const firstSummaryInfraStart = 0;
    const secondSummaryInfraStart = 2;
    setTrace(response, {
      startTurn: 120,
      turnMetaLanes: [
        0, 0, 0, 0, 0, 0, 0,
        firstSummaryScalarStart,
        firstSummaryWarTypeStart,
        firstSummaryAttackOutcomeStart,
        firstSummaryUnitLossStart,
        firstSummaryInfraStart,
        2, 11, 0, 0, 2, 3, 0,
        secondSummaryScalarStart,
        secondSummaryWarTypeStart,
        secondSummaryAttackOutcomeStart,
        secondSummaryUnitLossStart,
        secondSummaryInfraStart,
      ],
      changedNationIndexes: [0, 1, 3],
      changedNationMasks: [0x3, 0x4, 0xC],
      changedNationLanes: [299000, ...alphaUnits, 0, 145, 124],
      changedWarIndexes: [],
      changedWarMasks: [],
      changedWarLanes: [],
      declaredWarPairs: [1, 3],
      declaredWarLanes: [120, packCombatState(12, 12, 100, 100), packFlags(2, 0, 0, 0, 0)],
      concludedWarLanes: [1, 2],
      summaryScalarLanes: [1, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0],
      summaryWarTypeCounts: [
        ...Array.from({ length: summaryWarTypeStride }, (_, index) => index === 2 ? 1 : 0),
        ...new Array(summaryWarTypeStride).fill(0),
      ],
      summaryAttackOutcomeCounts: [...new Array(summaryAttackOutcomeStride).fill(0), ...attackOutcomeCounts],
      summaryUnitLossCounts: [...new Array(summaryUnitLossStride).fill(0), ...unitLossCounts],
      summaryInfraLossCents: [0, 0, 0, 8000],
    });

    const timeline = buildReplayTimeline(response);
    const initial = timeline.getFrame(0);
    const first = timeline.getFrame(1);
    const second = timeline.getFrame(2);

    expect(timeline.frameCount).toBe(3);
    expect(initial?.currentTurn).toBe(0);
    expect(initial?.absoluteTurn).toBe(120);
    expect(first?.currentTurn).toBe(0);
    expect(first?.absoluteTurn).toBe(120);
    expect(first?.label).toBe("Opening");
    // Old backend records per-turn summaries only; they do not reveal action order.
    expect(first?.actions).toBeNull();
    expect(first?.nations.find((nation) => nation.nationId === 101)?.avgInfraCents).toBe(299000);
    expect(first?.nations.find((nation) => nation.nationId === 102)?.beigeTurns).toBe(0);
    expect(first?.wars).toEqual(expect.arrayContaining([
      expect.objectContaining({ declarerNationId: 101, targetNationId: 201 }),
      expect.objectContaining({ declarerNationId: 102, targetNationId: 202, warIndex: 1 }),
    ]));
    expect(first?.declaredWarCount).toBe(1);
    expect(first?.concludedWarCount).toBe(0);
    expect(first?.deltaDeclaredWars).toEqual([
      expect.objectContaining({ declarerNationId: 102, targetNationId: 202, warIndex: 1 }),
    ]);
    expect(first?.summary.attackers.warsDeclared).toBe(1);

    expect(second?.currentTurn).toBe(1);
    expect(second?.absoluteTurn).toBe(121);
    expect(second?.wars).toEqual([
      expect.objectContaining({ declarerNationId: 101, targetNationId: 201, warIndex: 0 }),
    ]);
    expect(second?.declaredWarCount).toBe(1);
    expect(second?.concludedWarCount).toBe(1);
    expect(second?.deltaConcludedWars).toEqual([
      expect.objectContaining({ declarerNationId: 102, targetNationId: 202, warIndex: 1, endStatusOrdinal: 2 }),
    ]);
    expect(second?.summary.attackers.warsDeclared).toBe(1);
    expect(second?.summary.attackers.warsWon).toBe(1);
    expect(second?.summary.attackers.attackOutcomesByTypeAndSuccess[0]).toBe(2);
    expect(second?.summary.defenders.warsLost).toBe(1);
    expect(second?.summary.defenders.infraLost).toBe(80);
    expect(second?.summary.defenders.unitLossesByMilitaryUnitOrdinal[0]).toBe(120);
    expect(summarizeBlitzReplay(response.trace)).toEqual(second?.summary);
    const campaign = buildReplayCampaignSeries(response);
    const sideById = new Map(plannerNationRows(response).map(n => [n.nationId, n.sideOrdinal]));
    [initial!, first!, second!].forEach((frame, i) => {
      for (const [ordinal, side] of [campaign[i].attackers, campaign[i].defenders].entries()) {
        const expected = frame.nations.filter(n => sideById.get(n.nationId) === ordinal)
          .reduce((units, nation) => units.map((u, j) => u + (nation.unitsByMilitaryUnitOrdinal[j] ?? 0)), Array(MILITARY_UNIT_LABELS.length).fill(0));
        expect(side.units).toEqual(expected);
      }
    });
    expect(campaign[2].attackers.wins).toBe(1);
    expect(campaign[2].defenders.losses).toBe(1);
    expect(campaign[2].defenders.infraLost).toBe(80);
    expect(campaign[2].defenders.unitLosses[0]).toBe(120);
    expect(buildReplayActivityIndex(response)).toBeNull();
    expect(second?.nations.find((nation) => nation.nationId === 202)?.beigeTurns).toBe(24);
    expect(second?.nations.find((nation) => nation.nationId === 202)?.vmTurns).toBe(3);
  });

  it("reuses the forward replay while preserving state across sparse-checkpoint seeks", () => {
    const response = createResponse();
    const turns = 193;
    setTrace(response, {
      startTurn: 120,
      turnMetaLanes: Array.from({ length: turns }, (_, index) => [index, index, 0, 0, 0, 0, 0, index * 8, index * 2 * WAR_TYPE_LABELS.length, 0, 0, index * 2]).flat(),
      changedNationIndexes: Array.from({ length: turns }, () => 0),
      changedNationMasks: Array.from({ length: turns }, () => 0x1),
      changedNationLanes: Array.from({ length: turns }, (_, index) => 100000 + index + 1),
      changedWarIndexes: [],
      changedWarMasks: [],
      changedWarLanes: [],
      declaredWarPairs: [],
      declaredWarLanes: [],
      concludedWarLanes: [],
      summaryScalarLanes: Array.from({ length: turns * 8 }, () => 0),
      summaryWarTypeCounts: Array.from({ length: turns * 2 * WAR_TYPE_LABELS.length }, () => 0),
      summaryAttackOutcomeCounts: [],
      summaryUnitLossCounts: [],
      summaryInfraLossCents: Array.from({ length: turns * 2 }, () => 0),
    });

    const timeline = buildReplayTimeline(response);
    expect(timeline.frameCount).toBe(turns + 1);
    const initial = timeline.getFrame(0);
    const initialInfra = initial?.nations[0]?.avgInfraCents;
    const opening = timeline.getFrame(1);

    for (const frameIndex of [2, 64, 65, 128, 193, 192, 64, 70, 130, 193, 1]) {
      const frame = timeline.getFrame(frameIndex);
      expect(frame?.currentTurn).toBe(frameIndex - 1);
      expect(frame?.nations[0]?.avgInfraCents).toBe(100000 + frameIndex);
    }
    // Future reductions must not mutate frames already published to the UI.
    expect(initial?.nations[0]?.avgInfraCents).toBe(initialInfra);
    expect(timeline.getFrame(0)).toEqual(initial);
    expect(opening?.nations[0]?.avgInfraCents).toBe(100001);
    expect(timeline.getFrame(1)).toEqual(opening);
    expect(timeline.getFrame(-1)).toEqual(initial);
    expect(timeline.getFrame(0.9)).toEqual(initial);
    expect(timeline.getFrame(Number.NaN)).toBeNull();
    expect(timeline.getFrame(200)?.nations[0]?.avgInfraCents).toBe(100193);
  });

  it("retains ordered actions, actual post-attack state and distinct repeat wars across a checkpoint", () => {
    const response = createResponse();
    setExistingWars(response, [{
      attackerNationId: 102,
      defenderNationId: 202,
      warId: 9001,
      startTurn: 118,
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
    }]);
    const openingCombat = packCombatState(6, 6, 100, 100);
    const openingFlags = packFlags(1, 0, 0, 0, 0);
    const attackCombat = packCombatState(6, 3, 0, 100);
    const attackFlags = packFlags(1, 0, 2, 0, 0);
    const conclusionFlags = packFlags(1, 2, 2, 0, 0);
    const laterCombat = packCombatState(4, 6, 100, 90);
    const laterFlags = packFlags(1, 0, 1, 0, 0);
    const defenderAttack = [1 | 4 | (0 << 3) | (3 << 9) | (2 << 15), 1, attackCombat, attackFlags, 2200, 1, 5, 7, 25, 4];
    const turnZeroEvents = [0, 1, ...defenderAttack, 2, 1];
    const checkpointEvents = [
      0, 2,
      1 | 4 | (3 << 9), 2, attackCombat, attackFlags, 2200, 0, 0,
      2, 2,
      0, 3,
      1 | (1 << 9), 3, laterCombat, laterFlags, 1100, 0, 0,
    ];
    const finalOffset = turnZeroEvents.length + checkpointEvents.length;
    setTrace(response, {
      startTurn: 120,
      turnMetaLanes: Array.from({ length: 65 }, (_, i) => {
        // Turn 0 declares/concludes war 1; at checkpoint turn 63, war 2 is a repeat
        // and war 3 survives with its post-attack state.
        const declarationsBefore = i === 0 ? 0 : i <= 63 ? 1 : 3;
        const conclusionsBefore = i === 0 ? 0 : i <= 63 ? 1 : 2;
        return [0, 0, declarationsBefore, declarationsBefore * 2,
          declarationsBefore * 2, declarationsBefore * 3, conclusionsBefore * 2,
          0, 0, 0, 0, 0];
      }).flat(),
      changedNationIndexes: [],
      changedNationMasks: [],
      changedNationLanes: [],
      changedWarIndexes: [1, 2, 3],
      changedWarMasks: [3, 3, 3],
      changedWarLanes: [attackCombat, conclusionFlags, attackCombat, conclusionFlags, laterCombat, laterFlags],
      declaredWarPairs: [0, 2, 0, 2, 1, 2],
      declaredWarLanes: [
        120, openingCombat, openingFlags,
        183, openingCombat, openingFlags,
        183, openingCombat, openingFlags,
      ],
      concludedWarLanes: [1, 2, 2, 2],
      summaryScalarLanes: [],
      summaryWarTypeCounts: [],
      summaryAttackOutcomeCounts: [],
      summaryUnitLossCounts: [],
      summaryInfraLossCents: [],
      eventTurnOffsets: Array.from({ length: 66 }, (_, i) => i === 0 ? 0 : i <= 63 ? turnZeroEvents.length : finalOffset),
      eventLanes: [...turnZeroEvents, ...checkpointEvents],
    });

    const timeline = buildReplayTimeline(response);
    expect(timeline.getFrame(0)?.actions).toEqual([]);
    const first = timeline.getFrame(1)!;
    expect(first.wars.map((war) => war.warIndex)).toEqual([0]);
    expect(first.actions?.map((action) => [action.kind, action.war.warIndex])).toEqual([
      ["declare", 1], ["attack", 1], ["conclude", 1],
    ]);
    expect(first.actions?.[0]?.war.attackerResistance).toBe(100);
    expect(first.actions?.[1]).toMatchObject({
      actorNationId: 201, targetNationId: 101,
      attackTypeOrdinal: 0, groundVariantOrdinal: 2, outcomeOrdinal: 2, infraLossCents: 2200,
      war: { attackerResistance: 0, defenderMaps: 3, groundControlOwnerOrdinal: 2 },
    });
    const attack = first.actions?.[1];
    expect(attack?.kind === "attack" && attack.actorLossesByMilitaryUnitOrdinal[0]).toBe(7);
    expect(attack?.kind === "attack" && attack.targetLossesByMilitaryUnitOrdinal.slice(0, 3)).toEqual([25, 0, 4]);
    expect(first.actions?.[2]?.war).toMatchObject({ statusOrdinal: 2, attackerResistance: 0 });
    expect(timeline.getFrame(2)?.actions).toEqual([]);

    const checkpoint = timeline.getFrame(64)!;
    expect(checkpoint.deltaDeclaredWars.map((war) => war.warIndex)).toEqual([2, 3]);
    expect(checkpoint.deltaConcludedWars.map((war) => war.warIndex)).toEqual([2]);
    expect(checkpoint.actions?.map((action) => [action.kind, action.war.warIndex])).toEqual([
      ["declare", 2], ["attack", 2], ["conclude", 2], ["declare", 3], ["attack", 3],
    ]);
    expect(checkpoint.actions?.[0]?.war).toMatchObject({ declarerNationId: 101, targetNationId: 201, startTurn: 183 });
    expect(checkpoint.wars).toEqual([
      expect.objectContaining({ warIndex: 0 }),
      expect.objectContaining({ warIndex: 3, attackerMaps: 4, defenderResistance: 90, groundControlOwnerOrdinal: 1 }),
    ]);
    expect(checkpoint.declaredWarCount).toBe(3);
    expect(checkpoint.concludedWarCount).toBe(2);
    expect(timeline.getFrame(65)?.actions).toEqual([]);
    expect(timeline.getFrame(64)).toEqual(checkpoint);
    expect(timeline.getFrame(1)).toEqual(first);
    const campaign = buildReplayCampaignSeries(response);
    expect(campaign).toHaveLength(66);
    expect(campaign[0].attackers.activeOpposingWars).toBe(1);
    expect(campaign[1].attackers.activeOpposingWars).toBe(1);
    expect(campaign[1].defenders.groundControl).toBe(0); // concluded control does not survive
    expect(campaign[64].attackers.activeOpposingWars).toBe(2);
    expect(campaign[64].attackers.groundControl).toBe(1);
    expect(campaign[65]).toMatchObject({attackers: campaign[64].attackers, defenders: campaign[64].defenders});
    const activity = buildReplayActivityIndex(response)!;
    expect(activity.all).toEqual([1, 64]);
    expect(activity.nations.get(101)).toEqual([1, 64]);
    expect(activity.wars.get(1)).toEqual([1]);
    expect(activity.wars.get(2)).toEqual([64]);
    expect(activity.wars.get(3)).toEqual([64]);
    expect(activity.wars.has(0)).toBe(false);
    // An incomplete event detail stream does not masquerade as a quiet turn.
    response.trace!.eventLanes = response.trace!.eventLanes!.slice(0, -1);
    expect(buildReplayTimeline(response).getFrame(64)?.actions).toBeNull();
    expect(buildReplayActivityIndex(response)).toBeNull();
  });

  it("renders replay infra from avgInfraCents and derives slot counts from visible active wars", () => {
    const response = createResponse();
    setTrace(response, {
      startTurn: 120,
      turnMetaLanes: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      changedNationIndexes: [0],
      changedNationMasks: [0x1],
      changedNationLanes: [299000],
      changedWarIndexes: [],
      changedWarMasks: [],
      changedWarLanes: [],
      declaredWarPairs: [0, 2],
      declaredWarLanes: [121, packCombatState(12, 12, 100, 100), packFlags(1, 0, 0, 0, 0)],
      concludedWarLanes: [],
      summaryScalarLanes: [1, 0, 0, 0, 0, 0, 0, 0],
      summaryWarTypeCounts: [0, 1, 0, 0, 0, 0],
      summaryAttackOutcomeCounts: [],
      summaryUnitLossCounts: [],
      summaryInfraLossCents: [0, 0],
    });

    const frame = buildReplayTimeline(response).getFrame(1)!;
    const traceByNationId = new Map(frame.nations.map((nation) => [nation.nationId, nation]));
    const effectiveNationById = new Map(plannerNationRows(response).map((nation) => [nation.nationId, passthroughEffectiveNation(nation)]));
    const rowData = buildNationTableData({
      rows: [plannerNation(response, 101), plannerNation(response, 201)],
      nationEditsById: {},
      effectiveNationById,
      lookupByNationId: new Map(),
      fightingOpponentIdsByNationId: new Map(),
      warFacts: buildTraceDirectedWarFacts(frame.wars),
      legalOpponentCounts: new Map(),
      traceByNationId,
      rules: MOCK_BLITZ_MILITARY_RULES,
      cache: createNationRowCache(),
    });

    expect(rowData[0]?.[2]).toBe("2990");
    expect([rowData[0]?.[8], rowData[0]?.[27]]).toEqual([1, 0]);
    expect([rowData[1]?.[8], rowData[1]?.[27]]).toEqual([0, 1]);
  });

  it("uses the recorded protection expiry rather than inventing stacking on repeated losses", () => {
    const response = createResponse();
    setTrace(response, {
      startTurn: 120,
      turnMetaLanes: [
        0, 0, 0, 0, 0, 0, 0,
        0, 0, 0, 0, 0,
        0, 0, 0, 0, 2, 3, 0,
        8, 2 * WAR_TYPE_LABELS.length, 0, 0, 2,
        1, 1, 0, 0, 4, 6, 2,
        16, 4 * WAR_TYPE_LABELS.length, 0, 0, 4,
      ],
      changedNationIndexes: [3, 3],
      changedNationMasks: [0x4, 0x4],
      changedNationLanes: [145, 146],
      changedWarIndexes: [],
      changedWarMasks: [],
      changedWarLanes: [],
      declaredWarPairs: [0, 3, 1, 3],
      declaredWarLanes: [
        121, packCombatState(12, 12, 100, 100), packFlags(2, 0, 0, 0, 0),
        122, packCombatState(12, 12, 100, 100), packFlags(2, 0, 0, 0, 0),
      ],
      concludedWarLanes: [0, 2, 1, 2],
      summaryScalarLanes: new Array(24).fill(0),
      summaryWarTypeCounts: new Array(6 * WAR_TYPE_LABELS.length).fill(0),
      summaryAttackOutcomeCounts: [],
      summaryUnitLossCounts: [],
      summaryInfraLossCents: new Array(6).fill(0),
    });

    const timeline = buildReplayTimeline(response);
    const afterFirstLoss = timeline.getFrame(2);
    const afterSecondLoss = timeline.getFrame(3);

    expect(afterFirstLoss?.nations.find((nation) => nation.nationId === 202)?.beigeTurns).toBe(24);
    expect(afterSecondLoss?.nations.find((nation) => nation.nationId === 202)?.beigeTurns).toBe(24);
  });
});

describe("effectiveColorOrdinal", () => {
  it("uses beige color whenever effective beige turns are positive", () => {
    const sampleNation = plannerNation(createResponse(), 101);
    const beigeOrdinal = NATION_COLOR_LABELS.indexOf("BEIGE");
    const expected = beigeOrdinal >= 0 ? beigeOrdinal : sampleNation.colorOrdinal;

    expect(effectiveColorOrdinal(sampleNation, 24)).toBe(expected);
  });
});
