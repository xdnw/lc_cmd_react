import { describe, expect, it } from "vitest";
import type { WebCurrentTreaties, WebSession, WebTable } from "@/lib/apitypes";
import { pendingTreatyArgs, readPendingTreatyResult, cancelCounterparty, readAllianceTreaties, readTreatyPartners, treatyActor, treatyActors, treatyDuration, treatyIdentityArgs, TREATY_IDENTITY_COLUMNS } from "./allianceTreaties";

const current: WebCurrentTreaties = { current_treaties: [
    { from_alliance_id: 11, to_alliance_id: 22, treaty_type: "MDP", turns_remaining: -1 },
    { from_alliance_id: 33, to_alliance_id: 11, treaty_type: "Protectorate", turns_remaining: 39 },
    { from_alliance_id: 55, to_alliance_id: 44, treaty_type: "NAP", turns_remaining: 12 },
    { from_alliance_id: 33, to_alliance_id: 11, treaty_type: "Protectorate", turns_remaining: 39 },
] };
describe("current alliance treaties", () => {
    it("preserves endpoints and duration, deduplicates a repeated treaty and batches only actual partners", () => {
        const result = readAllianceTreaties(current, 11);
        expect(result.partners).toEqual([
            { partnerId: 22, treaties: [{ fromId: 11, toId: 22, type: "MDP", turns: -1 }] },
            { partnerId: 33, treaties: [{ fromId: 33, toId: 11, type: "Protectorate", turns: 39 }] },
        ]);
        expect(treatyIdentityArgs(result.partners)).toEqual({
            type: "DBAlliance", selection_str: "AA:22,AA:33", columns: TREATY_IDENTITY_COLUMNS,
        });
        expect(readAllianceTreaties(current, 999).partners).toEqual([]);
        expect(treatyDuration(-1)).toBe("Permanent");
        expect(treatyDuration(39)).toBe("3d 6h");
        expect(treatyDuration(12)).toBe("1d");
        expect(treatyDuration(6)).toBe("12h");
    });
    it("fails malformed payloads and doesn't present invalid active rows as legitimate", () => {
        expect(() => readAllianceTreaties(undefined, 11)).toThrow();
        expect(readAllianceTreaties({ current_treaties: [
            { from_alliance_id: 11, to_alliance_id: 0, treaty_type: "NAP", turns_remaining: 3 },
            { from_alliance_id: 11, to_alliance_id: 22, treaty_type: "NAP", turns_remaining: -2 },
        ] }, 11)).toEqual({ partners: [], omitted: 2 });
    });
    it("only binds returned identity rows to the requested IDs, leaving absent partners unresolved", () => {
        const table = { cells: [TREATY_IDENTITY_COLUMNS, [33, "Third", "TH", "https://example.test/flag.png"],
            [44, "Unrelated", "", ""], [22, null, "", ""]], errors: [] } as WebTable;
        expect(readTreatyPartners(table, new Set([22, 33]))).toEqual(new Map([[33, {
            id: 33, name: "Third", acronym: "TH", flag: "https://example.test/flag.png",
        }]]));
        expect(() => readTreatyPartners({ cells: [["wrong"]] } as WebTable, new Set([22]))).toThrow();
    });
    it("selects only registered actors, with an explicit choice or useful contextual default", () => {
        const session: WebSession = { user: "123", user_valid: true, guild: "456", registered: true,
            alliance: 99, alliance_name: "Different account alliance", guild_alliances: [11], guild_alliances_names: ["Eleven"],
            expires: 1000, delegates_to: 0, fa_server: 0, ma_server: 0 };
        expect(treatyActor(treatyActors(session), 22, 99)).toEqual({ id: 11, name: "Eleven" });
        const actors = treatyActors({ ...session, guild_alliances: [11, 33, 11, 0], guild_alliances_names: ["Eleven", "Thirty-three"] });
        expect(actors).toEqual([{ id: 11, name: "Eleven" }, { id: 33, name: "Thirty-three" }]);
        expect(treatyActor(actors, 33, 11)?.id).toBe(33);
        expect(treatyActor(actors, 33, 11, 11)?.id).toBe(11);
        expect(treatyActor(actors, 99, 11)?.id).toBe(11);
        expect(treatyActor(actors, 99, 99, 100)).toBeNull();
        expect(treatyActors({ ...session, guild: undefined })).toEqual([]);
        expect(treatyActors({ ...session, user_valid: false })).toEqual([]);
        expect(treatyActors(null)).toEqual([]);
        expect(cancelCounterparty(11, 11, 33)).toBe(33);
        expect(cancelCounterparty(11, 33, 11)).toBe(33);
        expect(cancelCounterparty(11, 33, 22)).toBeNull();
    });
});

describe("pending treaty command inspection", () => {
    const frame = (description: string, title = "1 treaties") => {
        const raw = { embeds: [{ title, description }] };
        return { status: "output" as const, raw, messages: [raw] };
    };
    const incoming = "[PENDING] [Other](<https://politicsandwar.com/alliance/id=22>) | ODP -> [Our alliance](<https://politicsandwar.com/alliance/id=11>) (3d)";
    const outgoing = "[PENDING] [Our alliance](<https://politicsandwar.com/alliance/id=11>) | NAP -> [Third](<https://politicsandwar.com/alliance/id=33>)";
    it("asks only for pending offers for one explicit actor and retains direction and exact ids", () => {
        expect(pendingTreatyArgs(11)).toEqual({ alliances: "AA:11", treatyFilter: "#ispending" });
        expect(readPendingTreatyResult(frame(incoming + "\n" + outgoing + "\n", "2 treaties"), 11)).toEqual({
            kind: "offers", offers: [
                { from: { id: 22, name: "Other" }, to: { id: 11, name: "Our alliance" }, type: "ODP", expires: "3d" },
                { from: { id: 11, name: "Our alliance" }, to: { id: 33, name: "Third" }, type: "NAP", expires: undefined },
            ],
        });
    });
    it("does not treat empty output as confirmed absence, or unrecognized responses as actionable offers", () => {
        const raw = { content: "No treaties", success: true };
        expect(readPendingTreatyResult({ status: "success", raw, messages: [raw] }, 11)).toEqual({ kind: "inconclusive" });
        expect(readPendingTreatyResult(frame(incoming, "2 treaties"), 11)).toEqual({ kind: "output" });
        expect(readPendingTreatyResult(frame(incoming), 99)).toEqual({ kind: "output" });
        expect(readPendingTreatyResult(frame(incoming.replace("[PENDING] ", "")), 11)).toEqual({ kind: "output" });
        expect(readPendingTreatyResult(frame(incoming.replace("politicsandwar.com", "untrusted.example")), 11)).toEqual({ kind: "output" });
        expect(readPendingTreatyResult({ ...frame(incoming), status: "error" }, 11)).toEqual({ kind: "output" });
        expect(readPendingTreatyResult({ ...frame(incoming), interruption: "Interrupted" }, 11)).toEqual({ kind: "output" });
    });
});
