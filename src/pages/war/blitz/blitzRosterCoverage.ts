import type { BlitzNationRow } from "./blitzApi";
import type { DirectedWarFact, LocalLegality, LegalOpponentCounts } from "./blitzLegality";

export type RosterCoverageFilter = "all" | "no-openings" | "uncovered" | "eligible";
export type RelationFilter = "related" | "wars" | "eligible" | "outgoing" | "incoming";

export function buildRosterCoverage(rows: readonly BlitzNationRow[], facts: readonly DirectedWarFact[]) {
  const sideById = new Map(rows.map(row => [row.nationId, row.sideOrdinal]));
  const outgoingOpening = new Set<number>();
  const covered = new Set<number>();
  for (const fact of facts) {
    const side = sideById.get(fact.declarerNationId);
    const targetSide = sideById.get(fact.targetNationId);
    // A war with an outsider or a same-side nation uses a slot, but doesn't
    // cover a target on the other selected side.
    if (side === undefined || targetSide === undefined || side === targetSide) continue;
    covered.add(fact.targetNationId);
    if (fact.source === "manual" || fact.source === "assignment") outgoingOpening.add(fact.declarerNationId);
  }
  return { outgoingOpening, covered };
}

export function rosterCoverageCounts(
  rows: readonly BlitzNationRow[],
  coverage: ReturnType<typeof buildRosterCoverage>,
  legalOpponentCounts: ReadonlyMap<number, LegalOpponentCounts>,
) {
  const counts = { all: rows.length, "no-openings": 0, uncovered: 0, eligible: 0 };
  for (const row of rows) {
    if (!coverage.outgoingOpening.has(row.nationId)) counts["no-openings"]++;
    if (!coverage.covered.has(row.nationId)) counts.uncovered++;
    if (legalOpponentCounts.get(row.nationId)?.either) counts.eligible++;
  }
  return counts;
}

export function filterRoster(
  rows: readonly BlitzNationRow[],
  filter: RosterCoverageFilter,
  coverage: ReturnType<typeof buildRosterCoverage>,
  legalOpponentCounts: ReadonlyMap<number, LegalOpponentCounts>,
): readonly BlitzNationRow[] {
  if (filter === "all") return rows;
  return rows.filter(row => filter === "no-openings"
    ? !coverage.outgoingOpening.has(row.nationId)
    : filter === "uncovered"
      ? !coverage.covered.has(row.nationId)
      : !!legalOpponentCounts.get(row.nationId)?.either);
}

export function relatedRoster(
  rows: readonly BlitzNationRow[],
  focusedNationId: number,
  filter: RelationFilter,
  warsById: ReadonlyMap<number, readonly number[]>,
  legality: Pick<LocalLegality, "isLegal">,
): readonly BlitzNationRow[] {
  const wars = new Set(warsById.get(focusedNationId) ?? []);
  return rows.filter(row => {
    if (filter === "wars") return wars.has(row.nationId);
    if (filter === "outgoing") return legality.isLegal(focusedNationId, row.nationId);
    if (filter === "incoming") return legality.isLegal(row.nationId, focusedNationId);
    return (filter === "related" && wars.has(row.nationId)) || legality.isLegal(focusedNationId, row.nationId) || legality.isLegal(row.nationId, focusedNationId);
  });
}

