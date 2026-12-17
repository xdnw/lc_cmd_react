import { describe, expect, it } from "vitest";
import { blockadeRelatedNationIds, parseBlockadeResult } from "./blockadeResult";

const military = "``` 1200 ns | 10 🏙 |  20000 💂 |  1200 ⚙ |   500 ✈ |  100 ⛵ | 1 🗡 | 2 🛡``` ";
const footer = "`note: 3.4x ships for guaranteed IT (rounded up). 2x for 90%. see:`</simulate naval:123>";
const ally = (id: number, note?: string) => "**ALLY **Mira | ONLINE <https://politicsandwar.com/nation/id=" + id + "> | Copper Coast\n" + military + (note === undefined ? "" : "- Requested Blockade Broken: `" + note + "`\n") + "------\n";
const enemy = (id: number, my: number, other?: number) => "**Enemy**: <https://politicsandwar.com/nation/war/declare/id=" + id + "> | <https://politicsandwar.com/alliance/id=42>\n" + military + (other === undefined ? "" : "- Another attacker has " + other + "% to break blockade\n") + "- You have " + my + "% to break blockade\n";
const output = (content: string) => [{ content }];
describe("actual blockade finder result", () => {
    it("retains grouping, notes, low odds, optional other odds and raw exclusion IDs", () => {
        const parsed = parseBlockadeResult(output(ally(92001, "low resources") + enemy(92013, 89.5, 65) + "- enemy also blockading: 92002\n" + enemy(92014, 4) + "- 1 blockading not in range 92015\n\n" + ally(92002, "Funds wanted: {MONEY:1234}") + enemy(92013, 89.5) + "\n" + footer));
        expect(parsed?.map(g => [g.id, g.request, g.enemies.map(e => [e.id,e.odds,e.otherOdds])])).toEqual([[92001,"low resources",[[92013,89.5,65],[92014,4,undefined]]],[92002,"Funds wanted: {MONEY:1234}",[[92013,89.5,undefined]]]]);
        expect(parsed?.[0].enemies[0]).toMatchObject({ships:100, soldiers:20000, off:1, def:2, also:"92002"});
        expect(parsed?.[0].unavailable).toBe("- 1 blockading not in range 92015");
    });
    it("does not infer a request, or swallow unrecognized/partial output", () => {
        expect(parseBlockadeResult(output(ally(1) + enemy(2, 50) + footer))?.[0].request).toBeUndefined();
        expect(parseBlockadeResult([{content:"Please wait..."}, ...output(ally(1) + enemy(2, 50) + footer)])?.[0].id).toBe(1);
        expect(parseBlockadeResult([{content:"Other result"}, ...output(ally(1) + enemy(2, 50) + footer)])).toBeUndefined();
        expect(parseBlockadeResult(output("No allies are blockaded"))).toBeUndefined();
        expect(parseBlockadeResult(output(ally(1) + enemy(2, 50)))).toBeUndefined();
        expect(parseBlockadeResult(output(ally(1) + enemy(2, 150) + footer))).toBeUndefined();
        expect(parseBlockadeResult(output(ally(1) + enemy(2, 50) + "- new backend field\n" + footer))).toBeUndefined();
    });
});

it("resolves the exact collection syntax for excluded and additionally blockaded nations", () => {
    expect(blockadeRelatedNationIds("( 92003,92015 )")).toEqual([92003,92015]);
    expect(blockadeRelatedNationIds("92003")).toEqual([92003]);
    expect(blockadeRelatedNationIds("92003, invalid")).toBeUndefined();
});
