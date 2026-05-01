import type * as ApiTypes from "@/lib/apitypes";
import { COMMANDS } from "@/lib/commands";
import {
  formatActivityBp,
  formatDecimal as sharedFormatDecimal,
  formatInactiveMinutes,
  labelFromOrdinal as sharedLabelFromOrdinal,
  titleCaseFromIdentifier,
} from "@/lib/utils";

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
  | "clearBeige"
  | "clearVacationMode"
  | "unitCountsByMilitaryUnitOrdinal"
  | "unitsBoughtTodayByMilitaryUnitOrdinal"
> & {
  forceActive: boolean | null;
  policyOrdinal: number | null;
  avgInfraCents: number | null;
  resetHour: number | null;
  clearBeige: boolean | null;
  clearVacationMode: boolean | null;
  unitCountsByMilitaryUnitOrdinal: number[] | null;
  unitsBoughtTodayByMilitaryUnitOrdinal: number[] | null;
};

export type BlitzPlanRequest = Omit<ApiTypes.BlitzPlanRequest, "currentTurnOverride" | "objectiveOrdinal" | "turn1DeclarePolicyOrdinal" | "edits"> & {
  currentTurnOverride: number | null;
  objectiveOrdinal: number | null;
  turn1DeclarePolicyOrdinal: number | null;
  edits: BlitzDraftEdit[];
};

export type BlitzPlanResponse = Omit<ApiTypes.BlitzPlanResponse, "objective" | "trace"> & {
  objective: ApiTypes.BlitzObjectiveSummary | null;
  trace: BlitzReplayTrace | null;
};

export type BlitzPlannedWar = ApiTypes.BlitzPlannedWar;
export type BlitzNationRow = ApiTypes.BlitzNationRow;
export type BlitzExistingWar = ApiTypes.BlitzExistingWar;
export type BlitzPairLockout = ApiTypes.BlitzPairLockout;
export type BlitzLegalEdge = ApiTypes.BlitzLegalEdge;
export type BlitzAssignedWar = ApiTypes.BlitzAssignedWar;
export type BlitzWarning = ApiTypes.BlitzPlanWarning;
export type BlitzWarningCode = ApiTypes.BlitzWarningCode;
export type PlannerDiagnostic = ApiTypes.PlannerDiagnostic;
export type BlitzObjectiveSummary = ApiTypes.BlitzObjectiveSummary;
export type BlitzOutsiderNation = ApiTypes.BlitzOutsiderNation;

// The backend compact replay contract landed ahead of the generated frontend
// typings refresh. Define the replay trace locally here so the blitz page can
// consume the shipped wire format without reconstructing the deleted verbose
// DTO tree.
export interface BlitzReplayTrace {
  startTurn: number;
  initialWarPairs: number[];
  initialWarLanes: number[];
  turns: BlitzReplayTurnDelta[];
}

export interface BlitzReplayTurnDelta {
  turn: number;
  changedNationIndexes: number[];
  changedNationMasks: number[];
  changedNationLanes: number[];
  changedWarIndexes: number[];
  changedWarMasks: number[];
  changedWarLanes: number[];
  declaredWarLanes: number[];
  concludedWarLanes: number[];
  summaryScalarLanes: number[];
  summaryWarTypeCounts: number[];
  summaryAttackOutcomeCounts: number[];
  summaryUnitLossCounts: number[];
  summaryInfraLossCents: number[];
}

export interface BlitzNationReplayState {
  nationId: number;
  avgInfraCents: number;
  unitsByMilitaryUnitOrdinal: number[];
  beigeTurns: number;
}

export interface BlitzWarReplayState {
  warIndex: number;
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
  warIndex: number;
  declarerNationId: number;
  targetNationId: number;
  warTypeOrdinal: number;
  startTurn: number;
}

export interface BlitzReplayConcludedWar {
  warIndex: number;
  declarerNationId: number;
  targetNationId: number;
  endStatusOrdinal: number;
}

export function coerceBlitzPlanResponse(response: ApiTypes.BlitzPlanResponse): BlitzPlanResponse {
  return response as unknown as BlitzPlanResponse;
}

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
export const ATTACK_TYPE_LABELS = titleCaseEnum("AttackType");
export const SUCCESS_TYPE_LABELS = titleCaseEnum("SuccessType");
export const WAR_POLICY_LABELS = titleCaseEnum("WarPolicy");
export const WAR_STATUS_NAMES = enumNames("WarStatus");
export const WAR_STATUS_LABELS = titleCaseEnum("WarStatus");
export const MILITARY_UNIT_LABELS = titleCaseEnum("MilitaryUnit");
// Color renderer keys off the enum NAME (uppercase), so do not title-case.
export const NATION_COLOR_LABELS = enumNames("NationColor");
export const BLITZ_SIDE_MODE_NAMES = enumNames("BlitzSideMode");
export const BLITZ_SIDE_MODE_LABELS = titleCaseEnum("BlitzSideMode");
export const BLITZ_REBUY_MODE_LABELS = titleCaseEnum("BlitzRebuyMode");
export const BLITZ_OBJECTIVE_LABELS = titleCaseEnum("BlitzObjective");
export const BLITZ_ASSIGNED_SOURCE_LABELS = titleCaseEnum("BlitzAssignedWarSource");
export const TURN_1_DECLARE_POLICY_NAMES = enumNames("Turn1DeclarePolicy");
export const TURN_1_DECLARE_POLICY_LABELS = titleCaseEnum("Turn1DeclarePolicy");
const GENERATED_DEFAULT_TURN_1_DECLARE_POLICY_ORDINAL = TURN_1_DECLARE_POLICY_NAMES.indexOf("ATTACKERS_OPEN_THEN_FREE_DEFENDERS_COUNTER");
export const DEFAULT_TURN_1_DECLARE_POLICY_ORDINAL = GENERATED_DEFAULT_TURN_1_DECLARE_POLICY_ORDINAL >= 0 ? GENERATED_DEFAULT_TURN_1_DECLARE_POLICY_ORDINAL : 0;
export const TURN_1_COUNTER_POLICY_ORDINAL = TURN_1_DECLARE_POLICY_NAMES.indexOf("BOTH_FREE");
export const BLITZ_WARNING_CODE_LABELS = enumNames("BlitzWarningCode");
export const PLANNER_DIAGNOSTIC_CODE_LABELS = enumNames("PlannerDiagnosticCode");
export const PLANNER_DIAGNOSTIC_SEVERITY_LABELS = titleCaseEnum("PlannerDiagnosticSeverity");
export const PLANNER_DIAGNOSTIC_NATION_ROLE_LABELS = titleCaseEnum("PlannerDiagnosticNationRole");
