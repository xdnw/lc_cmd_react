import type { JSONValue } from "@/lib/internaltypes";

// Keep these indices local so the page rules stay testable without importing
// the full conflict table schema module and its layout side effects.
const CONFLICT_ID_INDEX = 0;
const CONFLICT_START_INDEX = 4;
const CONFLICT_END_INDEX = 5;

export function isOpenEndedTurn(turn: number): boolean {
    return turn < 0 || turn > 8.64e15 / 7200000;
}

function toFiniteNumber(value: JSONValue): number | null {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
}

export function compareConflictsByEndDateDesc(left: JSONValue[], right: JSONValue[]): number {
    const leftEnd = toFiniteNumber(left[CONFLICT_END_INDEX]);
    const rightEnd = toFiniteNumber(right[CONFLICT_END_INDEX]);
    const leftOngoing = leftEnd !== null && isOpenEndedTurn(leftEnd);
    const rightOngoing = rightEnd !== null && isOpenEndedTurn(rightEnd);

    if (leftOngoing !== rightOngoing) {
        return leftOngoing ? -1 : 1;
    }

    const normalizedLeftEnd = leftEnd ?? Number.NEGATIVE_INFINITY;
    const normalizedRightEnd = rightEnd ?? Number.NEGATIVE_INFINITY;
    if (normalizedLeftEnd !== normalizedRightEnd) {
        return normalizedRightEnd - normalizedLeftEnd;
    }

    const leftStart = toFiniteNumber(left[CONFLICT_START_INDEX]) ?? Number.NEGATIVE_INFINITY;
    const rightStart = toFiniteNumber(right[CONFLICT_START_INDEX]) ?? Number.NEGATIVE_INFINITY;
    if (leftStart !== rightStart) {
        return rightStart - leftStart;
    }

    const leftId = toFiniteNumber(left[CONFLICT_ID_INDEX]) ?? Number.NEGATIVE_INFINITY;
    const rightId = toFiniteNumber(right[CONFLICT_ID_INDEX]) ?? Number.NEGATIVE_INFINITY;
    return rightId - leftId;
}