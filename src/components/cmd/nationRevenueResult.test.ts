import { describe, expect, it } from "vitest";
import { returnedNationRevenue, ownCurrentRevenueNation, revenueDeficit, deficitCoverage } from "./nationRevenueResult";

const base = "Daily city revenue:```{MONEY=2,000,000, FOOD=-20, STEEL=3}```Converted total: $2,001,000\n" +
    "Military upkeep:```{MONEY=-1,000,000, GASOLINE=-.25}```\nTrade bonus: ```100,000```\n" +
    "Combined Total:```{MONEY=1,100,000, FOOD=-20, GASOLINE=-.25, STEEL=3}```Converted total: $1,100,321\n" +
    "Equilibrium taxrate: `8.75%`";
const parse = (content: string) => returnedNationRevenue([{content}]);
describe("nation revenue result", () => {
    it("retains exact returned converted totals and signed maps without re-pricing", () => {
        expect(parse(base)).toEqual({ cities: {money: 2000000, food: -20, steel: 3}, cityConverted: 2001000,
            military: {money: -1000000, gasoline: -.25}, trade: {money: 100000}, war: undefined,
            combined: {money: 1100000, food: -20, gasoline: -.25, steel: 3}, combinedConverted: 1100321, equilibrium: 8.75, warnings: [], originalMatches: true });
    });
    it("keeps additional messages or attachments in ordinary output", () => {
        expect(returnedNationRevenue([{ content: base }, { content: "Additional instructions" }])?.originalMatches).toBe(false);
        expect(returnedNationRevenue([{ content: base, files: { "notes.txt": "conditions" } }])?.originalMatches).toBe(false);
    });
    it("preserves positive raid profit, negative combined worth, and warnings", () => {
        const data = parse(base.replace("\nCombined Total:", "\nWar cost: ```{MONEY=50,000, STEEL=-10}```\nCombined Total:")
            .replace("$1,100,321", "$-999").replace("Equilibrium taxrate: `8.75%`", "`warn: Revenue is not sustainable`") +
            "\n`warn: 2 untaxable nations removed. Use 'includeUntaxable: True' to include them.`");
        expect(data?.war).toEqual({money: 50000, steel: -10});
        expect(data?.combinedConverted).toBe(-999);
        expect(data?.warnings).toHaveLength(2);
    });
    it("accepts explicit zero vectors; rejects partial, malformed and unrelated results", () => {
        expect(parse(base.replace("{MONEY=-1,000,000, GASOLINE=-.25}", "{}"))?.military).toEqual({});
        expect(parse(base.replace("GASOLINE=-.25", "GASOLINE=invalid"))).toBeUndefined();
        expect(parse(base.replace("STEEL=3", "UNKNOWN=3"))).toBeUndefined();
        expect(parse(base.replace("Converted total: $1,100,321", ""))).toBeUndefined();
        expect(parse("You do not have permission")).toBeUndefined();
    });
    it("only current exact own nation statements can compare its stockpile", () => {
        for (const nations of ["nation:42", "42", "https://politicsandwar.com/nation/id=42", ["nation:42"]])
            expect(ownCurrentRevenueNation({nations}, 42)).toBe(true);
        for (const nations of ["nation:41", "nation:42,nation:43", "aa:42", ["nation:42", "nation:43"]])
            expect(ownCurrentRevenueNation({nations}, 42)).toBe(false);
        expect(ownCurrentRevenueNation({nations:"nation:42", snapshotDate:"7d"}, 42)).toBe(false);
    });
    it("compares resource-specific daily deficits, including zero holdings, not converted income", () => {
        const deficit = revenueDeficit(parse(base)!.combined);
        expect(deficit).toEqual({food:20, gasoline:.25});
        expect(deficitCoverage(deficit, {money: 100000000, food:120})).toEqual([
            {key:"gasoline", daily:.25, available:0, days:0}, {key:"food", daily:20, available:120, days:6}]);
    });
});
