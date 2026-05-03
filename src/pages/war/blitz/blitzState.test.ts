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
  blitzPlannerReducer,
  buildBlitzPlanRequest,
  buildBlitzSheetTsv,
  buildReplayTimeline,
  createInitialBlitzPlannerState,
  getMatchingBlitzNationIds,
  hasBlitzRouteOverrideValues,
  parseBlitzPlannerSearchParamState,
  pickBlitzRouteOverrideValues,
  writeBlitzPlannerSearchParamState,
} from "./blitzState";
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

  it("only requests replay trace for planner runs when capture is enabled", () => {
    const state = createInitialBlitzPlannerState();

    state.captureTrace = true;

    expect(buildBlitzPlanRequest(state, "preview").captureTrace).toBe(false);
    expect(buildBlitzPlanRequest(state, "run").captureTrace).toBe(true);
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

  it("escapes formulas, preserves empty attacker cells, and caps each defender at three attackers", () => {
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
  it("reduces compact replay lanes into derived beige, war-table, and cumulative summary state", () => {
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
    const firstSummaryStrategicUnitLossStart = 0;
    const secondSummaryStrategicUnitLossStart = 2;
    setTrace(response, {
      startTurn: 120,
      turnMetaLanes: [
        0, 0, 0, 0, 0, 0, 0,
        firstSummaryScalarStart,
        firstSummaryWarTypeStart,
        firstSummaryAttackOutcomeStart,
        firstSummaryUnitLossStart,
        firstSummaryInfraStart,
        firstSummaryStrategicUnitLossStart,
        1, 10, 0, 0, 2, 3, 0,
        secondSummaryScalarStart,
        secondSummaryWarTypeStart,
        secondSummaryAttackOutcomeStart,
        secondSummaryUnitLossStart,
        secondSummaryInfraStart,
        secondSummaryStrategicUnitLossStart,
      ],
      changedNationIndexes: [0],
      changedNationMasks: [0x3],
      changedNationLanes: [299000, ...alphaUnits],
      changedWarIndexes: [],
      changedWarMasks: [],
      changedWarLanes: [],
      declaredWarPairs: [102, 202],
      declaredWarLanes: [121, packCombatState(12, 12, 100, 100), packFlags(2, 0, 0, 0, 0)],
      concludedWarLanes: [1, 2],
      summaryScalarLanes: [1, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0],
      summaryWarTypeCounts: [
        ...Array.from({ length: summaryWarTypeStride }, (_, index) => index === 2 ? 1 : 0),
        ...new Array(summaryWarTypeStride).fill(0),
      ],
      summaryAttackOutcomeCounts: [...new Array(summaryAttackOutcomeStride).fill(0), ...attackOutcomeCounts],
      summaryUnitLossCounts: [...new Array(summaryUnitLossStride).fill(0), ...unitLossCounts],
      summaryInfraLossCents: [0, 0, 0, 8000],
      summaryStrategicUnitLossCents: [0, 0, 0, 12000],
    });

    const timeline = buildReplayTimeline(response);
    const initial = timeline.getFrame(0);
    const first = timeline.getFrame(1);
    const second = timeline.getFrame(2);

    expect(timeline.frameCount).toBe(3);
    expect(initial?.currentTurn).toBe(0);
    expect(initial?.absoluteTurn).toBe(120);
    expect(first?.currentTurn).toBe(1);
    expect(first?.absoluteTurn).toBe(121);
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

    expect(second?.currentTurn).toBe(2);
    expect(second?.absoluteTurn).toBe(122);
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
    expect(second?.summary.attackers.attackCountsByTypeOrdinal[0]).toBe(2);
    expect(second?.summary.defenders.warsLost).toBe(1);
    expect(second?.summary.defenders.infraLost).toBe(80);
    expect(second?.summary.defenders.unitLossesByMilitaryUnitOrdinal[0]).toBe(120);
    expect(second?.nations.find((nation) => nation.nationId === 202)?.beigeTurns).toBe(24);
  });

  it("replays from sparse checkpoints for later slider jumps", () => {
    const response = createResponse();
    setTrace(response, {
      startTurn: 120,
      turnMetaLanes: Array.from({ length: 65 }, (_, index) => [index, index, 0, 0, 0, 0, 0, index * 8, index * 2 * WAR_TYPE_LABELS.length, 0, 0, index * 2, index * 2]).flat(),
      changedNationIndexes: Array.from({ length: 65 }, () => 0),
      changedNationMasks: Array.from({ length: 65 }, () => 0x1),
      changedNationLanes: Array.from({ length: 65 }, (_, index) => 100000 + index + 1),
      changedWarIndexes: [],
      changedWarMasks: [],
      changedWarLanes: [],
      declaredWarPairs: [],
      declaredWarLanes: [],
      concludedWarLanes: [],
      summaryScalarLanes: Array.from({ length: 65 * 8 }, () => 0),
      summaryWarTypeCounts: Array.from({ length: 65 * 2 * WAR_TYPE_LABELS.length }, () => 0),
      summaryAttackOutcomeCounts: [],
      summaryUnitLossCounts: [],
      summaryInfraLossCents: Array.from({ length: 65 * 2 }, () => 0),
      summaryStrategicUnitLossCents: Array.from({ length: 65 * 2 }, () => 0),
    });

    const timeline = buildReplayTimeline(response);
    const lateFrame = timeline.getFrame(65);

    expect(timeline.frameCount).toBe(66);
    expect(lateFrame?.currentTurn).toBe(65);
    expect(lateFrame?.nations[0]?.avgInfraCents).toBe(100065);
  });

  it("renders replay infra from avgInfraCents and derives slot counts from visible active wars", () => {
    const response = createResponse();
    setTrace(response, {
      startTurn: 120,
      turnMetaLanes: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      changedNationIndexes: [0],
      changedNationMasks: [0x1],
      changedNationLanes: [299000],
      changedWarIndexes: [],
      changedWarMasks: [],
      changedWarLanes: [],
      declaredWarPairs: [101, 201],
      declaredWarLanes: [121, packCombatState(12, 12, 100, 100), packFlags(1, 0, 0, 0, 0)],
      concludedWarLanes: [],
      summaryScalarLanes: [1, 0, 0, 0, 0, 0, 0, 0],
      summaryWarTypeCounts: [0, 1, 0, 0, 0, 0],
      summaryAttackOutcomeCounts: [],
      summaryUnitLossCounts: [],
      summaryInfraLossCents: [0, 0],
      summaryStrategicUnitLossCents: [0, 0],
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
      legalOpponentIdsByNationId: new Map(),
      traceByNationId,
      rules: MOCK_BLITZ_MILITARY_RULES,
      cache: createNationRowCache(),
    });

    expect(rowData[0]?.[2]).toBe("2990");
    expect(rowData[0]?.[8]).toBe("1/5|0/3");
    expect(rowData[1]?.[8]).toBe("0/5|1/3");
  });

  it("stacks beige turns by 24 for repeated losses while already beige", () => {
    const response = createResponse();
    setTrace(response, {
      startTurn: 120,
      turnMetaLanes: [
        0, 0, 0, 0, 0, 0, 0,
        0, 0, 0, 0, 0, 0,
        0, 0, 0, 0, 2, 3, 0,
        8, 2 * WAR_TYPE_LABELS.length, 0, 0, 2, 2,
        0, 0, 0, 0, 4, 6, 2,
        16, 4 * WAR_TYPE_LABELS.length, 0, 0, 4, 4,
      ],
      changedNationIndexes: [],
      changedNationMasks: [],
      changedNationLanes: [],
      changedWarIndexes: [],
      changedWarMasks: [],
      changedWarLanes: [],
      declaredWarPairs: [101, 202, 103, 202],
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
      summaryStrategicUnitLossCents: new Array(6).fill(0),
    });

    const timeline = buildReplayTimeline(response);
    const afterFirstLoss = timeline.getFrame(2);
    const afterSecondLoss = timeline.getFrame(3);

    expect(afterFirstLoss?.nations.find((nation) => nation.nationId === 202)?.beigeTurns).toBe(24);
    expect(afterSecondLoss?.nations.find((nation) => nation.nationId === 202)?.beigeTurns).toBe(47);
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
