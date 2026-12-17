import type { RankingEntityType, RankingResult, WebTable } from "@/lib/apitypes";
import { placeholderColumns } from "@/lib/placeholders";

const NATION_HYDRATION_COLUMNS = placeholderColumns("DBNation", ["getid", "getname", "getalliance_id", "getalliancename"]);
const ALLIANCE_HYDRATION_COLUMNS = placeholderColumns("DBAlliance", ["getid", "getname"]);

export type RankingHydrationRequest = {
  keyType: RankingEntityType;
  ids: number[];
  args: {
    type: "DBNation" | "DBAlliance";
    selection_str: string;
    columns: string[];
  };
};

export type RankingHydrationLookup = {
  nationNamesById: Map<number, string>;
  allianceNamesByNationId: Map<number, string>;
  allianceIdsByNationId: Map<number, number>;
  allianceNamesById: Map<number, string>;
};

export const EMPTY_RANKING_HYDRATION_LOOKUP: RankingHydrationLookup = {
  nationNamesById: new Map<number, string>(),
  allianceNamesByNationId: new Map<number, string>(),
  allianceIdsByNationId: new Map<number, number>(),
  allianceNamesById: new Map<number, string>(),
};

function normalizeRankingIds(ids: readonly number[]): number[] {
  const unique = new Set<number>();

  ids.forEach((id) => {
    const parsed = parseEntityId(id);
    if (parsed != null) unique.add(parsed);
  });

  return Array.from(unique).sort((left, right) => left - right);
}

function parseEntityId(value: unknown): number | null {
  const parsed = typeof value === "number" || typeof value === "string" && /^\d+$/.test(value.trim()) ? Number(value) : NaN;
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    return null;
  }

  return parsed;
}

function parseEntityName(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }

  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

export function createRankingHydrationRequest(result: RankingResult): RankingHydrationRequest | null {
  if (result.keyType !== "NATION" && result.keyType !== "ALLIANCE") {
    return null;
  }

  const ids = normalizeRankingIds(result.keyIds);
  if (ids.length === 0) {
    return null;
  }

  if (result.keyType === "NATION") {
    return {
      keyType: "NATION",
      ids,
      args: {
        type: "DBNation",
        selection_str: ids.join(","),
        columns: [...NATION_HYDRATION_COLUMNS],
      },
    };
  }

  return {
    keyType: "ALLIANCE",
    ids,
    args: {
      type: "DBAlliance",
      selection_str: ids.map((id) => `AA:${id}`).join(","),
      columns: [...ALLIANCE_HYDRATION_COLUMNS],
    },
  };
}

export function parseRankingHydrationTable(keyType: RankingEntityType, table?: WebTable | null): RankingHydrationLookup {
  const rows = Array.isArray(table?.cells) ? table.cells.slice(1) : [];

  const lookup: RankingHydrationLookup = {
    nationNamesById: new Map<number, string>(),
    allianceNamesByNationId: new Map<number, string>(),
    allianceIdsByNationId: new Map<number, number>(),
    allianceNamesById: new Map<number, string>(),
  };

  rows.forEach((row) => {
    if (!Array.isArray(row)) {
      return;
    }

    const id = parseEntityId(row[0]);
    const name = parseEntityName(row[1]);
    if (id == null) {
      return;
    }

    if (keyType === "NATION") {
      if (name) lookup.nationNamesById.set(id, name);

      const allianceId = parseEntityId(row[2]);
      if (allianceId != null) lookup.allianceIdsByNationId.set(id, allianceId);
      const allianceName = parseEntityName(row[3]);
      if (allianceName) {
        lookup.allianceNamesByNationId.set(id, allianceName);
      }
      return;
    }

    if (name) lookup.allianceNamesById.set(id, name);
  });

  return lookup;
}
