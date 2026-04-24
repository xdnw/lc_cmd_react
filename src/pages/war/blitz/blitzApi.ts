import { ApiEndpoint, type CommonEndpoint } from "@/lib/BulkQuery";
import type { WebTable } from "@/lib/apitypes";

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
  runAssignment: boolean;
  captureTrace: boolean;
}

export interface BlitzNationRow {
  nationId: number;
  allianceId: number;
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

export const BLITZ_NATION_LOOKUP_COLUMNS = [
  "{getid}",
  "{getname}",
  "{getalliance_id}",
  "{getalliancename}",
  "score",
  "inactive",
  "login_chance",
  "weekly_activity",
] as const;

export const BLITZ_SIDE_MODE_LABELS = ["Attackers Only", "Defenders Only", "Both Sides"] as const;
export const BLITZ_REBUY_MODE_LABELS = ["Current Buys", "Full Rebuys"] as const;
export const BLITZ_ASSIGNED_SOURCE_LABELS = ["User Pinned", "Planner"] as const;
export const WAR_TYPE_LABELS = ["Raid", "Ordinary", "Attrition", "Nuclear"] as const;
export const WAR_POLICY_LABELS = ["Attrition", "Turtle", "Blitzkrieg", "Fortress", "Moneybags", "Pirate", "Tactician", "Guardian", "Covert", "Arcane"] as const;
export const WAR_STATUS_LABELS = ["Active", "Defender Victory", "Attacker Victory", "Peace", "Defender Offered Peace", "Attacker Offered Peace", "Expired"] as const;
export const ACTIVE_OVERRIDE_OPTION_LABELS = ["Force Active", "Force Inactive", "Auto"] as const;
export const MILITARY_UNIT_LABELS = ["Soldiers", "Tanks", "Planes", "Ships", "Money", "Missiles", "Nukes", "Spies", "Infra"] as const;
export const EDITABLE_MILITARY_UNIT_ORDINALS = [0, 1, 2, 3, 7, 5, 6] as const;

function toPositiveInt(value: unknown): number | null {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return null;
  }

  return Math.trunc(parsed);
}

function toText(value: unknown): string {
  if (typeof value !== "string") {
    return value == null ? "" : String(value);
  }

  return value.trim();
}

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

export function labelFromOrdinal(labels: readonly string[], ordinal: number | null | undefined, fallback: string): string {
  if (ordinal == null || ordinal < 0 || ordinal >= labels.length) {
    return fallback;
  }

  return labels[ordinal] ?? fallback;
}