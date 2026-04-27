import type { WebTable } from "@/lib/apitypes";
import { ApiEndpoint, type CommonEndpoint } from "@/lib/BulkQuery";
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
} from "@/lib/utils";

import { DEFENSIVE_SLOT_CAP, deriveUnitsBoughtTodayFromRemainingBuys } from "./blitzNationMath";

// Re-export shared formatters under the historical names so call sites in this
// folder don't need to be touched as part of the dedup pass.
export const formatDecimal = sharedFormatDecimal;
export const labelFromOrdinal = sharedLabelFromOrdinal;
export { formatActivityBp, formatInactiveMinutes };

export interface BlitzDraftEdit {
  nationId: number;
  forceActive: boolean | null;
  policyOrdinal: number | null;
  avgInfraCents: number | null;
  unitCountsByMilitaryUnitOrdinal: number[] | null;
  unitsBoughtTodayByMilitaryUnitOrdinal: number[] | null;
  projectBitsSet: number;
  projectBitsClear: number;
  researchBitsSet: number;
  researchBitsClear: number;
  resetHour: number | null;
}

export interface BlitzPlannedWar {
  declarerNationId: number;
  targetNationId: number;
  warTypeOrdinal: number;
  userPinned: boolean;
}

export interface BlitzPlanRequest {
  attackers: string;
  defenders: string;
  edits: BlitzDraftEdit[];
  plannedWars: BlitzPlannedWar[];
  sideModeOrdinal: number;
  rebuyModeOrdinal: number;
  horizonTurns: number;
  includeExistingWars: boolean;
  assume5553Buildings: boolean;
  stochasticSeed: number;
  currentTurnOverride: number | null;
  excludedWarIds: number[];
  runAssignment: boolean;
  captureTrace: boolean;
}

export interface BlitzNationRow {
  nationId: number;
  allianceId: number;
  score: number;
  cities: number;
  unitsByMilitaryUnitOrdinal: number[];
  unitCapsByMilitaryUnitOrdinal: number[];
  unitsBoughtTodayByMilitaryUnitOrdinal: number[];
  avgInfraCents: number;
  beigeTurns: number;
  vmTurns: number;
  inactiveMinutes: number;
  activityBp: number;
  freeOffensiveSlots: number;
  freeDefensiveSlots: number;
  maxOffensiveSlots: number;
  policyOrdinal: number;
  projectBits: number;
  researchBits: number;
  activeOrdinal: number;
  resetHourUtc: number;
  resetHourUtcFallback: boolean;
  colorOrdinal: number;
}

export interface BlitzExistingWar {
  warId: number;
  attackerNationId: number;
  defenderNationId: number;
  warTypeOrdinal: number;
  warStatusOrdinal: number;
  attackerMap: number;
  defenderMap: number;
  attackerResistance: number;
  defenderResistance: number;
  turnsLeft: number;
}

export interface BlitzLegalEdge {
  declarerNationId: number;
  targetNationId: number;
  legal: boolean;
  blockedReasonOrdinals: number[];
}

export interface BlitzAssignedWar {
  declarerNationId: number;
  targetNationId: number;
  warTypeOrdinal: number;
  sourceOrdinal: number;
}

export interface BlitzWarning {
  code: string;
  attackerNationId: number;
  defenderNationId: number;
  warId: number;
  detail: string;
}

export interface PlannerDiagnostic {
  code: string;
  severity: string;
  nationRole: string;
  nationId: number;
}

export interface BlitzObjectiveSummary {
  scoreMean: number;
  scoreP10: number;
  scoreP50: number;
  scoreP90: number;
  sampleCount: number;
}

export interface BlitzNationReplayState {
  nationId: number;
  unitsByMilitaryUnitOrdinal: number[];
  cityInfra: number[];
  score: number;
  beigeTurns: number;
  resources: number[];
}

export interface BlitzWarReplayState {
  declarerNationId: number;
  targetNationId: number;
  warTypeOrdinal: number;
  startTurn: number;
  statusOrdinal: number;
  attackerMaps: number;
  defenderMaps: number;
  attackerResistance: number;
  defenderResistance: number;
  groundControlOwnerOrdinal: number;
  airSuperiorityOwnerOrdinal: number;
  blockadeOwnerOrdinal: number;
  attackerFortified: boolean;
  defenderFortified: boolean;
}

export interface BlitzReplayDeclaredWar {
  declarerNationId: number;
  targetNationId: number;
  warTypeOrdinal: number;
  startTurn: number;
}

export interface BlitzReplayConcludedWar {
  declarerNationId: number;
  targetNationId: number;
  endStatusOrdinal: number;
}

export interface BlitzReplayFrame {
  currentTurn: number;
  nations: BlitzNationReplayState[];
  wars: BlitzWarReplayState[];
}

export interface BlitzReplayDelta {
  turn: number;
  nations: BlitzNationReplayState[];
  wars: BlitzWarReplayState[];
  declaredWars: BlitzReplayDeclaredWar[];
  concludedWars: BlitzReplayConcludedWar[];
}

export interface BlitzReplayTrace {
  initialFrame: BlitzReplayFrame;
  deltas: BlitzReplayDelta[];
  warnings: BlitzWarning[];
}

export interface BlitzPlanResponse {
  currentTurn: number;
  horizonTurns: number;
  attackerNationIds: number[];
  defenderNationIds: number[];
  nations: BlitzNationRow[];
  existingWars: BlitzExistingWar[];
  legalEdges: BlitzLegalEdge[];
  assignments: BlitzAssignedWar[];
  warnings: BlitzWarning[];
  diagnostics: PlannerDiagnostic[];
  objective: BlitzObjectiveSummary | null;
  trace: BlitzReplayTrace | null;
}

export type BlitzPlanEndpointArgs = {
  request?: string;
};

export const BLITZPLAN: CommonEndpoint<BlitzPlanResponse, BlitzPlanEndpointArgs, BlitzPlanEndpointArgs> = {
  endpoint: new ApiEndpoint<BlitzPlanResponse>(
    "blitzplan",
    "blitzPlan",
    {
      request: {
        name: "request",
        type: "BlitzPlanRequest",
      },
    },
    (data: unknown) => data as BlitzPlanResponse,
    30,
    "SessionStorage",
    "BlitzPlanResponse",
    "Plan, validate, or run blitz assignment",
    false,
  ),
};

// `warsbetween` / `warsinvolving` and `table` endpoints are exported from
// src/lib/endpoints.ts (WARSBETWEEN / WARSINVOLVING / TABLE). The blitz page
// imports those directly; this module no longer redeclares them.
export type BlitzWarsInvolvingEndpointArgs = { nations?: string; columns?: string[] | string };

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

export const BLITZ_SIDE_MODE_LABELS = ["Attackers Only", "Defenders Only", "Both Sides"] as const;
export const BLITZ_REBUY_MODE_LABELS = ["Current Buys", "Full Rebuys", "No Rebuy"] as const;
export const BLITZ_ASSIGNED_SOURCE_LABELS = ["User Pinned", "Planner"] as const;
export const WAR_TYPE_LABELS = ["Raid", "Ordinary", "Attrition", "Nuclear"] as const;
export const WAR_POLICY_LABELS = ["Attrition", "Turtle", "Blitzkrieg", "Fortress", "Moneybags", "Pirate", "Tactician", "Guardian", "Covert", "Arcane"] as const;
export const WAR_STATUS_LABELS = ["Active", "Defender Victory", "Attacker Victory", "Peace", "Defender Offered Peace", "Attacker Offered Peace", "Expired"] as const;
export const ACTIVE_OVERRIDE_OPTION_LABELS = ["Force Active", "Force Inactive", "Auto"] as const;
export const MILITARY_UNIT_LABELS = ["Soldiers", "Tanks", "Planes", "Ships", "Money", "Missiles", "Nukes", "Spies", "Infra"] as const;
export const NATION_COLOR_LABELS = [
  "AQUA", "BEIGE", "BLACK", "BLUE", "BROWN", "GRAY", "GREEN", "LIME",
  "MAROON", "OLIVE", "ORANGE", "PINK", "PURPLE", "RED", "WHITE", "YELLOW",
  "MINT", "LAVENDER", "TURQUOISE", "GOLD",
] as const;
export const EDITABLE_MILITARY_UNIT_ORDINALS = [0, 1, 2, 3] as const;

// Webtable cell parsing reuses the shared helpers in src/lib/utils.ts.
// Local aliases keep call sites in this file readable.
const toPositiveInt = parsePositiveInt;
const toNumber = parseFiniteNumber;
const toInt = parseInt32;
const toText = parseCellText;
const toBasisPoints = parseActivityBasisPoints;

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

export function createBlitzExistingWarsInvolvingArgs(attackers: string, defenders: string): BlitzWarsInvolvingEndpointArgs {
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

    const nationId = toPositiveInt(row[0]);
    const allianceId = toPositiveInt(row[2]) ?? 0;
    if (!nationId) {
      return;
    }

    lookup.set(nationId, {
      nationId,
      nationName: toText(row[1]) || `Nation ${nationId}`,
      allianceId,
      allianceName: toText(row[3]) || (allianceId > 0 ? `Alliance ${allianceId}` : "No Alliance"),
      scoreText: toText(row[4]),
      inactiveText: toText(row[5]),
      loginChanceText: toText(row[6]),
      weeklyActivityText: toText(row[7]),
    });
  });

  return lookup;
}

function createLookupFromInitialRow(row: unknown[]): BlitzNationLookupRow | null {
  const nationId = toPositiveInt(row[0]);
  const allianceId = toPositiveInt(row[2]) ?? 0;
  if (!nationId) {
    return null;
  }

  return {
    nationId,
    nationName: toText(row[1]) || `Nation ${nationId}`,
    allianceId,
    allianceName: toText(row[3]) || (allianceId > 0 ? `Alliance ${allianceId}` : "No Alliance"),
    scoreText: toText(row[4]),
    inactiveText: toText(row[38]),
    loginChanceText: toText(row[39]),
    weeklyActivityText: toText(row[40]),
  };
}

function nationUnitCountsFromRow(row: unknown[], offset: number): number[] {
  const result = Array.from({ length: MILITARY_UNIT_LABELS.length }, () => 0);
  result[0] = toInt(row[offset]);
  result[1] = toInt(row[offset + 1]);
  result[2] = toInt(row[offset + 2]);
  result[3] = toInt(row[offset + 3]);
  result[5] = toInt(row[offset + 4]);
  result[6] = toInt(row[offset + 5]);
  result[7] = toInt(row[offset + 6]);
  return result;
}

function capOrBuyUnitArrayFromRow(row: unknown[], offset: number): number[] {
  const result = Array.from({ length: MILITARY_UNIT_LABELS.length }, () => 0);
  result[0] = toInt(row[offset]);
  result[1] = toInt(row[offset + 1]);
  result[2] = toInt(row[offset + 2]);
  result[3] = toInt(row[offset + 3]);
  result[7] = toInt(row[offset + 4]);
  result[5] = toInt(row[offset + 5]);
  result[6] = toInt(row[offset + 6]);
  return result;
}

function resetHourFromDcTurn(value: unknown): { resetHourUtc: number; resetHourUtcFallback: boolean } {
  const dcTurn = toInt(value);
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
    const projectBits = toInt(row[22]);
    const researchBits = toInt(row[23]);
    const remainingUnitBuys = capOrBuyUnitArrayFromRow(row, 31);
    const resetHour = resetHourFromDcTurn(row[17]);
    nationRows.push({
      nationId: lookup.nationId,
      allianceId: lookup.allianceId,
      score: toNumber(row[4]),
      cities: toInt(row[5]),
      unitsByMilitaryUnitOrdinal: nationUnitCountsFromRow(row, 7),
      unitCapsByMilitaryUnitOrdinal: capOrBuyUnitArrayFromRow(row, 24),
      unitsBoughtTodayByMilitaryUnitOrdinal: deriveUnitsBoughtTodayFromRemainingBuys({
        cities: toInt(row[5]),
        projectBits,
        researchBits,
        remainingBuysByMilitaryUnitOrdinal: remainingUnitBuys,
      }),
      avgInfraCents: Math.round(toNumber(row[6]) * 100),
      beigeTurns: toInt(row[14]),
      vmTurns: toInt(row[15]),
      inactiveMinutes: toInt(row[16]),
      activityBp: toBasisPoints(row[40]),
      freeOffensiveSlots: Math.max(0, toInt(row[19]) - toInt(row[18])),
      freeDefensiveSlots: Math.max(0, DEFENSIVE_SLOT_CAP - toInt(row[20])),
      maxOffensiveSlots: toInt(row[19]),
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

    const warId = toPositiveInt(row[0]);
    const attackerNationId = toPositiveInt(row[1]);
    const defenderNationId = toPositiveInt(row[2]);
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
      turnsLeft: toInt(row[5]),
    }];
  }).sort((left, right) => left.warId - right.warId);
}
