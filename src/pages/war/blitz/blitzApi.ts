import type * as ApiTypes from "@/lib/apitypes";
import type { WebTable } from "@/lib/apitypes";
import { COMMANDS } from "@/lib/commands";
import type { PlaceholderCommandArgs, PlaceholderCommandName } from "@/lib/layouts/types";
import { placeholder } from "@/lib/placeholders";
import {
  formatActivityBp,
  formatDecimal as sharedFormatDecimal,
  formatInactiveMinutes,
  labelFromOrdinal as sharedLabelFromOrdinal,
  ordinalFromCell,
  parseActivityBasisPoints,
  parseCellText,
  parseFiniteNumber,
  parseInt32,
  parsePositiveInt,
  titleCaseFromIdentifier,
} from "@/lib/utils";

import { DEFENSIVE_SLOT_CAP, deriveUnitsBoughtTodayFromRemainingBuys } from "./blitzNationMath";

// Re-export shared formatters under the historical names so call sites in this
// folder don't need to be touched as part of the dedup pass.
export const formatDecimal = sharedFormatDecimal;
export const labelFromOrdinal = sharedLabelFromOrdinal;
export { formatActivityBp, formatInactiveMinutes };

// ---------------------------------------------------------------------------
// API request/response types: re-exports of the generated apitypes.d.ts
// records produced by the backend `typescript-generator` task. The generator
// collapses Java boxed wrappers (`Boolean` / `Integer`) and nullable record
// fields to non-nullable primitives, so the few nullable-in-JSON fields are
// re-typed here through `Omit` + intersection. Do NOT redefine these shapes.
// ---------------------------------------------------------------------------

export type BlitzDraftEdit = Omit<
  ApiTypes.BlitzDraftEdit,
  | "forceActive"
  | "policyOrdinal"
  | "avgInfraCents"
  | "resetHour"
  | "unitCountsByMilitaryUnitOrdinal"
  | "unitsBoughtTodayByMilitaryUnitOrdinal"
> & {
  forceActive: boolean | null;
  policyOrdinal: number | null;
  avgInfraCents: number | null;
  resetHour: number | null;
  unitCountsByMilitaryUnitOrdinal: number[] | null;
  unitsBoughtTodayByMilitaryUnitOrdinal: number[] | null;
};

export type BlitzPlanRequest = Omit<ApiTypes.BlitzPlanRequest, "currentTurnOverride" | "edits"> & {
  currentTurnOverride: number | null;
  edits: BlitzDraftEdit[];
};

export type BlitzPlanResponse = Omit<ApiTypes.BlitzPlanResponse, "objective" | "trace"> & {
  objective: ApiTypes.BlitzObjectiveSummary | null;
  trace: ApiTypes.BlitzReplayTrace | null;
};

export type BlitzPlannedWar = ApiTypes.BlitzPlannedWar;
export type BlitzNationRow = ApiTypes.BlitzNationRow;
export type BlitzExistingWar = ApiTypes.BlitzExistingWar;
export type BlitzLegalEdge = ApiTypes.BlitzLegalEdge;
export type BlitzAssignedWar = ApiTypes.BlitzAssignedWar;
export type BlitzWarning = ApiTypes.BlitzWarning;
export type PlannerDiagnostic = ApiTypes.PlannerDiagnostic;
export type BlitzObjectiveSummary = ApiTypes.BlitzObjectiveSummary;
export type BlitzNationReplayState = ApiTypes.BlitzNationReplayState;
export type BlitzWarReplayState = ApiTypes.BlitzWarReplayState;
export type BlitzReplayDeclaredWar = ApiTypes.BlitzReplayDeclaredWar;
export type BlitzReplayConcludedWar = ApiTypes.BlitzReplayConcludedWar;
export type BlitzReplayFrame = ApiTypes.BlitzReplayFrame;
export type BlitzReplayDelta = ApiTypes.BlitzReplayDelta;
export type BlitzReplayTrace = ApiTypes.BlitzReplayTrace;

export type BlitzNationLookupRow = {
  nationId: number;
  nationName: string;
  allianceId: number;
  allianceName: string;
  scoreText: string;
  inactiveText: string;
  loginChanceText: string;
  weeklyActivityText: string;
};

// Build placeholder column arrays through a typed helper so command names are
// checked against COMMANDS.placeholders.DBNation / DBWar at compile time.
const dbn = <C extends PlaceholderCommandName<"DBNation">>(
  cmd: C,
  args?: PlaceholderCommandArgs<"DBNation", C>,
): string => placeholder("DBNation", cmd, args);

type UnitArg = "soldier" | "tank" | "aircraft" | "ship" | "spies" | "missile" | "nuke";
const unitCapCol = (unit: UnitArg) =>
  dbn("getunitcap", { unit } as PlaceholderCommandArgs<"DBNation", "getunitcap">);
const remainingBuyCol = (unit: UnitArg) =>
  dbn("getremainingunitbuy", { unit } as PlaceholderCommandArgs<"DBNation", "getremainingunitbuy">);

export const BLITZ_NATION_LOOKUP_COLUMNS = [
  dbn("getid"),
  dbn("getname"),
  dbn("getalliance_id"),
  dbn("getalliancename"),
  dbn("getscore"),
  dbn("getactive_m"),
  dbn("login_daychange"),
  dbn("avg_daily_login_week"),
] as const;

export const BLITZ_INITIAL_NATION_COLUMNS = [
  dbn("getid"),
  dbn("getname"),
  dbn("getalliance_id"),
  dbn("getalliancename"),
  dbn("getscore"),
  dbn("getcities"),
  dbn("getavg_infra"),
  dbn("getsoldiers"),
  dbn("gettanks"),
  dbn("getaircraft"),
  dbn("getships"),
  dbn("getmissiles"),
  dbn("getnukes"),
  dbn("getspies"),
  dbn("getbeigeturns"),
  dbn("getvm_turns"),
  dbn("getactive_m"),
  dbn("getdc_turn"),
  dbn("getoff"),
  dbn("getmaxoff"),
  dbn("getdef"),
  dbn("getwarpolicy"),
  dbn("getprojectbitmask"),
  dbn("getresearchbits"),
  unitCapCol("soldier"),
  unitCapCol("tank"),
  unitCapCol("aircraft"),
  unitCapCol("ship"),
  unitCapCol("spies"),
  unitCapCol("missile"),
  unitCapCol("nuke"),
  remainingBuyCol("soldier"),
  remainingBuyCol("tank"),
  remainingBuyCol("aircraft"),
  remainingBuyCol("ship"),
  remainingBuyCol("spies"),
  remainingBuyCol("missile"),
  remainingBuyCol("nuke"),
  dbn("getactive_m"),
  dbn("login_daychange"),
  dbn("avg_daily_login_week"),
  dbn("getcolor"),
] as const;

const dbwar = <C extends PlaceholderCommandName<"DBWar">>(cmd: C): string =>
  placeholder("DBWar", cmd);

export const BLITZ_EXISTING_WAR_COLUMNS = [
  dbwar("getwarid"),
  dbwar("getattacker_id"),
  dbwar("getdefender_id"),
  dbwar("getwartype"),
  dbwar("getstatus"),
  dbwar("getturnsleft"),
] as const;

// ---------------------------------------------------------------------------
// Display labels for backend enums. Source of truth is `COMMANDS.options`,
// which is regenerated from the Java enums; we only do title-casing here to
// keep "AIRCRAFT" / "DEFENDER_VICTORY" out of UI copy. Adding/renaming an
// enum value on the backend automatically propagates here.
// ---------------------------------------------------------------------------
const enumNames = (key: string): readonly string[] => {
  const options = COMMANDS.options as Record<string, { options?: readonly string[] } | undefined>;
  return options[key]?.options ?? [];
};
const titleCaseEnum = (key: string): readonly string[] => enumNames(key).map(titleCaseFromIdentifier);

export const WAR_TYPE_LABELS = titleCaseEnum("WarType");
export const WAR_POLICY_LABELS = titleCaseEnum("WarPolicy");
export const WAR_STATUS_LABELS = titleCaseEnum("WarStatus");
export const MILITARY_UNIT_LABELS = titleCaseEnum("MilitaryUnit");
// Color renderer keys off the enum NAME (uppercase), so do not title-case.
export const NATION_COLOR_LABELS = enumNames("NationColor");

// `BlitzSideMode` / `BlitzRebuyMode` / `BlitzAssignedWarSource` Java enums are
// not yet exposed via COMMANDS.options (they aren't reachable from any
// placeholder/argument binding). Until the backend registers them, these
// short lists stay frontend-local — extend the binder rather than growing
// these arrays.
export const BLITZ_SIDE_MODE_LABELS = ["Attackers Only", "Defenders Only", "Both Sides"] as const;
export const BLITZ_REBUY_MODE_LABELS = ["Current Buys", "Full Rebuys", "No Rebuy"] as const;
export const BLITZ_ASSIGNED_SOURCE_LABELS = ["User Pinned", "Planner"] as const;
export const ACTIVE_OVERRIDE_OPTION_LABELS = ["Force Active", "Force Inactive", "Auto"] as const;
export const EDITABLE_MILITARY_UNIT_ORDINALS = [0, 1, 2, 3] as const;

export function createBlitzNationLookupArgs(nationIds: readonly number[] | null | undefined): {
  type: "DBNation";
  selection_str: string;
  columns: string[];
} | null {
  const uniqueIds = Array.from(new Set((nationIds ?? [])
    .map((id) => Number(id))
    .filter((id) => Number.isFinite(id) && id > 0)
    .map((id) => Math.trunc(id))));

  if (uniqueIds.length === 0) {
    return null;
  }

  uniqueIds.sort((left, right) => left - right);
  return {
    type: "DBNation",
    selection_str: uniqueIds.join(","),
    columns: [...BLITZ_NATION_LOOKUP_COLUMNS],
  };
}

export function createBlitzInitialNationTableArgs(selection: string): {
  type: "DBNation";
  selection_str: string;
  columns: string[];
} {
  return {
    type: "DBNation",
    selection_str: selection.trim() || "*",
    columns: [...BLITZ_INITIAL_NATION_COLUMNS],
  };
}

function wrapNationSelector(selector: string): string {
  const trimmed = selector.trim();
  if (!trimmed) {
    return "*";
  }

  return trimmed.startsWith("(") && trimmed.endsWith(")") ? trimmed : `(${trimmed})`;
}

export function createBlitzExistingWarsInvolvingArgs(attackers: string, defenders: string): { nations: string; columns: string[] } {
  return {
    nations: `${wrapNationSelector(attackers)},${wrapNationSelector(defenders)}`,
    columns: [...BLITZ_EXISTING_WAR_COLUMNS],
  };
}

function normalizeExistingWarSlots(row: BlitzNationRow, includeExistingWars: boolean): BlitzNationRow {
  if (includeExistingWars) return row;
  return {
    ...row,
    freeOffensiveSlots: row.maxOffensiveSlots,
    freeDefensiveSlots: DEFENSIVE_SLOT_CAP,
  };
}

export function normalizeBlitzResponseExistingWarMode(response: BlitzPlanResponse, includeExistingWars: boolean): BlitzPlanResponse {
  if (includeExistingWars) {
    return response;
  }

  return {
    ...response,
    nations: response.nations.map((row) => normalizeExistingWarSlots(row, false)),
    existingWars: [],
  };
}

function uniqueNationRows(rows: readonly BlitzNationRow[]): BlitzNationRow[] {
  const byNationId = new Map<number, BlitzNationRow>();
  rows.forEach((row) => {
    if (!byNationId.has(row.nationId)) {
      byNationId.set(row.nationId, row);
    }
  });

  return Array.from(byNationId.values()).sort((left, right) => left.nationId - right.nationId);
}

export function createBlitzInitialTableResponse(options: {
  attackerRows: readonly BlitzNationRow[];
  defenderRows: readonly BlitzNationRow[];
  existingWars: readonly BlitzExistingWar[];
  includeExistingWars?: boolean;
  horizonTurns: number;
}): BlitzPlanResponse {
  const includeExistingWars = options.includeExistingWars !== false;
  const attackerRows = uniqueNationRows(options.attackerRows).map((row) => normalizeExistingWarSlots(row, includeExistingWars));
  const defenderRows = uniqueNationRows(options.defenderRows).map((row) => normalizeExistingWarSlots(row, includeExistingWars));
  const nations = uniqueNationRows([...attackerRows, ...defenderRows]);

  return {
    currentTurn: 0,
    horizonTurns: options.horizonTurns,
    attackerNationIds: attackerRows.map((nation) => nation.nationId),
    defenderNationIds: defenderRows.map((nation) => nation.nationId),
    nations,
    existingWars: includeExistingWars ? [...options.existingWars] : [],
    legalEdges: [],
    assignments: [],
    warnings: [],
    diagnostics: [],
    objective: null,
    trace: null,
  };
}

export function parseBlitzNationLookupTable(table?: WebTable | null): Map<number, BlitzNationLookupRow> {
  const rows = Array.isArray(table?.cells) ? table.cells.slice(1) : [];
  const lookup = new Map<number, BlitzNationLookupRow>();

  rows.forEach((row) => {
    if (!Array.isArray(row)) {
      return;
    }

    const nationId = parsePositiveInt(row[0]);
    const allianceId = parsePositiveInt(row[2]) ?? 0;
    if (!nationId) {
      return;
    }

    lookup.set(nationId, {
      nationId,
      nationName: parseCellText(row[1]) || `Nation ${nationId}`,
      allianceId,
      allianceName: parseCellText(row[3]) || (allianceId > 0 ? `Alliance ${allianceId}` : "No Alliance"),
      scoreText: parseCellText(row[4]),
      inactiveText: parseCellText(row[5]),
      loginChanceText: parseCellText(row[6]),
      weeklyActivityText: parseCellText(row[7]),
    });
  });

  return lookup;
}

function createLookupFromInitialRow(row: unknown[]): BlitzNationLookupRow | null {
  const nationId = parsePositiveInt(row[0]);
  const allianceId = parsePositiveInt(row[2]) ?? 0;
  if (!nationId) {
    return null;
  }

  return {
    nationId,
    nationName: parseCellText(row[1]) || `Nation ${nationId}`,
    allianceId,
    allianceName: parseCellText(row[3]) || (allianceId > 0 ? `Alliance ${allianceId}` : "No Alliance"),
    scoreText: parseCellText(row[4]),
    inactiveText: parseCellText(row[38]),
    loginChanceText: parseCellText(row[39]),
    weeklyActivityText: parseCellText(row[40]),
  };
}

function nationUnitCountsFromRow(row: unknown[], offset: number): number[] {
  const result = Array.from({ length: MILITARY_UNIT_LABELS.length }, () => 0);
  result[0] = parseInt32(row[offset]);
  result[1] = parseInt32(row[offset + 1]);
  result[2] = parseInt32(row[offset + 2]);
  result[3] = parseInt32(row[offset + 3]);
  result[5] = parseInt32(row[offset + 4]);
  result[6] = parseInt32(row[offset + 5]);
  result[7] = parseInt32(row[offset + 6]);
  return result;
}

function capOrBuyUnitArrayFromRow(row: unknown[], offset: number): number[] {
  const result = Array.from({ length: MILITARY_UNIT_LABELS.length }, () => 0);
  result[0] = parseInt32(row[offset]);
  result[1] = parseInt32(row[offset + 1]);
  result[2] = parseInt32(row[offset + 2]);
  result[3] = parseInt32(row[offset + 3]);
  result[7] = parseInt32(row[offset + 4]);
  result[5] = parseInt32(row[offset + 5]);
  result[6] = parseInt32(row[offset + 6]);
  return result;
}

function resetHourFromDcTurn(value: unknown): { resetHourUtc: number; resetHourUtcFallback: boolean } {
  const dcTurn = parseInt32(value);
  if (dcTurn >= 0 && dcTurn < 12) {
    return {
      resetHourUtc: dcTurn * 2,
      resetHourUtcFallback: false,
    };
  }

  return {
    resetHourUtc: 0,
    resetHourUtcFallback: true,
  };
}

export function parseBlitzInitialNationTable(table?: WebTable | null): {
  rows: BlitzNationRow[];
  lookupByNationId: Map<number, BlitzNationLookupRow>;
} {
  const rows = Array.isArray(table?.cells) ? table.cells.slice(1) : [];
  const lookupByNationId = new Map<number, BlitzNationLookupRow>();
  const nationRows: BlitzNationRow[] = [];

  rows.forEach((row) => {
    if (!Array.isArray(row)) {
      return;
    }

    const lookup = createLookupFromInitialRow(row);
    if (!lookup) {
      return;
    }

    lookupByNationId.set(lookup.nationId, lookup);
    const projectBits = parseInt32(row[22]);
    const researchBits = parseInt32(row[23]);
    const remainingUnitBuys = capOrBuyUnitArrayFromRow(row, 31);
    const resetHour = resetHourFromDcTurn(row[17]);
    nationRows.push({
      nationId: lookup.nationId,
      allianceId: lookup.allianceId,
      score: parseFiniteNumber(row[4]),
      cities: parseInt32(row[5]),
      unitsByMilitaryUnitOrdinal: nationUnitCountsFromRow(row, 7),
      unitCapsByMilitaryUnitOrdinal: capOrBuyUnitArrayFromRow(row, 24),
      unitsBoughtTodayByMilitaryUnitOrdinal: deriveUnitsBoughtTodayFromRemainingBuys({
        cities: parseInt32(row[5]),
        projectBits,
        researchBits,
        remainingBuysByMilitaryUnitOrdinal: remainingUnitBuys,
      }),
      avgInfraCents: Math.round(parseFiniteNumber(row[6]) * 100),
      beigeTurns: parseInt32(row[14]),
      vmTurns: parseInt32(row[15]),
      inactiveMinutes: parseInt32(row[16]),
      activityBp: parseActivityBasisPoints(row[40]),
      freeOffensiveSlots: Math.max(0, parseInt32(row[19]) - parseInt32(row[18])),
      freeDefensiveSlots: Math.max(0, DEFENSIVE_SLOT_CAP - parseInt32(row[20])),
      maxOffensiveSlots: parseInt32(row[19]),
      policyOrdinal: ordinalFromCell(row[21], WAR_POLICY_LABELS, -1),
      projectBits,
      researchBits,
      activeOrdinal: 2,
      resetHourUtc: resetHour.resetHourUtc,
      resetHourUtcFallback: resetHour.resetHourUtcFallback,
      colorOrdinal: ordinalFromCell(row[41], NATION_COLOR_LABELS, -1),
    });
  });

  nationRows.sort((left, right) => left.nationId - right.nationId);
  return { rows: nationRows, lookupByNationId };
}

export function parseBlitzExistingWarsTable(table?: WebTable | null): BlitzExistingWar[] {
  const rows = Array.isArray(table?.cells) ? table.cells.slice(1) : [];
  return rows.flatMap((row) => {
    if (!Array.isArray(row)) {
      return [];
    }

    const warId = parsePositiveInt(row[0]);
    const attackerNationId = parsePositiveInt(row[1]);
    const defenderNationId = parsePositiveInt(row[2]);
    if (!warId || !attackerNationId || !defenderNationId) {
      return [];
    }

    return [{
      warId,
      attackerNationId,
      defenderNationId,
      warTypeOrdinal: ordinalFromCell(row[3], WAR_TYPE_LABELS, 1),
      warStatusOrdinal: ordinalFromCell(row[4], WAR_STATUS_LABELS, 0),
      attackerMap: 0,
      defenderMap: 0,
      attackerResistance: 100,
      defenderResistance: 100,
      turnsLeft: parseInt32(row[5]),
    }];
  }).sort((left, right) => left.warId - right.warId);
}
