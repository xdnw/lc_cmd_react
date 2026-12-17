import { describe, expect, it } from "vitest";
import { fixedGrantGoalMatches, fixedGrantLabel, grantScopeLabel, fundingCost, fundingShortfall, growthGrantValue, quotedCash, shortfallWithdrawal } from "./growthFundingModel";
import type { GrantTemplateRow } from "./personalEconomyResults";
import { fundingRequestReason, requestedAmounts, submittedRequestId } from "./grantFundingRequestModel";
import type { CommandActionResult } from "./useCommandExecution";
const row = (type: string, terms: string): GrantTemplateRow => ({ type, terms, name: "GROWTH", access: "Grant Self" });

describe("applied upgrade funding", () => {
    it("uses exact resource quantities, not converted worth, and prepares only shortages", () => {
        expect(quotedCash("$1,234.56")).toBe(1234.56);
        expect(quotedCash("$1.2M")).toBeUndefined();
        expect(fundingCost({ MONEY: 200, STEEL: 32 })).toEqual({ money: 200, steel: 32 });
        expect(fundingCost({ MONEY: -1 })).toBeUndefined();
        expect(fundingCost({ UNKNOWN: 3 })).toBeUndefined();
        const missing = fundingShortfall({ money: 123.26, steel: 32, food: 12 }, { money: 100.01, steel: 50 });
        expect(shortfallWithdrawal(missing)).toEqual({ MONEY: "23.25", FOOD: "12" });
        expect(fundingShortfall({ money: 1.11 }, { money: 1.1 })).toEqual({ money: 0.01 });
        expect(shortfallWithdrawal({ money: 1.001 })).toEqual({ MONEY: "1.01" });
        expect(shortfallWithdrawal({ credits: 1 })).toBeUndefined();
    });
    it("translates city target to a bounded incremental count", () => {
        const template = row("CITY", "#cities>0 | c1-20");
        expect(growthGrantValue(template, { kind: "city", from: 15, target: 16 })).toBe("1");
        expect(growthGrantValue(template, { kind: "city", from: 15, target: 17 })).toBeUndefined();
        expect(growthGrantValue(template, { kind: "city", from: 7, target: 10 })).toBe("3");
        expect(growthGrantValue(template, { kind: "city", from: 20, target: 21 })).toBeUndefined();
        expect(growthGrantValue({ ...template, access: "Disabled" }, { kind: "city", from: 7, target: 8 })).toBeUndefined();
    });
    it("uses capped absolute levels without claiming a template can fund a selected city", () => {
        const template = row("INFRA", "@2,250 | new_cities=true");
        expect(growthGrantValue(template, { kind: "infra", target: 2100 })).toBe("2100");
        expect(growthGrantValue(template, { kind: "infra", target: 2100, cityId: 7 })).toBeUndefined();
        expect(growthGrantValue(template, { kind: "infra", target: 2100.25 })).toBeUndefined();
        expect(growthGrantValue(template, { kind: "infra", target: 2300 })).toBeUndefined();
        expect(growthGrantValue(row("LAND", "@2,000"), { kind: "land", target: 1900 })).toBe("1900");
    });
    it("presents configured project/research goals without exposing enum/map syntax", () => {
        expect(fixedGrantLabel(row("PROJECT", "#cities>=10 | SPACE_PROGRAM"))).toBe("Space Program");
        const research = row("RESEARCH", "{GROUND_CAPACITY=5, AIR_EFFICIENCY=3} (from zero)");
        expect(fixedGrantLabel(research)).toBe("Ground capacity 5 · Air efficiency 3");
        expect(grantScopeLabel(research)).toBe("From zero");
        expect(grantScopeLabel(research, "{GROUND_CAPACITY=5}")).toBeUndefined();
        expect(grantScopeLabel(row("RESEARCH", "{GROUND_CAPACITY=5}"), "{GROUND_CAPACITY=5} (from zero)")).toBe("From zero");
        expect(fixedGrantLabel(row("RESEARCH", "{GROUND_CAPACITY=5, GROUND_CAPACITY=6}"))).toBeUndefined();
        expect(grantScopeLabel(row("INFRA", "@2,000 | new_cities=true"))).toBe("Recent cities only");
        expect(grantScopeLabel(row("INFRA", "@2,000"))).toBeUndefined();
        expect(grantScopeLabel(row("LAND", "@2,000"))).toBe("Recent cities only");
    });
    it("does not pass a custom value for fixed project or research templates; fences changed fixed goals", () => {
        const project = { kind: "project", project: "SPACE_PROGRAM" } as const;
        expect(growthGrantValue(row("PROJECT", "SPACE_PROGRAM"), project)).toBe("");
        expect(growthGrantValue(row("PROJECT", "MILITARY_DOCTRINE"), project)).toBeUndefined();
        expect(fixedGrantGoalMatches(row("PROJECT", "SPACE_PROGRAM"), project, "MILITARY_DOCTRINE")).toBe(false);
        const research = { kind: "research", entries: [{ kind: "AIR_CAPACITY", from: 2, to: 3 }, { kind: "GROUND_CAPACITY", from: 1, to: 4 }] } as const;
        const template = row("RESEARCH", "{GROUND_CAPACITY=4, AIR_CAPACITY=3} (from zero)");
        expect(growthGrantValue(template, research)).toBe("");
        expect(fixedGrantGoalMatches(template, research, "{AIR_CAPACITY=3, GROUND_CAPACITY=4}")).toBe(true);
        expect(fixedGrantGoalMatches(template, research, "{AIR_CAPACITY=3, GROUND_CAPACITY=5}")).toBe(false);
        expect(growthGrantValue(row("RESEARCH", "{GROUND_CAPACITY=4}"), research)).toBeUndefined();
    });
});


describe("requesting the applied funding estimate", () => {
    it("keeps actual resource quantities, rounds need to valid hundredths, and binds the intended goal", () => {
        expect(requestedAmounts({ MONEY: 105.012, steel: 500 })).toEqual({ money: 105.02, steel: 500 });
        expect(requestedAmounts({ money: -2 })).toBeUndefined();
        expect(requestedAmounts({ credits: 2 })).toBeUndefined();
        expect(requestedAmounts({ money: 0 })).toBeUndefined();
        expect(fundingRequestReason("City 17", true, "For the next city")).toBe("City 17 · Stockpile shortfall · For the next city");
        expect(fundingRequestReason("Space Program", false, "")).toBe("Space Program");
    });
    it("requires an explicit request receipt, not generic command success", () => {
        const result: CommandActionResult = { status: "success", raw: {}, messages: [{ content: "Grant request #42 submitted.", success: true }] };
        expect(submittedRequestId(result)).toBe(42);
        expect(submittedRequestId({ ...result, interruption: "No response" })).toBeUndefined();
        expect(submittedRequestId({ ...result, status: "error" })).toBeUndefined();
        expect(submittedRequestId({ ...result, messages: [{ success: true }] })).toBeUndefined();
        expect(submittedRequestId({ ...result, messages: [{ content: "Requested estimate $42" }] })).toBeUndefined();
    });
});
