import { describe, expect, it } from "vitest";
import { parseCounterResult } from "./counterResult";

const facts = "\n``` 2350 ns |       1h2m 🕒 | 17 🏙 |  1700 🏗 | 280000 💂 |  9000 ⚙ |  1100 ✈ |   35 ⛵ | 1 🗡 | 2 🛡 | 0 🔍```";
const nation = (id: number, name: string, alliance = "Copper Coast") =>
    `<https://politicsandwar.com/nation/id=${id}> | ${name.padStart(16)} | ${alliance.padStart(16)}` + facts;
const enemy = "**Enemy: **" + nation(77, "Enemy", "Hostile Alliance") + "\n**Counters**\n";
const counter = "ONLINE | Rowan / `<@900000000000000202>` " + nation(21, "Northglass");
const second = "Kai / <@900000000000000203>" + nation(22, "Meridian Vale", "Other applicant beige:2h vm=4h");
const notes = "\n\n__**note:**__\n- Removed `1` nations in active wars\n- Filter applied";

describe("exact ranked counter response", () => {
    it("preserves rank, canonical IDs, actual emitted combat facts, Discord and notes", () => {
        const result = parseCounterResult([{ content: "Please wait..." }, { id: 17, timestamp: 1000, author: "900000000000000001", content: enemy + counter + "\n" + second + notes }], 77);
        expect(result?.enemy.id).toBe(77);
        expect(result?.candidates.map(n => n.id)).toEqual([21, 22]);
        expect(result?.candidates[0]).toMatchObject({
            name: "Northglass", alliance: "Copper Coast", score: 2350, active: "1h2m", activeSeconds: 3720,
            cities: 17, infra: 1700, soldiers: 280000, tanks: 9000, aircraft: 1100, ships: 35,
            off: 1, def: 2, spies: null, discord: "Rowan · ONLINE",
        });
        expect(result?.candidates[1]).toMatchObject({ alliance: "Other applicant beige:2h vm=4h", discord: "Kai" });
        expect(result?.notes).toEqual(["Removed `1` nations in active wars", "Filter applied"]);
    });

    it("supports the absent Discord prefix, zero activity and nonzero reported spies", () => {
        const row = nation(21, "Northglass").replace("1h2m", "0s").replace("0 🔍", "42 🔍");
        const result = parseCounterResult([{ content: enemy + row }], 77);
        expect(result?.candidates[0]).toMatchObject({ activeSeconds: 0, spies: 42 });
        expect(result?.candidates[0].discord).toBeUndefined();
    });

    it("falls back completely on wrong enemy, malformed rows, ambiguous results, errors or duplicated IDs", () => {
        const good = enemy + counter;
        expect(parseCounterResult([{ content: good }], 99)).toBeNull();
        expect(parseCounterResult([{ content: good + "\n" + nation(21, "Duplicate") }], 77)).toBeNull();
        expect(parseCounterResult([{ content: good + "\n" + nation(77, "Enemy") }], 77)).toBeNull();
        expect(parseCounterResult([{ content: good + "\nUnknown row" }], 77)).toBeNull();
        expect(parseCounterResult([{ content: good.replace("1100 ✈", "? ✈") }], 77)).toBeNull();
        expect(parseCounterResult([{ content: good }, { content: "Other result" }], 77)).toBeNull();
        expect(parseCounterResult([{ content: good, error: "Denied" }], 77)).toBeNull();
        expect(parseCounterResult([{ content: good, buttons: [{ cmd: "..." }] }], 77)).toBeNull();
        expect(parseCounterResult([{ content: "Please wait...", error: "Denied" }, { content: good }], 77)).toBeNull();
        expect(parseCounterResult([{ content: good, embed: { title: "Other content" } }], 77)).toBeNull();
        expect(parseCounterResult([{ content: enemy + "[Guess](https://politicsandwar.com/nation/id=21)" + facts }], 77)).toBeNull();
    });
    it("retains the source order for the full 25-result limit, never silently truncates", () => {
        const ids = Array.from({length: 25}, (_, i) => 200 - i);
        const content = enemy + ids.map(id => nation(id, "Nation " + id)).join("\n");
        expect(parseCounterResult([{ content }], 77)?.candidates.map(n => n.id)).toEqual(ids);
        expect(parseCounterResult([{ content: content + "\n" + nation(300, "Extra") }], 77)).toBeNull();
    });

});
