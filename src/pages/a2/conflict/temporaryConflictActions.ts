import type { CommandActionResult } from "@/components/cmd/useCommandExecution";
import type { WebVirtualConflict } from "@/lib/apitypes.d.ts";
import { parseTimestampMs } from "@/lib/temporal";
import { CONFLICT_COMMANDS } from "./conflictActions";

export const CREATE_TEMPORARY = CONFLICT_COMMANDS.createTempConflict;
export const DELETE_TEMPORARY = CONFLICT_COMMANDS.deleteConflict;

export type TemporaryConflictDraft = {
    col1: string;
    col2: string;
    start: string;
    end: string;
    ongoing: boolean;
};

export const TEMPORARY_TURN_MS = (process.env.TEST ? 1 : 2) * 60 * 60 * 1000;

// The native editor accepts concrete alliance identities, not expressions whose
// resolved sides might overlap on the server.
export function allianceId(value: string): number | null {
    const match = /^(?:aa:|alliance:)?([1-9]\d*)$/i.exec(value.trim());
    const id = match ? Number(match[1]) : NaN;
    return Number.isSafeInteger(id) && id > 0 && id <= 2147483647 ? id : null;
}

export function sideIds(value: string): number[] | null {
    if (!value.trim()) return [];
    const ids = value.split(",").map(allianceId);
    if (ids.some(id => id === null)) return null;
    return [...new Set(ids as number[])];
}

export function isOngoingConflictEnd(end: number | string): boolean {
    const value = Number(end);
    // ConflictEndpoints exposes Conflict.getEndMS(), which returns Java
    // Long.MAX_VALUE for an ongoing conflict. MessagePack int64 may be a string.
    return value < 0 || value > 8.64e15;
}

/** A compact recognition label, not a new server-side conflict name. */
export function coalitionLabel(ids: readonly number[], names: Readonly<Record<string, string>>): string {
    if (!ids.length) return "No alliances";
    const first = names[String(ids[0])] || `Alliance ${ids[0]}`;
    return ids.length === 1 ? first : `${first} +${ids.length - 1}`;
}

export function temporaryConflictLabel(info: WebVirtualConflict): string {
    const sides = info.alliances?.conflict_alliances?.["-1"];
    if (!sides || sides.length !== 2) return info.name;
    const names = info.alliances.alliance_names ?? {};
    return `${coalitionLabel(sides[0], names)} vs ${coalitionLabel(sides[1], names)}`;
}

export function formatConflictDate(raw: number | string, withTime = false): string {
    const value = Number(raw);
    if (isOngoingConflictEnd(value)) return "Ongoing";
    if (!Number.isFinite(value) || value <= 0) return "—";
    const date = new Date(value);
    return withTime ? date.toLocaleString() : date.toLocaleDateString(undefined, { dateStyle: "medium" });
}

export function formatConflictInterval(start: number, end: number): string {
    return start > 0 && end !== 0 ? `${formatConflictDate(start)} – ${formatConflictDate(end)}` : "—";
}

export function draftFromConflict(info: WebVirtualConflict): TemporaryConflictDraft {
    // Virtual conflicts are serialized under the internal numeric id -1.
    const sides = info.alliances?.conflict_alliances?.["-1"];
    const ongoing = isOngoingConflictEnd(info.end);
    return {
        col1: (sides?.[0] ?? []).map(id => `aa:${id}`).join(","),
        col2: (sides?.[1] ?? []).map(id => `aa:${id}`).join(","),
        start: `timestamp:${info.date}`,
        end: ongoing ? "" : `timestamp:${info.end}`,
        ongoing,
    };
}

export function validateTemporaryConflictDraft(draft: TemporaryConflictDraft): string | null {
    const a = sideIds(draft.col1), b = sideIds(draft.col2);
    if (!a?.length || !b?.length) return "Choose at least one alliance on each side.";
    const left = new Set(a);
    if (b.some(id => left.has(id))) return "An alliance cannot be on both sides.";
    const start = parseTimestampMs(draft.start);
    if (start == null || start <= 0) return "Choose a start date.";
    if (!draft.ongoing) {
        const end = parseTimestampMs(draft.end);
        if (end == null || Math.floor(end / TEMPORARY_TURN_MS) <= Math.floor(start / TEMPORARY_TURN_MS)) {
            return "Choose an end date at least one game turn after the start.";
        }
    }
    return null;
}

export function buildTemporaryCreateArgs(draft: TemporaryConflictDraft) {
    return {
        col1: sideIds(draft.col1)?.map(id => `aa:${id}`).join(",") ?? "",
        col2: sideIds(draft.col2)?.map(id => `aa:${id}`).join(",") ?? "",
        start: draft.start,
        ...(draft.ongoing ? {} : { end: draft.end }),
    };
}

export type ParticipantDateDraft = Record<string, { start: string; end: string }>;

export function participantDatesFromConflict(info: WebVirtualConflict): ParticipantDateDraft {
    return Object.fromEntries(Object.entries(info.participantWindows ?? {}).map(([id, window]) => [
        id, {
            start: window.startTurn == null ? "" : `timestamp:${Number(window.startTurn) * TEMPORARY_TURN_MS}`,
            end: window.endTurn == null ? "" : `timestamp:${Number(window.endTurn) * TEMPORARY_TURN_MS}`,
        },
    ]));
}

export function selectedParticipantIds(draft: TemporaryConflictDraft): number[] {
    return [...new Set([...(sideIds(draft.col1) ?? []), ...(sideIds(draft.col2) ?? [])])];
}

// Empty overrides inherit the comparison interval; only selected alliances are
// included in the write. Changing the common dates never silently clamps overrides.
export function buildParticipantWindows(draft: TemporaryConflictDraft, dates: ParticipantDateDraft) {
    const lower = parseTimestampMs(draft.start);
    const upper = draft.ongoing ? null : parseTimestampMs(draft.end);
    const startTurn = lower == null ? NaN : Math.floor(lower / TEMPORARY_TURN_MS);
    const endTurn = upper == null ? Infinity : Math.floor(upper / TEMPORARY_TURN_MS);
    const windows: Record<string, { startTurn: number | null; endTurn: number | null }> = {};
    for (const id of selectedParticipantIds(draft)) {
        const date = dates[id];
        if (!date || (!date.start && !date.end)) continue;
        const from = date.start ? parseTimestampMs(date.start) : null;
        const to = date.end ? parseTimestampMs(date.end) : null;
        const a = from == null ? null : Math.floor(from / TEMPORARY_TURN_MS);
        const b = to == null ? null : Math.floor(to / TEMPORARY_TURN_MS);
        const lo = a ?? startTurn, hi = b ?? endTurn;
        if ((date.start && a == null) || (date.end && b == null) || lo < startTurn || hi > endTurn || lo >= hi) {
            return { windows, invalidAlliance: id };
        }
        windows[id] = { startTurn: a, endTurn: b };
    }
    return { windows, invalidAlliance: null };
}

const VIRTUAL_ID = /^n\/([1-9]\d*)\/([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/i;

export function isTemporaryConflictId(value: string): boolean {
    return VIRTUAL_ID.test(value);
}

// The creation command returns a URL in ordinary output, not a structured
// receipt. Never infer the ID from list order or navigate to untrusted URLs.
export function createdTemporaryConflictId(result: CommandActionResult, owner: number): string | null {
    if (result.status !== "output" && result.status !== "success") return null;
    const ids = new Set<string>();
    for (const message of result.messages) {
        if (typeof message.content !== "string") continue;
        for (const match of message.content.matchAll(/https?:\/\/[^\s<>]+\/conflict\?id=([^\s<>&]+)/g)) {
            try {
                const id = decodeURIComponent(match[1]);
                const parsed = VIRTUAL_ID.exec(id);
                if (parsed && Number(parsed[1]) === owner) ids.add(id);
            } catch { /* malformed result link */ }
        }
    }
    return ids.size === 1 ? [...ids][0] : null;
}
