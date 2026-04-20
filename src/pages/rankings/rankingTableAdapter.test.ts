import { describe, expect, it } from "vitest";

import type { RankingResult } from "@/lib/apitypes";

import {
  adaptRankingToPreparedTable,
  serializeRankingSelection,
} from "./rankingTableAdapter";
import type { RankingHydrationLookup } from "./rankingHydration";

function createEmptyHydration(): RankingHydrationLookup {
  return {
    nationNamesById: new Map<number, string>(),
    allianceNamesByNationId: new Map<number, string>(),
    allianceNamesById: new Map<number, string>(),
  };
}

function createBaseResult(overrides?: Partial<RankingResult>): RankingResult {
  return {
    kind: "NATION_ATTRIBUTE",
    keyType: "NATION",
    keyIds: [1, 2],
    valueColumns: [
      {
        kind: "PRIMARY",
        format: "NUMBER",
        values: [10, 20],
      },
    ],
    sectionRanges: [
      {
        kind: "NATIONS",
        rowOffset: 0,
        rowCount: 2,
      },
    ],
    highlightedIds: [2],
    asOfMs: 1,
    ...overrides,
  };
}

describe("adaptRankingToPreparedTable", () => {
  it("adapts single-key single-value rankings", () => {
    const hydration = createEmptyHydration();
    hydration.nationNamesById.set(1, "Nation One");
    hydration.nationNamesById.set(2, "Nation Two");
    hydration.allianceNamesByNationId.set(1, "Alpha");
    hydration.allianceNamesByNationId.set(2, "Beta");

    const adapted = adaptRankingToPreparedTable(createBaseResult(), hydration, { endpointLabel: "Nation Attribute Ranking" });
    expect(adapted.ok).toBe(true);
    if (!adapted.ok) {
      return;
    }

    expect(adapted.value.columnsInfo.map((column) => column.title)).toEqual([
      "Nation",
      "Alliance",
      "Nation Attribute Ranking",
    ]);
    expect(adapted.value.rows).toHaveLength(2);
    expect(adapted.value.rows[0][0]).toBe("Nation One");
    expect(adapted.value.rows[0][1]).toBe("Alpha");
    expect(adapted.value.rows[0][2]).toBe(10);
    expect(adapted.value.sourceSelection?.value).toBe("1,2");
  });

  it("keeps multi-value rankings as separate columns", () => {
    const adapted = adaptRankingToPreparedTable(createBaseResult({
      valueColumns: [
        { kind: "PRIMARY", format: "NUMBER", values: [10, 20] },
        { kind: "AMOUNT", format: "COUNT", values: [3, 4] },
        { kind: "PRICE_PER_UNIT", format: "MONEY", values: [5, 6] },
      ],
    }), createEmptyHydration(), { endpointLabel: "Trade Ranking" });

    expect(adapted.ok).toBe(true);
    if (!adapted.ok) {
      return;
    }

    expect(adapted.value.columnsInfo.map((column) => column.title)).toEqual([
      "Nation",
      "Trade Ranking",
      "Amount",
      "Price Per Unit",
    ]);
  });

  it("adds a section column for multi-section rankings", () => {
    const adapted = adaptRankingToPreparedTable(createBaseResult({
      sectionRanges: [
        { kind: "VICTORIES", rowOffset: 0, rowCount: 1 },
        { kind: "LOSSES", rowOffset: 1, rowCount: 1 },
      ],
    }), createEmptyHydration());

    expect(adapted.ok).toBe(true);
    if (!adapted.ok) {
      return;
    }

    expect(adapted.value.columnsInfo.map((column) => column.title)).toEqual([
      "Nation",
      "Section",
      "Nation Attribute",
    ]);
    expect(adapted.value.rows[0][1]).toBe("Victories");
    expect(adapted.value.rows[1][1]).toBe("Losses");
  });

  it("intersects highlighted IDs with known row IDs", () => {
    const adapted = adaptRankingToPreparedTable(createBaseResult({ highlightedIds: [2, 999] }), createEmptyHydration());
    expect(adapted.ok).toBe(true);
    if (!adapted.ok) {
      return;
    }

    expect(Array.from(adapted.value.highlightedIds).sort((left, right) => left - right)).toEqual([2]);
  });

  it("returns an invalid state when value column lengths are mismatched", () => {
    const adapted = adaptRankingToPreparedTable(createBaseResult({
      valueColumns: [
        { kind: "PRIMARY", format: "NUMBER", values: [1] },
      ],
    }), createEmptyHydration());

    expect(adapted.ok).toBe(false);
    if (adapted.ok) {
      return;
    }

    expect(adapted.message).toContain("value column");
  });

  it("returns an invalid state when key IDs are invalid", () => {
    const adapted = adaptRankingToPreparedTable(createBaseResult({
      keyIds: [1, 0],
    }), createEmptyHydration());

    expect(adapted.ok).toBe(false);
    if (adapted.ok) {
      return;
    }

    expect(adapted.message).toContain("key id");
  });

  it("returns an invalid state when section ranges are non-contiguous", () => {
    const adapted = adaptRankingToPreparedTable(createBaseResult({
      sectionRanges: [
        { kind: "VICTORIES", rowOffset: 0, rowCount: 1 },
        { kind: "LOSSES", rowOffset: 0, rowCount: 1 },
      ],
    }), createEmptyHydration());

    expect(adapted.ok).toBe(false);
    if (adapted.ok) {
      return;
    }

    expect(adapted.message).toContain("non-contiguous");
  });

  it("falls back to deterministic labels when hydration is partial", () => {
    const hydration = createEmptyHydration();
    hydration.nationNamesById.set(1, "Nation One");

    const adapted = adaptRankingToPreparedTable(createBaseResult(), hydration);
    expect(adapted.ok).toBe(true);
    if (!adapted.ok) {
      return;
    }

    expect(adapted.value.rows[0][0]).toBe("Nation One");
    expect(adapted.value.rows[1][0]).toBe("Nation #2");
  });
});

describe("serializeRankingSelection", () => {
  it("serializes nation IDs as comma-separated ids", () => {
    expect(serializeRankingSelection("NATION", new Set([5, 1]))).toBe("1,5");
  });

  it("serializes alliance IDs with AA prefixes", () => {
    expect(serializeRankingSelection("ALLIANCE", new Set([7, 2]))).toBe("AA:2,AA:7");
  });
});
