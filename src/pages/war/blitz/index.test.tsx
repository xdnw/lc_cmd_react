import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { BlitzMilitaryRules, BlitzPlanResponse } from "./blitzApi";
import { createCompactResponse, packCombatState, packFlags } from "./blitzTestUtils";
import BlitzPlannerPage from "./index";
import type { BlitzResultTablesProps } from "./BlitzResultTables";

const showDialogMock = vi.fn();
const resultTablesMock = vi.hoisted(() => ({
  props: null as BlitzResultTablesProps | null,
}));

vi.mock("@/components/layout/DialogContext", () => ({
  useDialog: () => ({ showDialog: showDialogMock }),
}));

vi.mock("@/components/cmd/ArgInput", () => ({
  default: function MockArgInput({ argName, initialValue }: { argName: string; initialValue: string; setOutputValue: (key: string, value: string) => void }) {
    return (
      <input
        aria-label={argName}
        defaultValue={initialValue}
      />
    );
  },
}));

vi.mock("./blitzNationMath", () => ({
  applyBlitzNationEdit: (nation: unknown) => nation,
  computeBlitzNationScore: () => 0,
  parseProjectBitsInput: () => 0,
  parseResearchBitsInput: () => 0,
}));

vi.mock("@/pages/graphs/SimpleChart", () => ({
  ThemedChart: ({ graph, selectedPoint, onPointSelect }: { graph: {title: string}; selectedPoint: number; onPointSelect: (frame: number) => void }) => (
    <button onClick={() => onPointSelect(0)}>Plot: {graph.title}, frame {selectedPoint}</button>
  ),
}));

vi.mock("./BlitzControlBands", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./BlitzControlBands")>();
  return {
  BlitzBulkOverrideBand: () => null,
  BlitzExecuteBand: ({ onRunPlanner, onSimulatePlan, historyControl, onDiscardRun, discardedRun }: { onRunPlanner: () => void; onSimulatePlan: () => void; historyControl?: React.ReactNode; onDiscardRun?: () => void; discardedRun?: boolean }) => (
    <><button onClick={onRunPlanner}>Optimize</button><button onClick={onSimulatePlan}>Simulate plan</button>{historyControl}<button onClick={onDiscardRun}>Discard result</button>{discardedRun && <span>Discarded</span>}</>
  ),
  BlitzPlanRunSettingsBand: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
  BlitzSelectRowsBand: () => null,
  BlitzTraceSlider: actual.BlitzTraceSlider,
  };
});

vi.mock("./BlitzResultTables", () => ({
  BlitzResultTables: (props: BlitzResultTablesProps) => {
    resultTablesMock.props = props;
    return <div>Mock Results{props.traceByNationId.size > 0 && <button onClick={() => props.onReplayFocus({kind: "nation", id: 101, label: "Alpha", nationIds: [101]})}>Inspect actions for Alpha</button>}</div>;
  },
}));

vi.mock("./BlitzCopyTsvDialog", () => ({
  BlitzCopyTsvDialog: () => null,
}));

vi.mock("./BlitzNationTable", async () => {
  const ReactModule = await import("react");
  return {
    BlitzRulesContext: ReactModule.createContext(null),
    passthroughEffectiveNation: (nation: unknown) => nation,
  };
});

vi.mock("./useBlitzDerivedData", () => ({
  useBlitzDerivedData: () => ({
    assignments: [],
    existingWars: [],
    warFacts: [],
    warFactsByNationId: new Map(),
    fightingOpponentIdsByNationId: new Map(),
    legality: { countsByNationId: new Map(), isLegal: () => false, reasons: () => undefined },
  }),
}));

vi.mock("./useBlitzRowHover", () => ({
  useBlitzRowHover: () => undefined,
}));

const MOCK_RULES: BlitzMilitaryRules = {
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
  propagandaDailyBuyMultiplier: 1,
  missileLaunchPadDailyBuy: 0,
  spaceProgramDailyBuy: 0,
  nuclearResearchDailyBuy: 0,
  nuclearLaunchDailyBuy: 0,
  spyBaseDailyBuy: 0,
  spyIntelligenceAgencyDailyBuyBonus: 0,
  spySatelliteDailyBuyBonus: 0,
  spyBaseUnitCap: 0,
  spyIntelligenceAgencyUnitCap: 0,
  researchScoreByOrdinal: [],
  projectScore: 0,
  unitScoreByOrdinal: [],
  unitScoreCappedAt50ByOrdinal: [],
  unitBaseCostByOrdinal: [],
};

function createPreviewResponse(overrides?: Partial<BlitzPlanResponse>): BlitzPlanResponse {
  const response = createCompactResponse({
    currentTurn: 120,
    horizonTurns: 6,
    rows: [
      {
        nationId: 101,
        nationName: "Alpha",
        allianceId: 1,
        allianceName: "A1",
        cities: 10,
        unitsByMilitaryUnitOrdinal: [],
        unitCapsByMilitaryUnitOrdinal: [],
        unitsBoughtTodayByMilitaryUnitOrdinal: [],
        avgInfraCents: 100000,
        beigeTurns: 0,
        vmTurns: 0,
        inactiveMinutes: 0,
        activityBp: 0,
        loginDayChangeBp: 0,
        weeklyActivityBp: 0,
        freeOffensiveSlots: 5,
        freeDefensiveSlots: 3,
        maxOffensiveSlots: 5,
        policyOrdinal: 0,
        projectBits: 0,
        researchBits: 0,
        activeOrdinal: 0,
        resetHourUtc: 0,
        resetHourUtcFallback: false,
        colorOrdinal: 0,
        sideOrdinal: 0,
      },
      {
        nationId: 201,
        nationName: "Target",
        allianceId: 2,
        allianceName: "B1",
        cities: 10,
        unitsByMilitaryUnitOrdinal: [],
        unitCapsByMilitaryUnitOrdinal: [],
        unitsBoughtTodayByMilitaryUnitOrdinal: [],
        avgInfraCents: 100000,
        beigeTurns: 0,
        vmTurns: 0,
        inactiveMinutes: 0,
        activityBp: 0,
        loginDayChangeBp: 0,
        weeklyActivityBp: 0,
        freeOffensiveSlots: 5,
        freeDefensiveSlots: 3,
        maxOffensiveSlots: 5,
        policyOrdinal: 0,
        projectBits: 0,
        researchBits: 0,
        activeOrdinal: 0,
        resetHourUtc: 0,
        resetHourUtcFallback: false,
        colorOrdinal: 0,
        sideOrdinal: 1,
      },
    ],
    objective: null,
    trace: null,
  });
  return { ...response, ...overrides };
}

function renderPage(response: BlitzPlanResponse, initialEntry = "/war/blitz", runResponse?: BlitzPlanResponse) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });
  const fetchQuery = vi.spyOn(queryClient, "fetchQuery")
    .mockResolvedValueOnce({ data: MOCK_RULES } as never)
    .mockResolvedValueOnce({ data: response } as never)
    .mockResolvedValue({ data: runResponse ?? response } as never);

  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <BlitzPlannerPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return fetchQuery;
}

describe("BlitzPlannerPage Stage 1", () => {
  beforeEach(() => {
    showDialogMock.mockReset();
    resultTablesMock.props = null;
  });

  it("surfaces backend overlap errors without rendering tables", async () => {
    const queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
      },
    });
    vi.spyOn(queryClient, "fetchQuery").mockRejectedValue(new Error("Nations cannot be on both blitz sides: Alpha (#101)"));

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={["/war/blitz"]}>
          <BlitzPlannerPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: /Build tables/i }));

    await waitFor(() => {
      expect(screen.getByText(/nations cannot be on both blitz sides/i)).toBeTruthy();
    });

    expect(screen.queryByText("Mock Results")).toBeNull();
  });

  it("renders tables when preview populations are disjoint", async () => {
    renderPage(createPreviewResponse());

    fireEvent.click(screen.getByRole("button", { name: /Build tables/i }));

    await waitFor(() => {
      expect(screen.getByText("Mock Results")).toBeTruthy();
    });

    expect(screen.queryByText(/same nation resolves on both sides/i)).toBeNull();
  });

  it("can simulate an empty opening from normal entry without optimizing or requiring manual declarations", async () => {
    const preview = createPreviewResponse();
    const response = createPreviewResponse({
      objective: { scoreMean: 0, scoreP10: 0, scoreP50: 0, scoreP90: 0, sampleCount: 1 },
      trace: {
        startTurn: 120, turnMetaLanes: new Array(12).fill(0),
        changedNationIndexes: [], changedNationMasks: [], changedNationLanes: [],
        changedWarIndexes: [], changedWarMasks: [], changedWarLanes: [],
        declaredWarPairs: [], declaredWarLanes: [], concludedWarLanes: [],
        summaryScalarLanes: [], summaryWarTypeCounts: [], summaryAttackOutcomeCounts: [],
        summaryUnitLossCounts: [], summaryInfraLossCents: [],
      },
    });
    const fetch = renderPage(preview, "/war/blitz", response);
    fireEvent.click(screen.getByRole("button", { name: /Build tables/i }));
    await screen.findByRole("button", { name: "Simulate plan" });
    fireEvent.click(screen.getByRole("button", { name: "Simulate plan" }));
    await screen.findByRole("region", {name: "Replay navigation"});
    const queryKey = fetch.mock.calls[2][0].queryKey as [string, { request: string }];
    expect(JSON.parse(queryKey[1].request)).toMatchObject({
      attackers: "101", defenders: "201", plannedWars: [], runAssignment: false, captureTrace: true,
    });
  });

  it("shows ordered same-turn actions and the attacker commitment from a simulated response", async () => {
    const before = packCombatState(6, 6, 100, 100);
    const after = packCombatState(3, 6, 100, 0);
    const initialFlags = packFlags(1, 0, 0, 0, 0);
    const hitFlags = packFlags(1, 0, 1, 0, 0);
    const finalFlags = packFlags(1, 2, 1, 0, 0);
    const eventLanes = [
      0, 0,
      1 | (4 << 9) | (1 << 15), 0, after, hitFlags, 2200, 1, 1, 7, 25,
      2, 0,
    ];
    const repeatEvents = [0, 1];
    const response = createPreviewResponse({
      objective: { scoreMean: 1, scoreP10: 1, scoreP50: 1, scoreP90: 1, sampleCount: 1 },
      trace: {
        startTurn: 120, turnMetaLanes: Array.from({length: 14}, (_, i) => i === 0
          ? new Array(12).fill(0) : [0, 0, 1, 2, 2, 3, 2, 0, 0, 0, 0, 0]).flat(),
        changedNationIndexes: [], changedNationMasks: [], changedNationLanes: [],
        changedWarIndexes: [0], changedWarMasks: [3], changedWarLanes: [after, finalFlags],
        declaredWarPairs: [0, 1, 0, 1], declaredWarLanes: [120, before, initialFlags, 133, before, initialFlags], concludedWarLanes: [0, 2],
        summaryScalarLanes: [], summaryWarTypeCounts: [], summaryAttackOutcomeCounts: [],
        summaryUnitLossCounts: [], summaryInfraLossCents: [],
        eventTurnOffsets: [0, ...Array(13).fill(eventLanes.length), eventLanes.length + repeatEvents.length],
        eventLanes: [...eventLanes, ...repeatEvents],
      },
    });
    renderPage(createPreviewResponse(), "/war/blitz", response);
    fireEvent.click(screen.getByRole("button", { name: /Build tables/i }));
    fireEvent.click(await screen.findByRole("button", { name: "Simulate plan" }));
    fireEvent.click(await screen.findByRole("button", { name: "Next replay turn" }));
    const rosterPanel = await screen.findByRole("tabpanel", {name: "Nations"});
    expect(screen.queryByRole("region", {name: "Actions this turn"})).toBeNull();
    expect(resultTablesMock.props?.traceByNationId.has(101)).toBe(true);
    fireEvent.click(screen.getByRole("button", {name: "Inspect actions for Alpha"}));
    await screen.findByRole("region", {name: "Focused replay state"});
    expect(screen.getByRole("tab", {name: /Turn actions/}).getAttribute("aria-selected")).toBe("true");
    expect(rosterPanel.hidden).toBe(true);
    await screen.findByRole("button", { name: /Ground · infantry; filter actions in this war/i });
    const region = screen.getByRole("region", { name: "Actions this turn" });
    expect(region.querySelectorAll("tbody tr")).toHaveLength(3);
    expect(region.querySelector("[title=\"7 soldiers\"]")).toBeTruthy();
    expect(region.querySelector("[title=\"25 soldiers\"]")).toBeTruthy();
    expect(screen.getByText("22")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Ground · infantry; filter actions in this war/i }));
    expect(screen.getByRole("button", { name: "All actions" })).toBeTruthy();
    const focusedState = screen.getByRole("region", { name: "Focused replay state" });
    expect(focusedState.textContent).toContain("100 · 3");
    expect(focusedState.textContent).toContain("0 · 6");
    expect(focusedState.textContent).toContain("Alpha");
    expect(focusedState.textContent).toContain("Target");
    fireEvent.change(screen.getByRole("textbox", { name: "Filter actions by nation" }), { target: { value: "unknown nation" } });
    expect(await screen.findByText("No matching actions.")).toBeTruthy();
    // The focused war instance ends at opening. A repeated pair isn't the same war.
    fireEvent.change(screen.getByRole("combobox", { name: "Replay step mode" }), {target: {value: "action"}});
    expect((screen.getByRole("button", {name:"Next action turn"}) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "All actions" }));
    fireEvent.click(screen.getByRole("button", {name:"Next action turn"}));
    await waitFor(() => expect(screen.getByRole("slider").getAttribute("aria-valuetext")).toBe("Turn 13"));
    fireEvent.click(screen.getByRole("button", {name:"Previous action turn"}));
    await waitFor(() => expect(screen.getByRole("slider").getAttribute("aria-valuetext")).toBe("Opening"));
    fireEvent.click(screen.getByRole("tab", {name: "Nations"}));
    await waitFor(() => expect(rosterPanel.hidden).toBe(false));
    expect(screen.getByRole("tabpanel", {name: "Nations"})).toBe(rosterPanel);
    expect(screen.queryByRole("region", {name: "Actions this turn"})).toBeNull();
    fireEvent.click(screen.getByRole("button", {name: "Inspect actions for Alpha"}));
    expect(await screen.findByRole("region", {name: "Focused replay state"})).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", {name: "Nations"}));
    fireEvent.click(screen.getByRole("tab", {name: /Turn actions/}));
    expect(screen.queryByRole("region", {name: "Focused replay state"})).toBeNull();
    expect(await screen.findByRole("region", {name: "Actions this turn"})).toBeTruthy();
    fireEvent.change(screen.getByRole("combobox", { name: "Campaign trend metric" }), {target: {value: "ground"}});
    const chart = screen.getByRole("button", {name: "Plot: Ground control (opposing wars), frame 1"});
    fireEvent.click(chart);
    await waitFor(() => expect(screen.queryByRole("region", {name: "Campaign trend"})).toBeNull());
  });

  it("retains two accepted runs and restores the earlier result without a server call", async () => {
    const first = createPreviewResponse({ objective: { scoreMean: 10, scoreP10: 10, scoreP50: 10, scoreP90: 10, sampleCount: 1 } });
    const second = createPreviewResponse({ objective: { scoreMean: 20, scoreP10: 20, scoreP50: 20, scoreP90: 20, sampleCount: 1 } });
    const fetch = renderPage(createPreviewResponse(), "/war/blitz", first);
    fireEvent.click(screen.getByRole("button", { name: /Build tables/i }));
    fireEvent.click(await screen.findByRole("button", { name: "Optimize" }));
    await screen.findByRole("button", { name: "Run results" });
    fetch.mockResolvedValueOnce({ data: second } as never);
    fireEvent.click(screen.getByRole("button", { name: "Optimize" }));
    fireEvent.click(await screen.findByRole("button", { name: "Compare runs" }));
    expect(screen.getByText(/Previous run #1/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Restore run #1" }));
    fireEvent.click(screen.getByRole("button", { name: "Restore draft" }));
    fireEvent.click(screen.getByRole("button", { name: "Compare runs" }));
    expect(screen.getByText(/Previous run #1 · Loaded/)).toBeTruthy();
    expect(fetch.mock.calls).toHaveLength(4);
  });

  it("compares ending nation outcomes from two captured replays using the same nation identity", async () => {
    const trace = {
      startTurn: 120, turnMetaLanes: new Array(12).fill(0),
      changedNationIndexes: [0], changedNationMasks: [1], changedNationLanes: [90000],
      changedWarIndexes: [], changedWarMasks: [], changedWarLanes: [],
      declaredWarPairs: [], declaredWarLanes: [], concludedWarLanes: [],
      summaryScalarLanes: [], summaryWarTypeCounts: [], summaryAttackOutcomeCounts: [],
      summaryUnitLossCounts: [], summaryInfraLossCents: [],
    };
    const objective = { scoreMean: 1, scoreP10: 1, scoreP50: 1, scoreP90: 1, sampleCount: 1 };
    const first=createPreviewResponse({objective,trace});
    const next=createPreviewResponse({objective,trace:{...trace,changedNationLanes:[80000]}});
    const fetch = renderPage(createPreviewResponse(), "/war/blitz", first);
    fireEvent.click(screen.getByRole("button", {name:"Build tables"}));
    fireEvent.click(await screen.findByRole("button", {name:"Simulate plan"}));
    await screen.findByRole("region",{name:"Replay navigation"});
    fetch.mockResolvedValueOnce({data:next} as never);
    fireEvent.click(screen.getByRole("button", {name:"Simulate plan"}));
    fireEvent.click(await screen.findByRole("button",{name:"Compare runs"}));
    fireEvent.click(screen.getByRole("tab",{name:"Nation outcomes"}));
    const region=await screen.findByRole("region",{name:"Nation outcome comparison"});
    fireEvent.change(screen.getByRole("combobox",{name:"Compare remaining military or infra"}),{target:{value:"infra"}});
    await waitFor(()=>{expect(region.textContent).toContain("Alpha");expect(region.textContent).toContain("900");expect(region.textContent).toContain("800");expect(region.textContent).toContain("-100");});
    fireEvent.change(screen.getByRole("combobox",{name:"Compare nations from side"}),{target:{value:"1"}});
    await waitFor(()=>{expect(region.textContent).toContain("Target");expect(region.textContent).not.toContain("Alpha");});
    expect(fetch.mock.calls).toHaveLength(4);
  });

  it("ignores a discarded run when its server response arrives", async () => {
    const response = createPreviewResponse();
    const fetch = renderPage(response);
    fireEvent.click(screen.getByRole("button", { name: /Build tables/i }));
    await screen.findByRole("button", { name: "Optimize" });
    let complete!: (value: never) => void;
    fetch.mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }));
    fireEvent.click(screen.getByRole("button", { name: "Optimize" }));
    fireEvent.click(screen.getByRole("button", { name: "Discard result" }));
    expect(screen.getByText("Discarded")).toBeTruthy();
    complete({ data: response } as never);
    await waitFor(() => expect(screen.queryByText("Discarded")).toBeNull());
    expect(screen.queryByRole("button", { name: "Run results" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Optimize" }));
    await screen.findByRole("button", { name: "Run results" });
    expect(fetch.mock.calls).toHaveLength(4);
  });

  it("applies route override presets to resolved rows after tables build", async () => {
    renderPage(
      createPreviewResponse(),
      "/war/blitz?forceActive=true&clearBeige=true&clearVM=true&avgInfra=2500",
    );

    fireEvent.click(screen.getByRole("button", { name: /Build tables/i }));

    await waitFor(() => {
      expect(resultTablesMock.props?.nationEditsById[101]).toEqual(expect.objectContaining({
        forceActive: "TRUE",
        clearBeige: true,
        clearVacationMode: true,
        avgInfraCents: "250000",
      }));
    });
    expect(resultTablesMock.props?.nationEditsById[201]).toEqual(expect.objectContaining({
      forceActive: "TRUE",
      clearBeige: true,
      clearVacationMode: true,
      avgInfraCents: "250000",
    }));
  });
});
