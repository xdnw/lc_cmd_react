import { describe, expect, it } from "vitest";
import { formatResourceMapText } from "@/components/ui/resourceMap";
import { amountFromBalance, bankResources, formatDraftAmount, parseWithdrawalPaste, readAmount, reviewDraft } from "./withdrawal";

describe("withdrawal amounts", () => {
    it("preserves current multi-resource and fractional amounts, excluding blanks and zeros", () => {
        expect(reviewDraft({ MONEY: "1250.50", FOOD: "20.25", STEEL: "0", OIL: "" })).toEqual({ MONEY: 1250.5, FOOD: 20.25 });
        expect(bankResources.map(resource => resource.key)).not.toContain("CREDITS");
        expect(bankResources.find(resource => resource.key === "FOOD")?.index).toBe(2);
    });
    it("rejects negative, over-precise, nonfinite, credit and unsupported inputs", () => {
        for (const value of ["-1", "0.001", "Infinity", "NaN", "1e7", "1,00", "1,000,00"]) expect(readAmount(value)).toBeNull();
        expect(readAmount("12,850,000.25")).toBe(12850000.25);
        expect(formatDraftAmount("12850000.25")).toBe("12,850,000.25");
        expect(formatDraftAmount("1,00")).toBe("1,00");
        expect(reviewDraft({ MONEY: "2", CREDITS: "1" })).toBeNull();
        expect(reviewDraft({ FOOD: "2", OTHER: "1" })).toBeNull();
    });
    it("accepts map/list pastes atomically and rejects duplicate or invalid entries", () => {
        expect(parseWithdrawalPaste("money=1500,food=20.25")).toEqual({ MONEY: "1500", FOOD: "20.25" });
        expect(parseWithdrawalPaste("{money=1,500.25,food=20}")).toEqual({ MONEY: "1500.25", FOOD: "20" });
        expect(parseWithdrawalPaste(formatResourceMapText({ money: 1500, food: 20.25 }))).toEqual({ MONEY: "1500", FOOD: "20.25" });
        expect(parseWithdrawalPaste('{"MONEY":200,"FOOD":3.5}')).toEqual({ MONEY: "200", FOOD: "3.5" });
        for (const input of ["money=2,MONEY=3", "{money=2,MONEY=3}", "{money=1", "money=1}", "{money=2,food=-3}", '{"FOOD":2,"FOOD":3}', "FOOD=4,CREDITS=3", "FOOD=5,OIL=-1", "FOOD=invalid", "FOOD="]) {
            expect(() => parseWithdrawalPaste(input)).toThrow();
        }
        expect(amountFromBalance(10.239)).toBe("10.23");
    });
});
