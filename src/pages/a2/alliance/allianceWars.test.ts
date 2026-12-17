import { describe, expect, it } from "vitest";
import type { WebSession, WebTable } from "@/lib/apitypes";
import { getPwUrl } from "@/lib/pwutil";
import { ALLIANCE_WAR_COLUMNS, adaptAllianceWars, allianceWarArgs, counterTarget, warStatusLabel, exactWarArgs, parseWarId, readExactWar, orientWar, orientExactWar, warPeriodBounds } from "./allianceWars";

function row(id: number, attAA: number, defAA: number, status: number | string = 0, attCurrent = attAA, defCurrent = defAA): unknown[] {
    return [id, id + 100, id + 200, attAA, defAA, status, 2, 1700000000000,
        "Attacker " + id, "Defender " + id, attCurrent, defCurrent, "AA " + attCurrent, "AA " + defCurrent];
}
function table(...rows: unknown[][]): WebTable { return { cells: [ALLIANCE_WAR_COLUMNS, ...rows] }; }
function guild(...ids: number[]): WebSession {
    return { guild: "123", guild_alliances: ids, expires: 0, delegates_to: 0, fa_server: 0, ma_server: 0 };
}

describe("alliance current wars", () => {
    it("always selects an actual alliance and current/peace-offered statuses", () => {
        expect(allianceWarArgs(42)).toMatchObject({
            coalition1: "AA:42", includeInactiveWars: "false",
            allowedWarStatuses: "ACTIVE,DEFENDER_OFFERED_PEACE,ATTACKER_OFFERED_PEACE",
            onlyOffensiveWars: "false", onlyDefensiveWars: "false",
        });
        expect(allianceWarArgs(42).columns).toContain("{getnation(attacker:true).getnation}");
        expect(() => allianceWarArgs(0)).toThrow();
        expect(() => allianceWarArgs(NaN)).toThrow();
    });

    it("requests an explicit, canonical nation group rather than alliance or ambiguous bare IDs", () => {
        expect(allianceWarArgs(42, [203, 101, 203]).coalition1).toBe("nation:101,nation:203");
        expect(allianceWarArgs(3).coalition1).toBe("AA:03");
        expect(() => allianceWarArgs(42, [])).toThrow();
        expect(() => allianceWarArgs(42, [101, NaN])).toThrow();
    });

    it("matches exact chosen participants even if their recorded war affiliation changed", () => {
        const former = row(1, 8, 77, 5, 42, 77);
        const defense = row(2, 77, 8, 5, 77, 42);
        const internal = row(3, 8, 8, 4, 42, 42);
        const unrelated = row(4, 42, 77);
        const group = [101, 202, 103, 203];
        const data = adaptAllianceWars(table(former, defense, internal, unrelated), 42, group);
        expect(data.wars.map(w => [w.id, w.direction, w.side.id, w.opponent.id, warStatusLabel(w)])).toEqual([
            [1, "Offensive", 101, 201, "Nation offered peace"],
            [2, "Defensive", 202, 102, "Opponent offered peace"],
            [3, "Internal", 103, 203, "Defender offered peace"],
        ]);
        expect(data.omitted).toBe(1);
        const [off, def, both] = data.wars;
        expect(counterTarget(off, 42, guild(42), new Set(group))).toBe(201);
        expect(counterTarget(def, 42, guild(42), new Set(group))).toBe(102);
        expect(counterTarget(both, 42, guild(42), new Set(group))).toBeNull();
        expect(counterTarget(off, 42, guild(77), new Set(group))).toBeNull();
        expect(counterTarget(off, 42, guild(42, 77), new Set(group))).toBeNull();
        expect(counterTarget(off, 42, guild(42), new Set([202]))).toBeNull();
        const moved = adaptAllianceWars(table(row(1, 42, 77, 0, 8, 77)), 42, [101]).wars[0];
        expect(counterTarget(moved, 42, guild(42), new Set([101]))).toBeNull();
    });

    it("compares recorded sides and recognizes pending peace without preserving an ended/unrelated war", () => {
        const data = adaptAllianceWars(table(row(1, 42, 77, 5), row(2, 77, 42, "ATTACKER_OFFERED_PEACE"),
            row(3, 42, 42, 4), row(4, 42, 77, 2), row(5, 8, 77), row(2, 77, 42)), 42);
        expect(data.wars.map(w => [w.id, w.direction, w.side.id, w.opponent.id, warStatusLabel(w)])).toEqual([
            [1, "Offensive", 101, 201, "Nation offered peace"],
            [2, "Defensive", 202, 102, "Opponent offered peace"],
            [3, "Internal", 103, 203, "Defender offered peace"],
        ]);
        expect(data.omitted).toBe(3);
        expect(data.partial).toBe(true);
    });

    it("does not turn current affiliation into the war affiliation or invent missing facts", () => {
        const changed = row(6, 42, 77, 0, 42, 88);
        changed[9] = null;
        changed[6] = 99;
        changed[7] = null;
        const data = adaptAllianceWars({ ...table(changed), errors: [{ row: 1, col: 9, msg: "Missing nation" }] }, 42);
        expect(data.wars[0].opponent).toMatchObject({ id: 206, name: "Nation #206", warAllianceId: 77, warAllianceName: "Alliance #77", currentAllianceId: 88 });
        expect(data.wars[0].type).toBeNull();
        expect(data.wars[0].started).toBeNull();
        expect(data.partial).toBe(true);
        expect(adaptAllianceWars(table(), 42)).toEqual({ wars: [], omitted: 0, partial: false });
        expect(() => adaptAllianceWars({ cells: [] }, 42)).toThrow();
        expect(() => adaptAllianceWars({ cells: [[...ALLIANCE_WAR_COLUMNS].reverse(), changed] }, 42)).toThrow();
    });

    it("binds the enemy nation explicitly only from registered guild wars; no same-guild or foreign page fallback", () => {
        const [off, def, internal, movedIn, movedOut, unaligned] = adaptAllianceWars(table(
            row(1, 42, 77), row(2, 77, 42), row(3, 42, 42),
            row(4, 42, 77, 0, 42, 42), row(5, 42, 77, 0, 88, 77), row(6, 42, 0),
        ), 42).wars;
        expect(counterTarget(off, 42, guild(42))).toBe(201);
        expect(counterTarget(def, 42, guild(42))).toBe(102);
        expect(counterTarget(unaligned, 42, guild(42))).toBe(206);
        for (const war of [internal, movedIn, movedOut]) expect(counterTarget(war, 42, guild(42))).toBeNull();
        expect(counterTarget(def, 42, guild(42, 77))).toBeNull();
        expect(counterTarget(def, 42, guild(77))).toBeNull();
        expect(counterTarget(def, 42, null)).toBeNull();
        expect(counterTarget(def, 77, guild(77))).toBeNull();
    });
});


describe("exact war entry and historical comparison", () => {
    it("normalizes only explicit war IDs and recognized P&W paths", () => {
        for (const input of ["93090", "war=93090", " " + getPwUrl("nation/war/timeline/war=93090") + " ", getPwUrl("war/id=93090")])
            expect(parseWarId(input)).toBe(93090);
        for (const input of ["0", "-1", "1,2", "2147483648", "AA:93090", "https://politicsandwar.com.evil.test/nation/war/timeline/war=93090", (getPwUrl("").includes("test.") ? "https://politicsandwar.com/" : "https://test.politicsandwar.com/") + "nation/war/timeline/war=93090", "https://user:secret@politicsandwar.com/nation/war/timeline/war=93090", "https://politicsandwar.com/nation/id=93090", "https://politicsandwar.com/nation/war/timeline/war=93090?key=x"])
            expect(parseWarId(input)).toBeNull();
        expect(exactWarArgs(93090)).toEqual({ type: "DBWar", selection_str: "93090", columns: ALLIANCE_WAR_COLUMNS });
    });

    it("requires a matching unique DBWar, including ended wars outside the active comparison", () => {
        const ended = row(1, 8, 77, 2, 42, 77);
        const exact = readExactWar(table(ended), 1)!;
        expect(exact.attacker).toMatchObject({ id: 101, warAllianceId: 8, currentAllianceId: 42 });
        expect(orientWar(exact, p => p.warAllianceId === 42)).toBeNull();
        expect(orientExactWar(exact, { allianceId: 42 })?.side.id).toBe(101);
        expect(orientExactWar(exact, { selected: new Set([201]), allianceId: 42 })?.side.id).toBe(201);
        expect(orientExactWar(exact, { member: 999, allianceId: 42 })).toBeNull();
        expect(orientExactWar(exact, { guildAlliances: [777] })).toBeNull();
        const member = orientWar(exact, p => p.id === 101)!;
        expect(member.direction).toBe("Offensive");
        expect(warStatusLabel(member)).toBe("Nation won");
        expect(counterTarget(member, 42, guild(42), new Set([101]))).toBeNull();
        expect(warStatusLabel(orientWar(exact, p => p.id === 201)!)).toBe("Opponent won");
        expect(readExactWar(table(), 1)).toBeNull();
        expect(() => readExactWar(table(ended), 2)).toThrow();
        expect(() => readExactWar(table(ended, ended), 1)).toThrow();
    });

    it("explicit history keeps the group and includes the entire selected UTC declaration days", () => {
        const period = { from: "2026-10-12", to: "2026-10-12" };
        expect(warPeriodBounds(period)).toEqual({ startTime: String(Date.parse("2026-10-12T00:00:00Z")), endTime: String(Date.parse("2026-10-12T23:59:59.999Z")) });
        expect(allianceWarArgs(42, [103, 101], period)).toMatchObject({ coalition1: "nation:101,nation:103", includeInactiveWars: "true", ...warPeriodBounds(period) });
        expect(allianceWarArgs(42, undefined, period)).not.toHaveProperty("allowedWarStatuses");
        expect(warPeriodBounds({ from: "2026-02-30", to: "2026-03-01" })).toBeNull();
        expect(warPeriodBounds({ from: "2026-10-13", to: "2026-10-12" })).toBeNull();
        const expired = row(1, 8, 77, 6, 42, 77), peace = row(3, 42, 77, 3);
        const wars = adaptAllianceWars(table(expired, peace), 42, [101, 103], period).wars;
        expect(wars.map(warStatusLabel)).toEqual(["Expired", "Peace"]);
        expect(wars.every(w => counterTarget(w, 42, guild(42), new Set([101, 103])) === null)).toBe(true);
        expect(adaptAllianceWars(table(expired, peace), 42, undefined, period).wars.map(w => w.id)).toEqual([3]);
    });
});
