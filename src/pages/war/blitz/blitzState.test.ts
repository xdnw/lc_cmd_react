import { describe, expect, it } from "vitest";

import {
  BLITZ_INITIAL_NATION_COLUMNS,
  BLITZ_NATION_LOOKUP_COLUMNS,
  createBlitzExistingWarsInvolvingArgs,
  createBlitzInitialTableResponse,
  parseBlitzExistingWarsTable,
  parseBlitzInitialNationTable,
  type BlitzPlanResponse,
} from "./blitzApi";
import {
  blitzPlannerReducer,
  buildBlitzPlanRequest,
  buildBlitzSheetTsv,
  buildReplayFrameViews,
  createInitialBlitzPlannerState,
  getMatchingBlitzNationIds,
  getLegalManualWarDeclarerIds,
  getLegalManualWarTargetIds,
  parseBlitzPlannerSearchParamState,
  writeBlitzPlannerSearchParamState,
} from "./blitzState";
import { parseResearchBitsInput } from "./blitzNationMath";

function createResponse(): BlitzPlanResponse {
  return {
    currentTurn: 120,
    horizonTurns: 6,
    attackerNationIds: [101, 102],
    defenderNationIds: [201, 202],
    nations: [
      {
        nationId: 101,
        allianceId: 1,
        score: 2000,
        cities: 16,
        unitsByMilitaryUnitOrdinal: [10000, 1000, 200, 20, 0, 3, 1, 10, 0],
        unitCapsByMilitaryUnitOrdinal: [12000, 1200, 250, 25, 0, 5, 2, 60, 0],
        unitsBoughtTodayByMilitaryUnitOrdinal: [100, 10, 5, 1, 0, 0, 0, 0, 0],
        avgInfraCents: 285000,
        beigeTurns: 0,
        vmTurns: 0,
        inactiveMinutes: 90,
        activityBp: 6100,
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
      },
      {
        nationId: 102,
        allianceId: 1,
        score: 1900,
        cities: 14,
        unitsByMilitaryUnitOrdinal: [9500, 900, 190, 18, 0, 2, 1, 8, 0],
        unitCapsByMilitaryUnitOrdinal: [11000, 1100, 220, 22, 0, 5, 2, 60, 0],
        unitsBoughtTodayByMilitaryUnitOrdinal: [90, 9, 4, 1, 0, 0, 0, 0, 0],
        avgInfraCents: 272500,
        beigeTurns: 0,
        vmTurns: 0,
        inactiveMinutes: 120,
        activityBp: 5800,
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
      },
      {
        nationId: 201,
        allianceId: 2,
        score: 2100,
        cities: 18,
        unitsByMilitaryUnitOrdinal: [11000, 1200, 220, 22, 0, 2, 1, 12, 0],
        unitCapsByMilitaryUnitOrdinal: [12500, 1300, 240, 24, 0, 5, 2, 60, 0],
        unitsBoughtTodayByMilitaryUnitOrdinal: [50, 5, 2, 1, 0, 0, 0, 0, 0],
        avgInfraCents: 301250,
        beigeTurns: 1,
        vmTurns: 0,
        inactiveMinutes: 45,
        activityBp: 6500,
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
      },
      {
        nationId: 202,
        allianceId: 3,
        score: 1500,
        cities: 12,
        unitsByMilitaryUnitOrdinal: [9000, 850, 180, 17, 0, 1, 0, 7, 0],
        unitCapsByMilitaryUnitOrdinal: [10000, 1000, 200, 20, 0, 5, 2, 60, 0],
        unitsBoughtTodayByMilitaryUnitOrdinal: [40, 4, 2, 1, 0, 0, 0, 0, 0],
        avgInfraCents: 244000,
        beigeTurns: 0,
        vmTurns: 0,
        inactiveMinutes: 240,
        activityBp: 4700,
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
      },
    ],
    existingWars: [],
    legalEdges: [],
    assignments: [
      { declarerNationId: 102, targetNationId: 201, warTypeOrdinal: 1, sourceOrdinal: 1 },
      { declarerNationId: 101, targetNationId: 201, warTypeOrdinal: 2, sourceOrdinal: 0 },
      { declarerNationId: 101, targetNationId: 202, warTypeOrdinal: 1, sourceOrdinal: 1 },
    ],
    warnings: [],
    diagnostics: [],
    objective: {
      scoreMean: 12.5,
      scoreP10: 8.1,
      scoreP50: 12.0,
      scoreP90: 16.0,
      sampleCount: 1,
    },
    trace: {
      initialFrame: {
        currentTurn: 120,
        nations: [
          { nationId: 101, unitsByMilitaryUnitOrdinal: [10000], cityInfra: [1500], score: 2000, beigeTurns: 0, resources: [10] },
        ],
        wars: [
          {
            declarerNationId: 101,
            targetNationId: 201,
            warTypeOrdinal: 1,
            startTurn: 120,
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
          },
        ],
      },
      deltas: [
        {
          turn: 121,
          nations: [
            { nationId: 101, unitsByMilitaryUnitOrdinal: [9800], cityInfra: [1490], score: 1985, beigeTurns: 0, resources: [8] },
          ],
          wars: [
            {
              declarerNationId: 101,
              targetNationId: 201,
              warTypeOrdinal: 1,
              startTurn: 120,
              statusOrdinal: 0,
              attackerMaps: 9,
              defenderMaps: 12,
              attackerResistance: 100,
              defenderResistance: 92,
              groundControlOwnerOrdinal: 1,
              airSuperiorityOwnerOrdinal: 0,
              blockadeOwnerOrdinal: 0,
              attackerFortified: false,
              defenderFortified: false,
            },
          ],
          declaredWars: [],
          concludedWars: [],
        },
      ],
      warnings: [],
    },
  };
}

describe("buildBlitzPlanRequest", () => {
  it("merges edits into full ordinal arrays and filters incomplete manual wars", () => {
    const state = createInitialBlitzPlannerState();
    state.previewResponse = createResponse();
    state.nationEditsById[101] = {
      nationId: 101,
      forceActive: "TRUE",
      policyOrdinal: "4",
      avgInfraCents: "290000",
      resetHour: "11",
      projectBitsSet: 0,
      projectBitsClear: 0,
      researchBitsSet: 0,
      researchBitsClear: 0,
      unitCounts: { 0: "12345", 7: "14" },
      unitsBoughtToday: { 2: "9" },
    };
    state.manualWars = [
      { id: "1", declarerNationId: "101", targetNationId: "201", warTypeOrdinal: 2, userPinned: true },
      { id: "2", declarerNationId: "", targetNationId: "202", warTypeOrdinal: 1, userPinned: true },
    ];

    const request = buildBlitzPlanRequest(state, "run");

    expect(request.runAssignment).toBe(true);
    expect(request.captureTrace).toBe(false);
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
      }),
    ]);
    expect(request.edits[0]?.unitCountsByMilitaryUnitOrdinal?.[0]).toBe(12345);
    expect(request.edits[0]?.unitCountsByMilitaryUnitOrdinal?.[7]).toBe(14);
    expect(request.edits[0]?.unitsBoughtTodayByMilitaryUnitOrdinal?.[2]).toBe(9);
  });

  it("clamps horizon turns to the backend-supported range", () => {
    const state = createInitialBlitzPlannerState();

    state.horizonTurns = "20";
    expect(buildBlitzPlanRequest(state, "preview").horizonTurns).toBe(12);

    state.horizonTurns = "-1";
    expect(buildBlitzPlanRequest(state, "preview").horizonTurns).toBe(6);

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
    const withPreview = blitzPlannerReducer(createInitialBlitzPlannerState(), {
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

describe("initial webtable parsing", () => {
  it("requests real score and activity placeholders for Stage 1 and lookup rows", () => {
    expect(BLITZ_NATION_LOOKUP_COLUMNS).toEqual([
      "{getid}",
      "{getname}",
      "{getalliance_id}",
      "{getalliancename}",
      "{getscore}",
      "{getactive_m}",
      "{login_daychange}",
      "{avg_daily_login_week}",
    ]);

    expect(BLITZ_INITIAL_NATION_COLUMNS.slice(0, 7)).toEqual([
      "{getid}",
      "{getname}",
      "{getalliance_id}",
      "{getalliancename}",
      "{getscore}",
      "{getcities}",
      "{getavg_infra}",
    ]);
    expect(BLITZ_INITIAL_NATION_COLUMNS.slice(-4)).toEqual([
      "{getactive_m}",
      "{login_daychange}",
      "{avg_daily_login_week}",
      "{getcolor}",
    ]);
  });

  it("builds blitz nation rows and lookup labels from DBNation table output", () => {
    const table = {
      cells: [
        ["id", "name"],
        [
          101, "Alpha", 1, "A1", { value: "Score: 1,800" }, 16, 2850,
          10000, 1000, 200, 20, 3, 1, 10,
          2, 0, 90, 5, 1, 5, 0, "Blitzkrieg", 7, 11,
          12000, 1200, 250, 25, 60, 5, 2,
          100, 10, 5, 1, 0, 0, 0,
          "1h", "0.61", "0.72", "GREEN",
        ],
      ],
    };

    const parsed = parseBlitzInitialNationTable(table);

    expect(parsed.lookupByNationId.get(101)?.nationName).toBe("Alpha");
    expect(parsed.rows[0]).toEqual(expect.objectContaining({
      nationId: 101,
      allianceId: 1,
      cities: 16,
      avgInfraCents: 285000,
      freeOffensiveSlots: 4,
      freeDefensiveSlots: 3,
      maxOffensiveSlots: 5,
      policyOrdinal: 2,
      projectBits: 7,
      researchBits: 11,
      score: 1800,
      activityBp: 7200,
      activeOrdinal: 2,
      resetHourUtc: 10,
      resetHourUtcFallback: false,
      colorOrdinal: 6,
    }));
    expect(parsed.rows[0]?.unitsByMilitaryUnitOrdinal[2]).toBe(200);
    expect(parsed.rows[0]?.unitsByMilitaryUnitOrdinal[5]).toBe(3);
    expect(parsed.rows[0]?.unitsByMilitaryUnitOrdinal[6]).toBe(1);
    expect(parsed.rows[0]?.unitsByMilitaryUnitOrdinal[7]).toBe(10);
    expect(parsed.rows[0]?.unitCapsByMilitaryUnitOrdinal[7]).toBe(60);
    expect(parsed.rows[0]?.unitsBoughtTodayByMilitaryUnitOrdinal[0]).toBe(101900);
  });

  it("builds existing wars from the active-wars table output", () => {
    const table = {
      cells: [
        ["id", "att", "def"],
        [501, 101, 201, "Ordinary", "Active", 54],
      ],
    };

    expect(parseBlitzExistingWarsTable(table)).toEqual([{
      warId: 501,
      attackerNationId: 101,
      defenderNationId: 201,
      warTypeOrdinal: 1,
      warStatusOrdinal: 0,
      attackerMap: 0,
      defenderMap: 0,
      attackerResistance: 100,
      defenderResistance: 100,
      turnsLeft: 54,
    }]);
  });

  it("creates the initial table response without planner preview fields", () => {
    const base = createResponse();
    const response = createBlitzInitialTableResponse({
      attackerRows: [base.nations[0]!, base.nations[0]!, base.nations[1]!],
      defenderRows: [base.nations[2]!],
      existingWars: [{
        warId: 501,
        attackerNationId: 101,
        defenderNationId: 201,
        warTypeOrdinal: 1,
        warStatusOrdinal: 0,
        attackerMap: 0,
        defenderMap: 0,
        attackerResistance: 100,
        defenderResistance: 100,
        turnsLeft: 54,
      }],
      horizonTurns: 6,
    });

    expect(response.attackerNationIds).toEqual([101, 102]);
    expect(response.defenderNationIds).toEqual([201]);
    expect(response.nations.map((nation) => nation.nationId)).toEqual([101, 102, 201]);
    expect(response.existingWars).toHaveLength(1);
    expect(response.legalEdges).toEqual([]);
    expect(response.assignments).toEqual([]);
    expect(response.objective).toBeNull();
  });

  it("resets live slot usage when existing wars are excluded from the initial response", () => {
    const base = createResponse();
    const response = createBlitzInitialTableResponse({
      attackerRows: [{ ...base.nations[0]!, freeOffensiveSlots: 1, freeDefensiveSlots: 0, maxOffensiveSlots: 6 }],
      defenderRows: [{ ...base.nations[2]!, freeOffensiveSlots: 0, freeDefensiveSlots: 1, maxOffensiveSlots: 5 }],
      existingWars: [{
        warId: 501,
        attackerNationId: 101,
        defenderNationId: 999,
        warTypeOrdinal: 1,
        warStatusOrdinal: 0,
        attackerMap: 0,
        defenderMap: 0,
        attackerResistance: 100,
        defenderResistance: 100,
        turnsLeft: 54,
      }],
      includeExistingWars: false,
      horizonTurns: 6,
    });

    expect(response.existingWars).toEqual([]);
    expect(response.nations.find((nation) => nation.nationId === 101)).toEqual(expect.objectContaining({
      freeOffensiveSlots: 6,
      freeDefensiveSlots: 3,
    }));
    expect(response.nations.find((nation) => nation.nationId === 201)).toEqual(expect.objectContaining({
      freeOffensiveSlots: 5,
      freeDefensiveSlots: 3,
    }));
  });

  it("builds active-war lookup args for all selected nations, not only side-to-side wars", () => {
    expect(createBlitzExistingWarsInvolvingArgs("aa:1,aa:2", "~enemies")).toEqual({
      nations: "(aa:1,aa:2),(~enemies)",
      columns: ["{getwarid}", "{getattacker_id}", "{getdefender_id}", "{getwartype}", "{getstatus}", "{getturnsleft}"],
    });
  });
});

describe("blitz planner search params", () => {
  it("uses shared string-record helpers for attackers and defenders", () => {
    const next = writeBlitzPlannerSearchParamState(new URLSearchParams("x=1"), {
      attackers: "aa:1",
      defenders: "~enemies",
    });

    expect(next.toString()).toBe("x=1&attackers=aa%3A1&defenders=%7Eenemies");
    expect(parseBlitzPlannerSearchParamState(next)).toEqual({
      attackers: "aa:1",
      defenders: "~enemies",
    });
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

  it("normalizes run response slots when existing wars are excluded", () => {
    const response = createResponse();
    response.nations[0] = {
      ...response.nations[0]!,
      freeOffensiveSlots: 0,
      freeDefensiveSlots: 0,
      maxOffensiveSlots: 6,
    };
    response.existingWars = [{
      warId: 501,
      attackerNationId: 101,
      defenderNationId: 999,
      warTypeOrdinal: 1,
      warStatusOrdinal: 0,
      attackerMap: 0,
      defenderMap: 0,
      attackerResistance: 100,
      defenderResistance: 100,
      turnsLeft: 54,
    }];

    const state = blitzPlannerReducer({
      ...createInitialBlitzPlannerState(),
      includeExistingWars: false,
    }, {
      type: "apply-response",
      mode: "run",
      response,
    });

    expect(state.runResponse?.existingWars).toEqual([]);
    expect(state.runResponse?.nations.find((nation) => nation.nationId === 101)).toEqual(expect.objectContaining({
      freeOffensiveSlots: 6,
      freeDefensiveSlots: 3,
    }));
  });

  it("keeps run assignments as canonical planned wars only on explicit action", () => {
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

    const retained = blitzPlannerReducer(withRun, { type: "keep-run-assignments" });
    const request = buildBlitzPlanRequest(retained, "run");

    expect(retained.activeResultMode).toBe("preview");
    expect(request.plannedWars).toEqual([
      { declarerNationId: 101, targetNationId: 201, warTypeOrdinal: 2, userPinned: true },
      { declarerNationId: 102, targetNationId: 201, warTypeOrdinal: 1, userPinned: false },
      { declarerNationId: 101, targetNationId: 202, warTypeOrdinal: 1, userPinned: false },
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
    expect(draft.runResponse?.assignments).toHaveLength(3);
  });

  it("clears only manual wars declared by the selected side ids", () => {
    const state = {
      ...createInitialBlitzPlannerState(),
      manualWars: [
        { id: "a", declarerNationId: "101", targetNationId: "201", warTypeOrdinal: 1, userPinned: true },
        { id: "b", declarerNationId: "201", targetNationId: "101", warTypeOrdinal: 1, userPinned: true },
        { id: "c", declarerNationId: "102", targetNationId: "202", warTypeOrdinal: 1, userPinned: true },
      ],
    };

    const cleared = blitzPlannerReducer(state, {
      type: "clear-manual-wars-by-declarers",
      nationIds: [101, 102],
    });

    expect(cleared.manualWars).toEqual([
      { id: "b", declarerNationId: "201", targetNationId: "101", warTypeOrdinal: 1, userPinned: true },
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
    const withPreview = blitzPlannerReducer(createInitialBlitzPlannerState(), {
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
    const withCaps = blitzPlannerReducer(withInfra, {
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
    expect(cleared.nationEditsById[101]?.unitCounts[0]).toBe("240000");
    expect(withInitialBuy.nationEditsById[201]?.unitsBoughtToday[2]).toBe("17");
    expect(cleared.nationEditsById[201]).toBeUndefined();
  });

  it("stores exact project and research replacement diffs against the base row", () => {
    const response = createResponse();
    response.nations[0] = {
      ...response.nations[0]!,
      projectBits: 3,
      researchBits: 1,
    };
    const withPreview = blitzPlannerReducer(createInitialBlitzPlannerState(), {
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
      type: "replace-nation-bit-field-bulk",
      nationIds: [101],
      field: "researchBits",
      value: parseResearchBitsInput("{ground_efficiency=2}"),
    });

    expect(withResearch.nationEditsById[101]).toEqual(expect.objectContaining({
      projectBitsSet: 0,
      projectBitsClear: 1,
      researchBitsSet: parseResearchBitsInput("{ground_efficiency=2}"),
      researchBitsClear: 1,
    }));
  });

  it("expands MMR bulk edits into exact unit and buy overrides", () => {
    const withPreview = blitzPlannerReducer(createInitialBlitzPlannerState(), {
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
});

describe("legal manual war helpers", () => {
  it("derives declarers and targets from legal preview edges only", () => {
    const response = createResponse();
    response.legalEdges = [
      { declarerNationId: 101, targetNationId: 201, legal: true, blockedReasonOrdinals: [] },
      { declarerNationId: 101, targetNationId: 202, legal: true, blockedReasonOrdinals: [] },
      { declarerNationId: 102, targetNationId: 201, legal: false, blockedReasonOrdinals: [1] },
      { declarerNationId: 102, targetNationId: 202, legal: true, blockedReasonOrdinals: [] },
      { declarerNationId: 101, targetNationId: 201, legal: true, blockedReasonOrdinals: [] },
    ];

    expect(getLegalManualWarDeclarerIds(response.legalEdges)).toEqual([101, 102]);
    expect(getLegalManualWarTargetIds(response.legalEdges, "101")).toEqual([201, 202]);
    expect(getLegalManualWarTargetIds(response.legalEdges, 102)).toEqual([202]);
    expect(getLegalManualWarTargetIds(response.legalEdges, "")).toEqual([]);
  });
});

describe("getMatchingBlitzNationIds", () => {
  it("matches current rows by id, nation label, alliance label, and wildcard", () => {
    const response = createResponse();
    const lookup = new Map([
      [101, { nationId: 101, nationName: "Alpha", allianceId: 1, allianceName: "A1", scoreText: "", inactiveText: "", loginChanceText: "", weeklyActivityText: "" }],
      [201, { nationId: 201, nationName: "Target One", allianceId: 2, allianceName: "Enemy A", scoreText: "", inactiveText: "", loginChanceText: "", weeklyActivityText: "" }],
    ]);

    expect(getMatchingBlitzNationIds("alpha, Enemy A", response.nations, lookup)).toEqual([101, 201]);
    expect(getMatchingBlitzNationIds("202", response.nations, lookup)).toEqual([202]);
    expect(getMatchingBlitzNationIds("*", response.nations, lookup)).toEqual([101, 102, 201, 202]);
  });
});

describe("buildBlitzSheetTsv", () => {
  it("emits defender-row output with sorted defenders and attacker cells", () => {
    const response = createResponse();
    const lookup = new Map([
      [101, { nationId: 101, nationName: "Alpha", allianceId: 1, allianceName: "A1", scoreText: "1800", inactiveText: "1h", loginChanceText: "0.61", weeklyActivityText: "0.72" }],
      [102, { nationId: 102, nationName: "Bravo", allianceId: 1, allianceName: "A1", scoreText: "1700", inactiveText: "2h", loginChanceText: "0.58", weeklyActivityText: "0.69" }],
      [201, { nationId: 201, nationName: "Target One", allianceId: 2, allianceName: "Enemy A", scoreText: "1900", inactiveText: "45m", loginChanceText: "0.65", weeklyActivityText: "0.74" }],
      [202, { nationId: 202, nationName: "Target Two", allianceId: 3, allianceName: "Enemy B", scoreText: "1500", inactiveText: "4h", loginChanceText: "0.47", weeklyActivityText: "0.51" }],
    ]);

    const tsv = buildBlitzSheetTsv(response, lookup);
    const rows = tsv.split("\n");

    expect(rows[0]).toBe("alliance\tnation\tcities\tinfra\tsoldiers\ttanks\tplanes\tships\tspies\tscore\tbeige\tinactive\tlogin_chance\tweekly_activity\tatt1\tatt2\tatt3");
    expect(rows[1]).toContain("Target One");
    expect(rows[1]).toContain("Bravo");
    expect(rows[1]).toContain("Alpha");
    expect(rows[1]).toContain("|type:Attrition");
    expect(rows[2]).toContain("Target Two");
  });

  it("escapes formulas, preserves empty attacker cells, and caps each defender at three attackers", () => {
    const response = createResponse();
    response.nations.push({
      ...response.nations[0]!,
      nationId: 103,
      cities: 15,
    });
    response.nations.push({
      ...response.nations[0]!,
      nationId: 104,
      cities: 13,
    });
    response.assignments = [
      { declarerNationId: 101, targetNationId: 201, warTypeOrdinal: 1, sourceOrdinal: 1 },
      { declarerNationId: 102, targetNationId: 201, warTypeOrdinal: 1, sourceOrdinal: 1 },
      { declarerNationId: 103, targetNationId: 201, warTypeOrdinal: 1, sourceOrdinal: 1 },
      { declarerNationId: 104, targetNationId: 201, warTypeOrdinal: 1, sourceOrdinal: 1 },
      { declarerNationId: 101, targetNationId: 202, warTypeOrdinal: 1, sourceOrdinal: 1 },
    ];
    const lookup = new Map([
      [101, { nationId: 101, nationName: "Alpha", allianceId: 1, allianceName: "A1", scoreText: "1800", inactiveText: "1h", loginChanceText: "0.61", weeklyActivityText: "0.72" }],
      [102, { nationId: 102, nationName: "Bravo", allianceId: 1, allianceName: "A1", scoreText: "1700", inactiveText: "2h", loginChanceText: "0.58", weeklyActivityText: "0.69" }],
      [103, { nationId: 103, nationName: "Quote \"Name\"", allianceId: 1, allianceName: "A1", scoreText: "1650", inactiveText: "3h", loginChanceText: "0.57", weeklyActivityText: "0.68" }],
      [104, { nationId: 104, nationName: "Fourth", allianceId: 1, allianceName: "A1", scoreText: "1600", inactiveText: "4h", loginChanceText: "0.56", weeklyActivityText: "0.67" }],
      [201, { nationId: 201, nationName: "Target \"One\"", allianceId: 2, allianceName: "Enemy \"A\"", scoreText: "1900", inactiveText: "45m", loginChanceText: "0.65", weeklyActivityText: "0.74" }],
      [202, { nationId: 202, nationName: "Target Two", allianceId: 3, allianceName: "Enemy B", scoreText: "1500", inactiveText: "4h", loginChanceText: "0.47", weeklyActivityText: "0.51" }],
    ]);

    const rows = buildBlitzSheetTsv(response, lookup).split("\n");
    const firstDefenderCells = rows[1]!.split("\t");
    const secondDefenderCells = rows[2]!.split("\t");

    expect(firstDefenderCells[0]).toContain('Enemy ""A""');
    expect(firstDefenderCells[1]).toContain('Target ""One""');
    expect(firstDefenderCells.slice(14)).toHaveLength(3);
    expect(firstDefenderCells[15]).toContain('Quote ""Name""');
    expect(firstDefenderCells.join("\t")).not.toContain("Fourth");
    expect(secondDefenderCells.slice(14)).toEqual([
      '=HYPERLINK("https://politicsandwar.com/nation/id=101","Alpha")',
      "",
      "",
    ]);
  });
});

describe("buildReplayFrameViews", () => {
  it("expands relative replay frames from the changed-only delta stream and removes concluded wars", () => {
    const response = createResponse();
    response.trace = {
      initialFrame: {
        currentTurn: 120,
        nations: [
          { nationId: 101, unitsByMilitaryUnitOrdinal: [10000], cityInfra: [1500], score: 2000, beigeTurns: 0, resources: [10] },
        ],
        wars: [
          {
            declarerNationId: 101,
            targetNationId: 201,
            warTypeOrdinal: 1,
            startTurn: 120,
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
          },
        ],
      },
      deltas: [
        {
          turn: 121,
          nations: [
            { nationId: 101, unitsByMilitaryUnitOrdinal: [9800], cityInfra: [1490], score: 1985, beigeTurns: 0, resources: [8] },
          ],
          wars: [
            {
              declarerNationId: 102,
              targetNationId: 202,
              warTypeOrdinal: 2,
              startTurn: 121,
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
            },
          ],
          declaredWars: [
            { declarerNationId: 102, targetNationId: 202, warTypeOrdinal: 2, startTurn: 121 },
          ],
          concludedWars: [
            { declarerNationId: 101, targetNationId: 201, endStatusOrdinal: 3 },
          ],
        },
      ],
      warnings: [],
    };

    const frames = buildReplayFrameViews(response.trace);

    expect(frames).toHaveLength(2);
    expect(frames[0]?.currentTurn).toBe(0);
    expect(frames[0]?.absoluteTurn).toBe(120);
    expect(frames[1]?.currentTurn).toBe(1);
    expect(frames[1]?.absoluteTurn).toBe(121);
    expect(frames[1]?.nations[0]?.unitsByMilitaryUnitOrdinal[0]).toBe(9800);
    expect(frames[1]?.wars).toEqual([
      expect.objectContaining({ declarerNationId: 102, targetNationId: 202 }),
    ]);
    expect(frames[1]?.declaredWarCount).toBe(1);
    expect(frames[1]?.concludedWarCount).toBe(1);
    expect(frames[1]?.deltaDeclaredWars).toEqual([
      expect.objectContaining({ declarerNationId: 102, targetNationId: 202 }),
    ]);
    expect(frames[1]?.deltaConcludedWars).toEqual([
      expect.objectContaining({ declarerNationId: 101, targetNationId: 201 }),
    ]);
  });
});

