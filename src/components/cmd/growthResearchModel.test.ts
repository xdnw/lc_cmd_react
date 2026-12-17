import { describe, expect, it } from "vitest";
import {
    editResearchTarget, moveResearchTargetEarlier, readResearchNation, RESEARCH_NATION_COLUMNS, researchChoice, researchCostArgs,
    researchDraftFromCommand, researchNationArgs, researchResultMatch, researchTotal,
} from "./growthResearchModel";

const row = [7, true, 3, 1, 0, 2, 20, 4];
const nation = readResearchNation({ cells: [RESEARCH_NATION_COLUMNS, row] }, 7);

describe("research growth choice", () => {
    it("reads only matching nation and valid actual levels including zero and cap", () => {
        expect(researchNationArgs(7)).toEqual({
            type: "DBNation", selection_str: "https://politicsandwar.com/nation/id=7",
            columns: ["{getnation_id}", "{hasproject(project:MILITARY_DOCTRINE)}",
                "{getresearch(research:GROUND_EFFICIENCY)}", "{getresearch(research:AIR_EFFICIENCY)}",
                "{getresearch(research:NAVAL_EFFICIENCY)}", "{getresearch(research:GROUND_CAPACITY)}",
                "{getresearch(research:AIR_CAPACITY)}", "{getresearch(research:NAVAL_CAPACITY)}"],
        });
        expect(nation).toEqual({ doctrine: true, levels: { GROUND_EFFICIENCY: 3, AIR_EFFICIENCY: 1,
            NAVAL_EFFICIENCY: 0, GROUND_CAPACITY: 2, AIR_CAPACITY: 20, NAVAL_CAPACITY: 4 } });
        expect(() => readResearchNation({ cells: [RESEARCH_NATION_COLUMNS, [8, ...row.slice(1)]] }, 7)).toThrow();
        expect(() => readResearchNation({ cells: [RESEARCH_NATION_COLUMNS, [7, "true", ...row.slice(2)]] }, 7)).toThrow();
        expect(() => readResearchNation({ cells: [RESEARCH_NATION_COLUMNS, [7, true, 21, ...row.slice(3)]] }, 7)).toThrow();
        expect(() => readResearchNation({ cells: [RESEARCH_NATION_COLUMNS, row, row] }, 7)).toThrow();
    });

    it("preserves ordered explicit targets and binds the chosen nation without hypothetical start levels", () => {
        const imported = researchDraftFromCommand({
            end_level: "{NAVAL_CAPACITY=6,GROUND_EFFICIENCY=5,AIR_CAPACITY=20}",
            start_level: "{NAVAL_CAPACITY=1}", nation: "123", military_doctrine: "true",
        });
        expect(imported.unsupported).toBe(false);
        expect(imported.doctrine).toBe(true);
        const choice = researchChoice(nation.levels, imported.targets);
        expect(choice.upgrades).toEqual(4);
        expect(choice.entries).toEqual([{ kind: "NAVAL_CAPACITY", from: 4, to: 6 }, { kind: "GROUND_EFFICIENCY", from: 3, to: 5 }]);
        expect(researchCostArgs(7, choice, true)).toEqual({
            nation: "https://politicsandwar.com/nation/id=7",
            end_level: "{NAVAL_CAPACITY=6,GROUND_EFFICIENCY=5}", military_doctrine: "true",
        });
    });

    it("retains order when editing, deliberately reorders, and appends re-added targets", () => {
        let draft = researchDraftFromCommand({ end_level: "{NAVAL_CAPACITY=6,GROUND_EFFICIENCY=5}", military_doctrine: "false" });
        expect(draft.doctrine).toBe(false);
        let targets = editResearchTarget(draft.targets, nation.levels, "NAVAL_CAPACITY", "7");
        const args = () => researchCostArgs(7, researchChoice(nation.levels, targets), false);
        expect(args().end_level).toBe("{NAVAL_CAPACITY=7,GROUND_EFFICIENCY=5}");
        targets = moveResearchTargetEarlier(targets, nation.levels, "GROUND_EFFICIENCY");
        expect(args().end_level).toBe("{GROUND_EFFICIENCY=5,NAVAL_CAPACITY=7}");
        targets = editResearchTarget(targets, nation.levels, "GROUND_EFFICIENCY", "3");
        expect(args().end_level).toBe("{NAVAL_CAPACITY=7}");
        targets = editResearchTarget(targets, nation.levels, "GROUND_EFFICIENCY", "4");
        expect(args().end_level).toBe("{NAVAL_CAPACITY=7,GROUND_EFFICIENCY=4}");
        expect(args().military_doctrine).toBe("false");
    });

    it("does not silently lower levels, round targets, or partially import unsupported expressions", () => {
        expect(researchChoice(nation.levels, {}).upgrades).toBe(0);
        expect(researchChoice(nation.levels, { AIR_CAPACITY: "21", GROUND_CAPACITY: "1", AIR_EFFICIENCY: "2.5", NAVAL_CAPACITY: "" }).invalid)
            .toEqual(["AIR_CAPACITY", "GROUND_CAPACITY", "AIR_EFFICIENCY", "NAVAL_CAPACITY"]);
        expect(researchDraftFromCommand({ end_level: "{AIR_EFFICIENCY=2,BOGUS=3}" })).toMatchObject({ unsupported: true, targets: {} });
        expect(researchDraftFromCommand({ end_level: "{*=10}" })).toMatchObject({ unsupported: true, raw: "{*=10}" });
    });

    it("does not label a returned quote as the submitted upgrade when starting levels changed", () => {
        const choice = researchChoice(nation.levels, { GROUND_EFFICIENCY: "5", NAVAL_CAPACITY: "6" });
        expect(researchResultMatch("**NAVAL_CAPACITY:** 4 -> 6: worth ~$10\n**GROUND_EFFICIENCY:** 3 -> 5: worth ~$20", choice)).toBe(false);
        expect(researchResultMatch("**GROUND_EFFICIENCY:** 3 -> 5: worth ~$20\n**NAVAL_CAPACITY:** 4 -> 6: worth ~$10", choice)).toBe(true);
        expect(researchResultMatch("**GROUND_EFFICIENCY:** 4 -> 5: worth ~$10\n**NAVAL_CAPACITY:** 4 -> 6: worth ~$20", choice)).toBe(false);
        expect(researchResultMatch("No research upgrades specified", choice)).toBeUndefined();
    });

    it("recognizes complete actual resource totals and keeps unrecognized command responses native", () => {
        const output = "**GROUND_EFFICIENCY:** 3 -> 5: worth ~$12,345\n- cost: `{MONEY=1,000}`\n\n**Total Cost:** worth~$12,345.5\n- cost: `{MONEY=1,000, FOOD=200, GASOLINE=40, MUNITIONS=40, STEEL=40, ALUMINUM=60}`\n";
        expect(researchTotal(output)).toMatchObject({ worth: "$12,345.5", resources: { money: 1000, food: 200, gasoline: 40, munitions: 40, steel: 40, aluminum: 60 } });
        expect(researchTotal("No research upgrades specified")).toBeUndefined();
        expect(researchTotal("**Total Cost:** worth~$100\n- cost: `{MONEY=12, BOGUS=3}`\n")).toBeUndefined();
        expect(researchTotal("**Total Cost:** worth~$100\n- cost: `{MONEY=oops}`")).toBeUndefined();
    });
});
