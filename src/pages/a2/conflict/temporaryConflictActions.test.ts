import { describe, expect, it } from "vitest";
import type { CommandActionResult } from "@/components/cmd/useCommandExecution";
import type { WebVirtualConflict } from "@/lib/apitypes.d.ts";
import { buildTemporaryCreateArgs, createdTemporaryConflictId, draftFromConflict, validateTemporaryConflictDraft, temporaryConflictLabel, TEMPORARY_TURN_MS, participantDatesFromConflict, buildParticipantWindows, formatConflictDate, formatConflictInterval } from "./temporaryConflictActions";

import { mapTemporaryConflictRows } from "./temporaryConflictTableSchema";

const id = "n/17/12345678-1234-4567-89ab-123456789abc";
const start = 1767225600000;
const original: WebVirtualConflict = {
    id, name: "Generated conflict", category: "GENERATED", date: start, end: -1, wiki: "", cb: "", status: "", posts: {},
    alliances: { conflict_alliances: { "-1": [[12, 13], [42]] }, alliance_names: { "12": "One", "13": "Two", "42": "Other" } },
};
const result = (content: string, status: CommandActionResult["status"] = "output"): CommandActionResult => ({
    status, raw: { content }, messages: [{ content }],
});

describe("temporary comparison draft", () => {
    it("recognizes inspected sides without replacing the exact conflict identity", () => {
        expect(temporaryConflictLabel(original)).toBe("One +1 vs Other");
        const renamed = { ...original, alliances: { ...original.alliances, alliance_names: { "42": "Other" } } };
        expect(temporaryConflictLabel(renamed)).toBe("Alliance 12 +1 vs Other");
        expect(renamed.id).toBe(id);
    });
    it("formats known comparison intervals without treating a missing end as ongoing", () => {
        expect(formatConflictDate("9223372036854775807")).toBe("Ongoing");
        expect(formatConflictInterval(start, -1)).toContain("Ongoing");
        expect(formatConflictInterval(start, 0)).toBe("—");
        expect(formatConflictInterval(0, -1)).toBe("—");
    });
    it("copies both sides and keeps an unset end absent, including the real Java long sentinel", () => {
        const wire = { ...original, end: "9223372036854775807" } as unknown as WebVirtualConflict;
        const draft = draftFromConflict(wire);
        expect(draft.ongoing).toBe(true);
        expect(buildTemporaryCreateArgs(draft)).toEqual({ col1: "aa:12,aa:13", col2: "aa:42", start: `timestamp:${start}` });
        expect(validateTemporaryConflictDraft(draft)).toBeNull();
    });
    it("rejects overlap, arbitrary expressions, empty sides and intervals that collapse to a single turn", () => {
        const draft = draftFromConflict(original);
        expect(validateTemporaryConflictDraft({ ...draft, col2: "AA:12" })).toMatch(/both sides/);
        expect(validateTemporaryConflictDraft({ ...draft, col2: "*" })).not.toBeNull();
        expect(validateTemporaryConflictDraft({ ...draft, col1: "" })).not.toBeNull();
        expect(validateTemporaryConflictDraft({ ...draft, ongoing: false, end: `timestamp:${start + 1}` })).not.toBeNull();
        expect(validateTemporaryConflictDraft({ ...draft, ongoing: false, end: `timestamp:${start + TEMPORARY_TURN_MS}` })).toBeNull();
    });
    it("round-trips inherited and overridden participant dates, keeping only reviewed alliances", () => {
        const turn = Math.floor(start / TEMPORARY_TURN_MS);
        const info = { ...original, revision: "rev1", participantWindows: {
            "12": { startTurn: turn + 1, endTurn: null },
            "13": { startTurn: null, endTurn: turn + 3 },
        } };
        const dates = participantDatesFromConflict(info);
        const draft = draftFromConflict(info);
        expect(buildParticipantWindows(draft, dates)).toEqual({ windows: info.participantWindows, invalidAlliance: null });
        const removed = { ...draft, col1: "aa:12" };
        expect(buildParticipantWindows(removed, dates)).toEqual({
            windows: { "12": info.participantWindows["12"] }, invalidAlliance: null,
        });
        expect(buildParticipantWindows({ ...removed, start: `timestamp:${(turn + 2) * TEMPORARY_TURN_MS}` }, dates).invalidAlliance).toBe(12);
        expect(buildParticipantWindows(removed, { ...dates, "12": { start: "", end: "" } })).toEqual({ windows: {}, invalidAlliance: null });
    });
    it("keeps complete identity and drops malformed list metadata", () => {
        const uuid = id.split("/")[2];
        const result = mapTemporaryConflictRows([{ nationId: 17, uuid, dateModified: start }, { nationId: 17, uuid: "bad-id", dateModified: start }]);
        expect(result.rows.map(row => row.commandConflictRef)).toEqual([id]);
        expect(result.droppedRows).toBe(1);
    });
    it("accepts only a completed returned ID owned by the current nation", () => {
        const content = `https://wars.locutus.link/conflict?id=${id}\nNote: Generated conflicts do NOT auto update.`;
        expect(createdTemporaryConflictId(result(content), 17)).toBe(id);
        expect(createdTemporaryConflictId(result(content), 18)).toBeNull();
        expect(createdTemporaryConflictId(result(content, "unknown"), 17)).toBeNull();
        expect(createdTemporaryConflictId(result("Created successfully"), 17)).toBeNull();
        expect(createdTemporaryConflictId(result(content + "\nhttps://wars.locutus.link/conflict?id=n/17/12345678-1234-4567-89ab-123456789abd"), 17)).toBeNull();
    });
});
