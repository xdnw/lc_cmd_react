import {
  assignments as decodeAssignments,
  existingWars as decodeExistingWars,
  pairLockouts as decodePairLockouts,
  plannerNationById,
  plannerNationRows,
  type BlitzAssignedWar,
  type BlitzExistingWar,
  type BlitzNationRow,
  type BlitzPairLockout,
  type BlitzPlanResponse,
  type BlitzReplayTrace,
  type BlitzObjectiveSummary,
} from "./blitzApi";

type CompactResponseOptions = {
  currentTurn: number;
  horizonTurns: number;
  rows: readonly BlitzNationRow[];
  existingWars?: readonly BlitzExistingWar[];
  pairLockouts?: readonly BlitzPairLockout[];
  assignments?: readonly BlitzAssignedWar[];
  warningLanes?: readonly number[];
  diagnosticLanes?: readonly number[];
  objective?: BlitzObjectiveSummary | null;
  trace?: BlitzReplayTrace | null;
};

const PLANNER_SCALAR_STRIDE = 17;

export function packCombatState(attackerMaps: number, defenderMaps: number, attackerResistance: number, defenderResistance: number): number {
  return (attackerMaps & 0xF)
    | ((defenderMaps & 0xF) << 4)
    | ((attackerResistance & 0x7F) << 8)
    | ((defenderResistance & 0x7F) << 15);
}

export function packFlags(
  warTypeOrdinal: number,
  statusOrdinal: number,
  groundControlOwnerOrdinal: number,
  airSuperiorityOwnerOrdinal: number,
  blockadeOwnerOrdinal: number,
  attackerFortified = false,
  defenderFortified = false,
): number {
  let flags = (warTypeOrdinal & 0x3F)
    | ((statusOrdinal & 0x1F) << 6)
    | ((groundControlOwnerOrdinal & 0x3) << 11)
    | ((airSuperiorityOwnerOrdinal & 0x3) << 13)
    | ((blockadeOwnerOrdinal & 0x3) << 15);
  if (attackerFortified) flags |= (1 << 17);
  if (defenderFortified) flags |= (1 << 18);
  return flags;
}

export function createCompactResponse(options: CompactResponseOptions): BlitzPlanResponse {
  const sortedRows = [...options.rows].sort((left, right) => left.nationId - right.nationId);
  const allianceIds = Array.from(new Set(sortedRows.map((row) => row.allianceId).filter((allianceId) => allianceId > 0))).sort((left, right) => left - right);
  const allianceNames = allianceIds.map((allianceId) => sortedRows.find((row) => row.allianceId === allianceId)?.allianceName ?? `Alliance ${allianceId}`);
  const allianceIndexById = new Map(allianceIds.map((allianceId, index) => [allianceId, index]));
  const participantIndexByNationId = new Map(sortedRows.map((row, index) => [row.nationId, index]));
  const unitCount = sortedRows[0]?.unitsByMilitaryUnitOrdinal.length ?? 0;

  const plannerScalarLanes = sortedRows.flatMap((row) => [
    row.sideOrdinal,
    row.cities,
    row.avgInfraCents,
    row.beigeTurns,
    row.vmTurns,
    row.inactiveMinutes,
    row.activityBp,
    row.loginDayChangeBp,
    row.weeklyActivityBp,
    row.freeOffensiveSlots,
    row.freeDefensiveSlots,
    row.maxOffensiveSlots,
    row.policyOrdinal,
    row.activeOrdinal,
    row.resetHourUtc,
    row.colorOrdinal,
    row.resetHourUtcFallback ? 0x1 : 0,
  ]);

  const plannerBitLanes = sortedRows.flatMap((row) => {
    const projectBitsLow32 = row.projectBits >>> 0;
    const projectBitsHigh32 = Math.floor(row.projectBits / 2 ** 32) >>> 0;
    return [projectBitsLow32, projectBitsHigh32, row.researchBits];
  });

  const plannerUnitLanes = sortedRows.flatMap((row) => [
    ...row.unitsByMilitaryUnitOrdinal,
    ...row.unitCapsByMilitaryUnitOrdinal,
    ...row.unitsBoughtTodayByMilitaryUnitOrdinal,
  ]);

  const existingWars = options.existingWars ?? [];
  const existingWarPairs = existingWars.flatMap((war) => [
    participantIndexByNationId.get(war.attackerNationId) ?? -1,
    participantIndexByNationId.get(war.defenderNationId) ?? -1,
  ]);
  const existingWarLanes = existingWars.flatMap((war) => [
    war.warId,
    war.startTurn,
    war.turnsLeft,
    packCombatState(war.attackerMaps, war.defenderMaps, war.attackerResistance, war.defenderResistance),
    packFlags(
      war.warTypeOrdinal,
      war.statusOrdinal,
      war.groundControlOwnerOrdinal,
      war.airSuperiorityOwnerOrdinal,
      war.blockadeOwnerOrdinal,
      war.attackerFortified,
      war.defenderFortified,
    ),
  ]);

  const pairLockouts = options.pairLockouts ?? [];
  const pairLockoutPairs = pairLockouts.flatMap((lockout) => [
    participantIndexByNationId.get(lockout.declarerNationId) ?? -1,
    participantIndexByNationId.get(lockout.targetNationId) ?? -1,
  ]);
  const pairLockoutLanes = pairLockouts.map((lockout) => (lockout.active ? -1 : lockout.turnsRemaining));

  const assignments = options.assignments ?? [];
  const assignmentPairs = assignments.flatMap((assignment) => [
    participantIndexByNationId.get(assignment.declarerNationId) ?? -1,
    participantIndexByNationId.get(assignment.targetNationId) ?? -1,
  ]);
  const assignmentLanes = assignments.flatMap((assignment) => [assignment.warTypeOrdinal, assignment.sourceOrdinal, assignment.initialAttackTypeOrdinal]);

  return {
    currentTurn: options.currentTurn,
    horizonTurns: options.horizonTurns,
    plannerNationCount: sortedRows.length,
    allianceIds,
    allianceNames,
    participantIds: sortedRows.map((row) => row.nationId),
    participantNames: sortedRows.map((row) => row.nationName),
    participantAllianceIndexes: sortedRows.map((row) => allianceIndexById.get(row.allianceId) ?? -1),
    plannerScalarLanes,
    plannerBitLanes,
    plannerUnitLanes,
    existingWarPairs,
    existingWarLanes,
    pairLockoutPairs,
    pairLockoutLanes,
    assignmentPairs,
    assignmentLanes,
    warningLanes: [...(options.warningLanes ?? [])],
    diagnosticLanes: [...(options.diagnosticLanes ?? [])],
    objective: options.objective ?? null,
    trace: options.trace ?? null,
  };
}

function rewriteCompactResponse(response: BlitzPlanResponse, rows: readonly BlitzNationRow[], overrides?: Partial<CompactResponseOptions>): BlitzPlanResponse {
  const rewritten = createCompactResponse({
    currentTurn: response.currentTurn,
    horizonTurns: response.horizonTurns,
    rows,
    existingWars: overrides?.existingWars ?? decodeExistingWars(response),
    pairLockouts: overrides?.pairLockouts ?? decodePairLockouts(response),
    assignments: overrides?.assignments ?? decodeAssignments(response),
    warningLanes: overrides?.warningLanes ?? response.warningLanes,
    diagnosticLanes: overrides?.diagnosticLanes ?? response.diagnosticLanes,
    objective: overrides?.objective ?? response.objective,
    trace: overrides?.trace ?? response.trace,
  });
  Object.assign(response, rewritten);
  return response;
}

export function replacePlannerNation(response: BlitzPlanResponse, nation: BlitzNationRow): BlitzPlanResponse {
  const rows = plannerNationRows(response).map((row) => row.nationId === nation.nationId ? nation : row);
  return rewriteCompactResponse(response, rows);
}

export function appendPlannerNations(response: BlitzPlanResponse, nations: readonly BlitzNationRow[]): BlitzPlanResponse {
  return rewriteCompactResponse(response, [...plannerNationRows(response), ...nations]);
}

export function setAssignments(response: BlitzPlanResponse, assignments: readonly BlitzAssignedWar[]): BlitzPlanResponse {
  return rewriteCompactResponse(response, plannerNationRows(response), { assignments });
}

export function setExistingWars(response: BlitzPlanResponse, existingWars: readonly BlitzExistingWar[]): BlitzPlanResponse {
  return rewriteCompactResponse(response, plannerNationRows(response), { existingWars });
}

export function setTrace(response: BlitzPlanResponse, trace: BlitzReplayTrace | null): BlitzPlanResponse {
  return rewriteCompactResponse(response, plannerNationRows(response), { trace });
}

export function plannerNation(response: BlitzPlanResponse, nationId: number): BlitzNationRow {
  const nation = plannerNationById(response, nationId);
  if (!nation) {
    throw new Error(`Planner nation ${nationId} not found`);
  }
  return nation;
}

export function withPlannerScalar(response: BlitzPlanResponse, nationId: number, scalarIndex: number, value: number): BlitzPlanResponse {
  const participantIndex = response.participantIds.indexOf(nationId);
  if (participantIndex < 0 || participantIndex >= response.plannerNationCount) {
    throw new Error(`Planner nation ${nationId} not found`);
  }
  response.plannerScalarLanes[(participantIndex * PLANNER_SCALAR_STRIDE) + scalarIndex] = value;
  return response;
}
