import type * as ApiTypes from "@/lib/apitypes";
import { COMMANDS } from "@/lib/commands";
import {
  formatActivityBp,
  formatDecimal as sharedFormatDecimal,
  formatInactiveMinutes,
  labelFromOrdinal as sharedLabelFromOrdinal,
  titleCaseFromIdentifier,
} from "@/lib/utils";

export const formatDecimal = sharedFormatDecimal;
export const labelFromOrdinal = sharedLabelFromOrdinal;
export { formatActivityBp, formatInactiveMinutes };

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
  /** Flat directed nation-ID pairs, applied to opening optimization only. */
  excludedOpeningPairs: number[];
};

export type BlitzWarning = ApiTypes.BlitzPlanWarning;
export type BlitzWarningCode = ApiTypes.BlitzWarningCode;
export type PlannerDiagnostic = ApiTypes.PlannerDiagnostic;
export type BlitzObjectiveSummary = ApiTypes.BlitzObjectiveSummary;
export type BlitzPlannedWar = ApiTypes.BlitzPlannedWar;
export type BlitzMilitaryRules = ApiTypes.BlitzMilitaryRules;

export interface BlitzPlanResponse {
  currentTurn: number;
  horizonTurns: number;
  plannerNationCount: number;
  allianceIds: number[];
  allianceNames: string[];
  participantIds: number[];
  participantNames: string[];
  participantAllianceIndexes: number[];
  plannerScalarLanes: number[];
  plannerBitLanes: number[];
  plannerUnitLanes: number[];
  existingWarPairs: number[];
  existingWarLanes: number[];
  pairLockoutPairs: number[];
  pairLockoutLanes: number[];
  assignmentPairs: number[];
  assignmentLanes: number[];
  warningLanes: number[];
  diagnosticLanes: number[];
  objective: BlitzObjectiveSummary | null;
  trace: BlitzReplayTrace | null;
}

export interface BlitzReplayTrace {
  startTurn: number;
  turnMetaLanes: number[];
  changedNationIndexes: number[];
  changedNationMasks: number[];
  changedNationLanes: number[];
  changedWarIndexes: number[];
  changedWarMasks: number[];
  changedWarLanes: number[];
  declaredWarPairs: number[];
  declaredWarLanes: number[];
  concludedWarLanes: number[];
  summaryScalarLanes: number[];
  summaryWarTypeCounts: number[];
  summaryAttackOutcomeCounts: number[];
  summaryUnitLossCounts: number[];
  summaryInfraLossCents: number[];
  /** Ordered event stream; offsets are lane offsets, one per turn plus a terminal offset. */
  eventTurnOffsets?: number[];
  eventLanes?: number[];
}

export interface BlitzNationRow {
  nationId: number;
  nationName: string;
  allianceId: number;
  allianceName: string;
  cities: number;
  unitsByMilitaryUnitOrdinal: number[];
  unitCapsByMilitaryUnitOrdinal: number[];
  unitsBoughtTodayByMilitaryUnitOrdinal: number[];
  avgInfraCents: number;
  beigeTurns: number;
  vmTurns: number;
  inactiveMinutes: number;
  activityBp: number;
  loginDayChangeBp: number;
  weeklyActivityBp: number;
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
  sideOrdinal: number;
}

export interface BlitzExistingWar {
  attackerNationId: number;
  defenderNationId: number;
  warId: number;
  startTurn: number;
  turnsLeft: number;
  warTypeOrdinal: number;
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

export interface BlitzPairLockout {
  declarerNationId: number;
  targetNationId: number;
  turnsRemaining: number;
  active: boolean;
}

export interface BlitzAssignedWar {
  declarerNationId: number;
  targetNationId: number;
  warTypeOrdinal: number;
  sourceOrdinal: number;
  initialAttackTypeOrdinal: number;
}

export interface BlitzNationReplayState {
  nationId: number;
  avgInfraCents: number;
  unitsByMilitaryUnitOrdinal: number[];
  beigeTurns: number;
  vmTurns: number;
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

/** One committed action in its original execution order. War state is at the event. */
export type BlitzReplayAction =
  | { kind: "declare" | "conclude"; war: BlitzWarReplayState }
  | {
    kind: "attack";
    war: BlitzWarReplayState;
    actorNationId: number;
    targetNationId: number;
    attackTypeOrdinal: number;
    /** 0 full/default, 1 equipped infantry only, 2 unequipped infantry. */
    groundVariantOrdinal: number;
    outcomeOrdinal: number | null;
    actorLossesByMilitaryUnitOrdinal: number[];
    targetLossesByMilitaryUnitOrdinal: number[];
    infraLossCents: number;
  };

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

const PLANNER_SCALAR_STRIDE = 17;
const PLANNER_BIT_STRIDE = 3;
const EXISTING_WAR_STRIDE = 5;
const ASSIGNMENT_STRIDE = 3;
const WARNING_STRIDE = 4;
const DIAGNOSTIC_STRIDE = 4;

function plannerUnitStride(): number {
  return MILITARY_UNIT_LABELS.length * 3;
}

function laneSlice(values: number[], offset: number, length: number): number[] {
  return values.slice(offset, offset + length);
}

function allianceName(response: BlitzPlanResponse, allianceIndex: number): string {
  if (allianceIndex < 0) {
    return "";
  }
  return response.allianceNames[allianceIndex] ?? "";
}

function decodeCombatState(packed: number): Pick<BlitzExistingWar, "attackerMaps" | "defenderMaps" | "attackerResistance" | "defenderResistance"> {
  return {
    attackerMaps: packed & 0xF,
    defenderMaps: (packed >>> 4) & 0xF,
    attackerResistance: (packed >>> 8) & 0x7F,
    defenderResistance: (packed >>> 15) & 0x7F,
  };
}

function decodeFlags(packed: number): Pick<BlitzExistingWar, "warTypeOrdinal" | "statusOrdinal" | "groundControlOwnerOrdinal" | "airSuperiorityOwnerOrdinal" | "blockadeOwnerOrdinal" | "attackerFortified" | "defenderFortified"> {
  return {
    warTypeOrdinal: packed & 0x3F,
    statusOrdinal: (packed >>> 6) & 0x1F,
    groundControlOwnerOrdinal: (packed >>> 11) & 0x3,
    airSuperiorityOwnerOrdinal: (packed >>> 13) & 0x3,
    blockadeOwnerOrdinal: (packed >>> 15) & 0x3,
    attackerFortified: ((packed >>> 17) & 0x1) === 1,
    defenderFortified: ((packed >>> 18) & 0x1) === 1,
  };
}

export function coerceBlitzPlanResponse(response: unknown): BlitzPlanResponse {
  return response as BlitzPlanResponse;
}

export function participantIndexByNationId(response: BlitzPlanResponse | null | undefined): Map<number, number> {
  const result = new Map<number, number>();
  if (!response) {
    return result;
  }
  response.participantIds.forEach((nationId, index) => {
    result.set(nationId, index);
  });
  return result;
}

export function participantLabelByNationId(response: BlitzPlanResponse | null | undefined): Map<number, Pick<BlitzNationRow, "nationName" | "allianceId" | "allianceName">> {
  const result = new Map<number, Pick<BlitzNationRow, "nationName" | "allianceId" | "allianceName">>();
  if (!response) {
    return result;
  }
  response.participantIds.forEach((nationId, index) => {
    const allianceIndex = response.participantAllianceIndexes[index] ?? -1;
    result.set(nationId, {
      nationName: response.participantNames[index] ?? "",
      allianceId: allianceIndex >= 0 ? (response.allianceIds[allianceIndex] ?? 0) : 0,
      allianceName: allianceName(response, allianceIndex),
    });
  });
  return result;
}

export function plannerNationByParticipantIndex(response: BlitzPlanResponse, participantIndex: number): BlitzNationRow | null {
  if (participantIndex < 0 || participantIndex >= response.plannerNationCount) {
    return null;
  }

  const scalarOffset = participantIndex * PLANNER_SCALAR_STRIDE;
  const bitOffset = participantIndex * PLANNER_BIT_STRIDE;
  const unitOffset = participantIndex * plannerUnitStride();
  const unitCount = MILITARY_UNIT_LABELS.length;

  return {
    nationId: response.participantIds[participantIndex] ?? 0,
    nationName: response.participantNames[participantIndex] ?? "",
    allianceId: response.allianceIds[response.participantAllianceIndexes[participantIndex] ?? -1] ?? 0,
    allianceName: allianceName(response, response.participantAllianceIndexes[participantIndex] ?? -1),
    sideOrdinal: response.plannerScalarLanes[scalarOffset] ?? 0,
    cities: response.plannerScalarLanes[scalarOffset + 1] ?? 0,
    avgInfraCents: response.plannerScalarLanes[scalarOffset + 2] ?? 0,
    beigeTurns: response.plannerScalarLanes[scalarOffset + 3] ?? 0,
    vmTurns: response.plannerScalarLanes[scalarOffset + 4] ?? 0,
    inactiveMinutes: response.plannerScalarLanes[scalarOffset + 5] ?? 0,
    activityBp: response.plannerScalarLanes[scalarOffset + 6] ?? 0,
    loginDayChangeBp: response.plannerScalarLanes[scalarOffset + 7] ?? 0,
    weeklyActivityBp: response.plannerScalarLanes[scalarOffset + 8] ?? 0,
    freeOffensiveSlots: response.plannerScalarLanes[scalarOffset + 9] ?? 0,
    freeDefensiveSlots: response.plannerScalarLanes[scalarOffset + 10] ?? 0,
    maxOffensiveSlots: response.plannerScalarLanes[scalarOffset + 11] ?? 0,
    policyOrdinal: response.plannerScalarLanes[scalarOffset + 12] ?? 0,
    activeOrdinal: response.plannerScalarLanes[scalarOffset + 13] ?? 0,
    resetHourUtc: response.plannerScalarLanes[scalarOffset + 14] ?? -1,
    colorOrdinal: response.plannerScalarLanes[scalarOffset + 15] ?? -1,
    resetHourUtcFallback: ((response.plannerScalarLanes[scalarOffset + 16] ?? 0) & 0x1) === 1,
    projectBits: (response.plannerBitLanes[bitOffset] ?? 0) + ((response.plannerBitLanes[bitOffset + 1] ?? 0) * 2 ** 32),
    researchBits: response.plannerBitLanes[bitOffset + 2] ?? 0,
    unitsByMilitaryUnitOrdinal: laneSlice(response.plannerUnitLanes, unitOffset, unitCount),
    unitCapsByMilitaryUnitOrdinal: laneSlice(response.plannerUnitLanes, unitOffset + unitCount, unitCount),
    unitsBoughtTodayByMilitaryUnitOrdinal: laneSlice(response.plannerUnitLanes, unitOffset + (unitCount * 2), unitCount),
  };
}

export function plannerNationById(response: BlitzPlanResponse | null | undefined, nationId: number): BlitzNationRow | null {
  if (!response) {
    return null;
  }
  const participantIndex = response.participantIds.indexOf(nationId);
  return plannerNationByParticipantIndex(response, participantIndex);
}

export function plannerNationRows(response: BlitzPlanResponse | null | undefined): BlitzNationRow[] {
  if (!response) {
    return [];
  }
  const result: BlitzNationRow[] = [];
  for (let index = 0; index < response.plannerNationCount; index += 1) {
    const row = plannerNationByParticipantIndex(response, index);
    if (row) {
      result.push(row);
    }
  }
  return result;
}

export function existingWars(response: BlitzPlanResponse | null | undefined): BlitzExistingWar[] {
  if (!response) {
    return [];
  }
  const result: BlitzExistingWar[] = [];
  for (let offset = 0; offset + 1 < response.existingWarPairs.length; offset += 2) {
    const warIndex = offset / 2;
    const laneOffset = warIndex * EXISTING_WAR_STRIDE;
    const attackerIndex = response.existingWarPairs[offset] ?? -1;
    const defenderIndex = response.existingWarPairs[offset + 1] ?? -1;
    result.push({
      attackerNationId: response.participantIds[attackerIndex] ?? 0,
      defenderNationId: response.participantIds[defenderIndex] ?? 0,
      warId: response.existingWarLanes[laneOffset] ?? 0,
      startTurn: response.existingWarLanes[laneOffset + 1] ?? response.currentTurn,
      turnsLeft: response.existingWarLanes[laneOffset + 2] ?? 0,
      ...decodeCombatState(response.existingWarLanes[laneOffset + 3] ?? 0),
      ...decodeFlags(response.existingWarLanes[laneOffset + 4] ?? 0),
    });
  }
  return result;
}

export function pairLockouts(response: BlitzPlanResponse | null | undefined): BlitzPairLockout[] {
  if (!response) {
    return [];
  }
  const result: BlitzPairLockout[] = [];
  for (let offset = 0; offset + 1 < response.pairLockoutPairs.length; offset += 2) {
    const pairIndex = offset / 2;
    const lane = response.pairLockoutLanes[pairIndex] ?? 0;
    result.push({
      declarerNationId: response.participantIds[response.pairLockoutPairs[offset] ?? -1] ?? 0,
      targetNationId: response.participantIds[response.pairLockoutPairs[offset + 1] ?? -1] ?? 0,
      turnsRemaining: lane > 0 ? lane : 0,
      active: lane < 0,
    });
  }
  return result;
}

export function assignments(response: BlitzPlanResponse | null | undefined): BlitzAssignedWar[] {
  if (!response) {
    return [];
  }
  const result: BlitzAssignedWar[] = [];
  for (let offset = 0; offset + 1 < response.assignmentPairs.length; offset += 2) {
    const assignmentIndex = offset / 2;
    const laneOffset = assignmentIndex * ASSIGNMENT_STRIDE;
    result.push({
      declarerNationId: response.participantIds[response.assignmentPairs[offset] ?? -1] ?? 0,
      targetNationId: response.participantIds[response.assignmentPairs[offset + 1] ?? -1] ?? 0,
      warTypeOrdinal: response.assignmentLanes[laneOffset] ?? 0,
      sourceOrdinal: response.assignmentLanes[laneOffset + 1] ?? 0,
      initialAttackTypeOrdinal: response.assignmentLanes[laneOffset + 2] ?? -1,
    });
  }
  return result;
}

export function warnings(response: BlitzPlanResponse | null | undefined): BlitzWarning[] {
  if (!response) {
    return [];
  }
  const result: BlitzWarning[] = [];
  for (let offset = 0; offset + (WARNING_STRIDE - 1) < response.warningLanes.length; offset += WARNING_STRIDE) {
    const attackerIndex = response.warningLanes[offset + 1] ?? -1;
    const defenderIndex = response.warningLanes[offset + 2] ?? -1;
    result.push({
      codeOrdinal: response.warningLanes[offset] ?? 0,
      attackerNationId: attackerIndex >= 0 ? (response.participantIds[attackerIndex] ?? 0) : 0,
      defenderNationId: defenderIndex >= 0 ? (response.participantIds[defenderIndex] ?? 0) : 0,
      warId: response.warningLanes[offset + 3] ?? 0,
    });
  }
  return result;
}

export function diagnostics(response: BlitzPlanResponse | null | undefined): PlannerDiagnostic[] {
  if (!response) {
    return [];
  }
  const result: PlannerDiagnostic[] = [];
  for (let offset = 0; offset + (DIAGNOSTIC_STRIDE - 1) < response.diagnosticLanes.length; offset += DIAGNOSTIC_STRIDE) {
    const nationIndex = response.diagnosticLanes[offset + 3] ?? -1;
    result.push({
      codeOrdinal: response.diagnosticLanes[offset] ?? 0,
      severityOrdinal: response.diagnosticLanes[offset + 1] ?? 0,
      nationRoleOrdinal: response.diagnosticLanes[offset + 2] ?? 0,
      nationId: nationIndex >= 0 ? (response.participantIds[nationIndex] ?? 0) : 0,
    });
  }
  return result;
}

const enumNames = (key: string): readonly string[] => {
  const options = COMMANDS.options as Record<string, { options?: readonly string[] } | undefined>;
  return options[key]?.options ?? [];
};
const titleCaseEnum = (key: string): readonly string[] => enumNames(key).map(titleCaseFromIdentifier);

export const WAR_TYPE_LABELS = titleCaseEnum("WarType");
// Locutus rejects the legacy NUCLEAR bounty category as a declaration.
export const BLITZ_DECLARATION_WAR_TYPE_ORDINALS = enumNames("WarType").flatMap((name, ordinal) => name === "NUCLEAR" ? [] : [ordinal]);
export const ATTACK_TYPE_LABELS = titleCaseEnum("AttackType");
export const SUCCESS_TYPE_LABELS = titleCaseEnum("SuccessType");
export const WAR_POLICY_LABELS = titleCaseEnum("WarPolicy");
export const WAR_STATUS_NAMES = enumNames("WarStatus");
export const WAR_STATUS_LABELS = titleCaseEnum("WarStatus");
export const MILITARY_UNIT_LABELS = titleCaseEnum("MilitaryUnit");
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
