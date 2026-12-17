import { describe, expect, it } from "vitest";
import { exactSpyEnemy, parseSpyCounterResult } from "./spyCounterResult";

const identity = (id: number, name = "Counter", alliance = 21) => "[" + name + "](<https://politicsandwar.com/nation/id=" + id + ">) | [" + (alliance ? "Copper Coast" : "AA:0") + "](<https://politicsandwar.com/alliance/id=" + alliance + ">)";
const enemy = "**Enemy:** " + identity(77, "Enemy", 0) + "\n**Spies: **24\n" +
    "``` 2350 ns | Online | 17 🏙 | 1700 🏗 | FORTRESS | 1🗡 | 2🛡`````` 280000 💂 | 9000 ⚙ | 1100 ✈ | 35 ⛵ | 20 🔎```";
const row = (id: number, operation = "SPIES (covert) with 48 spies (92.13% for $610,000.25net damage) killing 12.5 spies") => identity(id) + "\n" + operation + "\n";
const embed = (description: string) => ({ id: -123, timestamp: 1000, author: "1", embeds: [{title: "Recommended ops", description}], buttons: [] });
const progress = {content: "Please wait...", id: 1, timestamp: 999, author: "1", buttons: []};

describe("actual Counterspy result", () => {
    it("recognizes the complete web frame and keeps source order, owned and enemy counts separate", () => {
        const result = parseSpyCounterResult([progress, embed(row(42) + row(10, "SHIPS (normal) with 60 spies (90% for $-25,100.50net damage) killing .75 navy") + enemy)], 77);
        expect(result?.enemy).toEqual({ id: 77, name: "Enemy", allianceId: 0, alliance: "AA:0", spies: 24 });
        expect(result?.candidates.map(c => c.id)).toEqual([42, 10]);
        expect(result?.candidates[0]).toMatchObject({ ownedSpies: 48, odds: 92.13, netDamage: 610000.25, kills: 12.5, unit: "spies", operation: "SPIES", safety: "covert" });
        expect(result?.candidates[1]).toMatchObject({ ownedSpies: 60, odds: 90, netDamage: -25100.5, kills: .75, unit: "navy", operation: "SHIPS", safety: "normal" });
    });
    it("retains source cutoff results including rounded equality, zero and signed estimates", () => {
        const result = parseSpyCounterResult([embed(row(42, "SPIES (quick) with -1 spies (80% for $-.25net damage) killing -1.25 spies") + enemy)]);
        expect(result?.candidates[0]).toMatchObject({ ownedSpies: null, odds: 80, netDamage: -.25, kills: -1.25 });
        expect(parseSpyCounterResult([embed(enemy)], 77)?.candidates).toEqual([]);
    });
    it("recognizes up to nine source rows without resorting or trimming", () => {
        const ids = [50, 1, 4, 30, 21, 6, 78, 33, 22];
        const description = ids.map(id => row(id)).join("");
        expect(parseSpyCounterResult([embed(description + enemy)])?.candidates.map(c => c.id)).toEqual(ids);
        expect(parseSpyCounterResult([embed(description + row(100) + enemy)])).toBeNull();
    });
    it("preserves unfamiliar and error responses through raw fallback rather than pretending an empty recommendation", () => {
        const good = row(42) + enemy;
        for (const description of [good + "\nNote: extra information", good.replace("🔎", "?"), good.replace("12.5 spies", "12.5 tanks"), row(42) + good, row(77) + enemy, good.split("```")[0], good.replace("92.13%", "101%")]) {
            expect(parseSpyCounterResult([embed(description)])).toBeNull();
        }
        expect(parseSpyCounterResult([embed(good)], 99)).toBeNull();
        expect(parseSpyCounterResult([progress, {content: "Unknown enemy spies"}])).toBeNull();
        expect(parseSpyCounterResult([progress, {content: "No nations found"}])).toBeNull();
        expect(parseSpyCounterResult([progress, {content: "Enemy has no spies"}])).toBeNull();
        expect(parseSpyCounterResult([embed(good), {content: "Note: other details"}])).toBeNull();
        expect(parseSpyCounterResult([{...embed(good), success: false}])).toBeNull();
        expect(parseSpyCounterResult([{...embed(good), buttons: [{cmd: "anything"}]}])).toBeNull();
        expect(parseSpyCounterResult([{...embed(good), embeds: [...embed(good).embeds, {title: "Note"}]}])).toBeNull();
    });
    it("only binds known exact expert selectors, never guessing a name", () => {
        expect(exactSpyEnemy("https://politicsandwar.com/nation/id=77")).toBe(77);
        expect(exactSpyEnemy("nation:77")).toBe(77);
        expect(exactSpyEnemy("77")).toBe(77);
        expect(exactSpyEnemy("Enemy")).toBeUndefined();
        expect(exactSpyEnemy("https://politicsandwar.com.evil.test/nation/id=77")).toBeUndefined();
    });
});
