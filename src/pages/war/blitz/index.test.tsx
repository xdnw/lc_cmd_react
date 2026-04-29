import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { BlitzPlanResponse } from "./blitzApi";
import BlitzPlannerPage from "./index";

const showDialogMock = vi.fn();
const resultTablesMock = vi.hoisted(() => ({
  props: null as { nationEditsById: Record<number, {
    forceActive?: string;
    clearBeige?: boolean;
    clearVacationMode?: boolean;
    avgInfraCents?: string;
  }> } | null,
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

vi.mock("./BlitzControlBands", () => ({
  BlitzBulkOverrideBand: () => null,
  BlitzExecuteBand: () => null,
  BlitzPlanRunSettingsBand: () => null,
  BlitzSelectRowsBand: () => null,
  BlitzTraceSlider: () => null,
}));

vi.mock("./BlitzResultTables", () => ({
  BlitzResultTables: (props: typeof resultTablesMock.props) => {
    resultTablesMock.props = props;
    return <div>Mock Results</div>;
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
    localLegalEdges: {
      legalOffensiveByDeclarer: new Map(),
      legalDefensiveByTarget: new Map(),
    },
    legalOpponentIdsByNationId: new Map(),
  }),
}));

vi.mock("./useBlitzRowHover", () => ({
  useBlitzRowHover: () => undefined,
}));

function createPreviewResponse(overrides?: Partial<BlitzPlanResponse>): BlitzPlanResponse {
  return {
    currentTurn: 120,
    horizonTurns: 6,
    attackerNationIds: [101],
    defenderNationIds: [201],
    nations: [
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
      },
    ],
    existingWars: [],
    pairLockouts: [],
    outsiderNations: [],
    legalEdges: [],
    assignments: [],
    warnings: [],
    diagnostics: [],
    objective: null,
    rules: {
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
    },
    trace: null,
    ...overrides,
  } as BlitzPlanResponse;
}

function renderPage(response: BlitzPlanResponse, initialEntry = "/war/blitz") {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });
  vi.spyOn(queryClient, "fetchQuery").mockResolvedValue({ data: response } as never);

  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <BlitzPlannerPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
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