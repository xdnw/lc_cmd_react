// DBNation.getPosition() returns Rank.id, not the Java Rank enum ordinal.
// Keep the membership vocabulary shared with the native roster.
const ALLIANCE_POSITIONS = ["Unaffiliated", "Applicant", "Member", "Officer", "Heir", "Leader"] as const;

export function alliancePositionLabel(rank: number): string | undefined {
    return Number.isInteger(rank) && rank >= 0 && rank < ALLIANCE_POSITIONS.length
        ? ALLIANCE_POSITIONS[rank]
        : undefined;
}
