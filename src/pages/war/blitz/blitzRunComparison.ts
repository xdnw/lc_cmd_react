import { assignments, type BlitzAssignedWar, type BlitzPlanRequest, type BlitzPlanResponse } from "./blitzApi";
import type { BlitzPlannerState } from "./blitzState";

/** Keep at most two accepted runs. Draft edits never mutate these snapshots. */
export type AcceptedBlitzRun = {
  id: number;
  generation: number;
  request: BlitzPlanRequest;
  response: BlitzPlanResponse;
  state: BlitzPlannerState;
  excludedExistingWarIds: Set<number>;
  excludedOpeningKeys: Set<string>;
};

const key = (war: BlitzAssignedWar) => `${war.declarerNationId}:${war.targetNationId}`;
export type OpeningChange = {
  key: string;
  declarerId: number;
  targetId: number;
  previous: BlitzAssignedWar | null;
  latest: BlitzAssignedWar | null;
};
export function compareBlitzOpenings(previous: BlitzPlanResponse, latest: BlitzPlanResponse): OpeningChange[] {
  const before = new Map(assignments(previous).map(war => [key(war), war]));
  const after = new Map(assignments(latest).map(war => [key(war), war]));
  const changes: OpeningChange[] = [];
  for (const pair of new Set([...before.keys(), ...after.keys()])) {
    const previous = before.get(pair) ?? null;
    const latest = after.get(pair) ?? null;
    if (previous && latest && previous.warTypeOrdinal === latest.warTypeOrdinal) continue;
    const war = latest ?? previous!;
    changes.push({ key: pair, declarerId: war.declarerNationId, targetId: war.targetNationId, previous, latest });
  }
  return changes;
}

const equalArray = (a: readonly number[], b: readonly number[]) =>
  a.length === b.length && a.every((value, index) => value === b[index]);

/** Only compare scores as like-for-like when visible starting facts and scoring settings agree.
 * Hidden activity/stockpile/treaty context can still change between server calls. */
export function sameVisibleBlitzScenario(previous: AcceptedBlitzRun, latest: AcceptedBlitzRun): boolean {
  const settings = (run: AcceptedBlitzRun) => {
    const r = run.request;
    return [r.attackers, r.defenders, r.horizonTurns, r.objectiveOrdinal, r.sideModeOrdinal,
      r.rebuyModeOrdinal, r.turn1DeclarePolicyOrdinal, r.includeExistingWars, r.assume5553Buildings,
      r.stochasticSeed, r.currentTurnOverride, r.edits, r.excludedWarIds];
  };
  const a = previous.response, b = latest.response;
  return a.currentTurn === b.currentTurn && a.horizonTurns === b.horizonTurns &&
    a.plannerNationCount === b.plannerNationCount && JSON.stringify(settings(previous)) === JSON.stringify(settings(latest)) &&
    equalArray(a.participantIds, b.participantIds) &&
    equalArray(a.plannerScalarLanes, b.plannerScalarLanes) && equalArray(a.plannerBitLanes, b.plannerBitLanes) &&
    equalArray(a.plannerUnitLanes, b.plannerUnitLanes) && equalArray(a.existingWarPairs, b.existingWarPairs) &&
    equalArray(a.existingWarLanes, b.existingWarLanes) && equalArray(a.pairLockoutPairs, b.pairLockoutPairs) &&
    equalArray(a.pairLockoutLanes, b.pairLockoutLanes);
}
