import { describe, expect, it } from "vitest";
import { bankAlertDraft, exactBankSubjects, bankRemovalScope } from "./bankAlerts";

describe("bank subscriptions", () => {
    it("qualifies each distinct typed ID, rejects mixed type, expressions and over 15 actual IDs", () => {
        expect(exactBankSubjects("nation", "1,nation:2,1")).toBe("nation:1,nation:2");
        expect(exactBankSubjects("alliance", "1,AA:2,AA:1")).toBe("AA:1,AA:2");
        expect(exactBankSubjects("nation", "nation:1,AA:1")).toBeNull();
        expect(exactBankSubjects("nation", "coalition:allies")).toBeNull();
        expect(exactBankSubjects("nation", Array.from({ length: 15 }, (_, i) => i+1).join(","))).not.toBeNull();
        expect(exactBankSubjects("nation", Array.from({ length: 16 }, (_, i) => i+1).join(","))).toBeNull();
        expect(exactBankSubjects("alliance", "*")).toBeNull();
    });
    it("submits normalized threshold/duration and distinct wildcard scope", () => {
        expect(bankAlertDraft("alliance", "12", "receive", "100m", "2d")).toEqual({
            nation_or_alliances: "AA:12", send_or_receive: "receive", amount: "100000000", duration: "timediff:172800000",
        });
        expect(bankAlertDraft("all", "", "receive", "0", "1h")?.nation_or_alliances).toBe("*");
        expect(bankAlertDraft("nation", "1", "send", "100m", "-2d")).toBeNull();
        expect(bankAlertDraft("nation", "1", "send", "no", "2d")).toBeNull();
        expect(bankRemovalScope("alerts bank unsubscribe", { nation_or_alliances: "*" })).toBe("all");
        expect(bankRemovalScope("alerts bank unsubscribe", { nation_or_alliances: "nation:1" })).toBe("subject");
        expect(bankRemovalScope("alerts trade unsubscribe", { resource: "*" })).toBeNull();
    });
});
