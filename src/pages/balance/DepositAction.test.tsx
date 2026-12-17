import { describe, expect, it } from "vitest";
import { returnedDepositLink, selfDepositArgs } from "./DepositAction";
import { depositAmountMap, parseDepositPaste } from "./depositAmounts";
import { readHeldFunds } from "./HeldFunds";
import type { CommandActionResult } from "@/components/cmd/useCommandExecution";

describe("self deposit", () => {
    it("binds the session nation and excludes other recipients, sheet, force and reserve args in exact mode", () => {
        expect(selfDepositArgs(42, "amount", {
            nations: "*", force: "true", sheetAmounts: "sheet:example",
            amount: "{MONEY=100.25,FOOD=5}", keepTotal: "{MONEY=5}",
            rawsDays: "5", note: "DEPOSIT", useApi: "true",
        })).toEqual({ nations: "nation:42", amount: "{MONEY=100.25,FOOD=5}", note: "DEPOSIT", useApi: "true" });
    });
    it("requires a meaningful selection and refuses invalid amounts, including credits", () => {
        for (const amount of ["", "{MONEY=0}", "{MONEY=-1}", "{CREDITS=10}", "{FOOD=NaN}", "{MONEY=1,MONEY=2}"]) {
            expect(selfDepositArgs(42, "amount", { amount })).toBeNull();
        }
        expect(selfDepositArgs(42, "reserve", {})).toBeNull();
        expect(selfDepositArgs(42, "reserve", { rawsDays: "0.05" })).toBeNull();
        expect(selfDepositArgs(42, "reserve", { unitResources: "{SOLDIER=2147483648}" })).toBeNull();
    });
    it("preserves combinable reserve rules and only sends their dependent switches", () => {
        expect(selfDepositArgs(42, "reserve", {
            amount: "{MONEY=10}", keepWarchestFactor: "1", rawsDays: "5",
            raws_days_by_resource: "{OIL=2}", keepPerCity: "{STEEL=100}",
            keepTotal: "{MONEY=200000}", unitResources: "{SOLDIER=1000}", units_no_cash: "true",
            rawsNoCash: "true", rawsNoDailyCash: "true", dm: "true", customMessage: "my reminder",
        })).toEqual({
            nations: "nation:42", keepWarchestFactor: "1", rawsDays: "5",
            raws_days_by_resource: "{OIL=2}", keepPerCity: "{STEEL=100}",
            keepTotal: "{MONEY=200000}", unitResources: "{SOLDIER=1000}", units_no_cash: "true",
            rawsNoCash: "true", dm: "true", customMessage: "my reminder",
        });
        expect(selfDepositArgs(42, "reserve", { keepWarchestFactor: "1", rawsNoCash: "true", units_no_cash: "true", customMessage: "x" }))
            .toEqual({ nations: "nation:42", keepWarchestFactor: "1" });
        expect(selfDepositArgs(42, "reserve", { keepWarchestFactor: "3" })).toEqual({ nations: "nation:42", keepWarchestFactor: "3" });
    });
    it("binds a positive warchest multiplier without omitting invalid selected rules", () => {
        for (const [input, normalized] of [["0.5", "0.5"], ["2", "2"], ["1/2", "0.5"], ["1.25", "1.25"]]) {
            expect(selfDepositArgs(42, "reserve", { keepWarchestFactor: input, keepTotal: "{MONEY=200000}" }))
                .toEqual({ nations: "nation:42", keepWarchestFactor: normalized, keepTotal: "{MONEY=200000}" });
        }
        for (const input of ["", "0", "-1", "2..5", "Infinity", "NaN", "1e999"]) {
            expect(selfDepositArgs(42, "reserve", { keepWarchestFactor: input, rawsDays: "5" })).toBeNull();
        }
        expect(selfDepositArgs(42, "reserve", { keepWarchestFactor: undefined, rawsDays: "5" }))
            .toEqual({ nations: "nation:42", rawsDays: "5" });
        expect(selfDepositArgs(42, "amount", { keepWarchestFactor: "2..5", amount: "{MONEY=100}" }))
            .toEqual({ nations: "nation:42", amount: "{MONEY=100}" });
    });
    it("uses only a completed source-shaped game URL, preserving server quantities and escaping legacy notes", () => {
        const response = (content: string, status: CommandActionResult["status"] = "success"): CommandActionResult =>
            ({ status, raw: { content }, messages: [{ content }] });
        const deposit = "https://politicsandwar.com/alliance/id=25&display=bank&d_money=100.25&d_food=5";
        expect(returnedDepositLink(response("- **deposit url**: <" + deposit + ">"))).toBe(deposit);
        expect(returnedDepositLink(response("- **deposit url**: <https://politicsandwar.com/alliance/id=25&display=bank&d_note=#deposit&d_money=100>")))
            .toBe("https://politicsandwar.com/alliance/id=25&display=bank&d_note=%23deposit&d_money=100");
        expect(returnedDepositLink(response("- **deposit url**: <" + deposit + ">", "unknown"))).toBeUndefined();
        expect(returnedDepositLink(response("- **deposit url**: <https://other.example/alliance/id=25&display=bank>"))).toBeUndefined();
        expect(returnedDepositLink(response("Deposit worth $100", "action"))).toBeUndefined();
    });
});

describe("bank deposit amount column", () => {
    it("uses the deposit's shared double parser rather than the withdrawal cents law", () => {
        expect(depositAmountMap({ MONEY: "1.25m", FOOD: "0.125" })).toBe("{MONEY=1250000,FOOD=0.125}");
        expect(depositAmountMap({ MONEY: "2..5", FOOD: "1" })).toBeNull();
        expect(depositAmountMap({ MONEY: "-1" })).toBeNull();
        expect(depositAmountMap({ CREDITS: "1" })).toBeNull();
        expect(depositAmountMap({ MONEY: "" })).toBe("");
    });
    it("replaces amounts only after validating all pasted entries", () => {
        expect(parseDepositPaste('{money=1,000.25,food=0.125}')).toEqual({ MONEY: "1,000.25", FOOD: "0.125" });
        expect(parseDepositPaste('{"money":1000,"food":2}')).toEqual({ MONEY: "1,000", FOOD: "2" });
        for (const value of ["{money=1,MONEY=2}", "{money=1,credits=2}", "{money=1,food=2..5}", "{money=1,food=-1}"]) {
            expect(() => parseDepositPaste(value)).toThrow();
        }
    });
});

describe("own held funds", () => {
    const response = (description: string, receiver = "nation:42", offered = true): CommandActionResult => {
        const raw = { embeds: [{ title: "Deposits for: Test nation", description }], buttons: offered ? [
            { label: "withdraw escrow", cmd: "=" + JSON.stringify({ "": "modal create", command: "escrow withdraw", arguments: "amount", defaults: JSON.stringify({ receiver }) }) },
        ] : [] };
        return { status: "output", raw, messages: [raw] };
    };
    const deposit = "**`#DEPOSIT`** worth $1,000\n" + "```{MONEY=1,000}```\n";
    const escrow = "**[/escrow withdraw](https://locutus.link/command/escrow/withdraw):** worth: $90 expires: <t:2000000000:R>\n" + "```{MONEY=50, FOOD=20}``` ";
    it("only offers a claim for the recognized own-nation source action and actual escrow vector", () => {
        expect(readHeldFunds(response(deposit + escrow),42)).toMatchObject({ amounts: { money: 50, food: 20 }, amount: "{money=50,food=20}", expiry: "<t:2000000000:R>", canClaim: true });
        expect(readHeldFunds(response(deposit + escrow,"nation:99"),42)).toMatchObject({ canClaim: false });
        expect(readHeldFunds(response(deposit + escrow,"nation:42",false),42)).toMatchObject({ canClaim: false });
        expect(readHeldFunds(response(deposit),42)).toMatchObject({ canClaim: false, unavailable: false });
        expect(readHeldFunds(response(deposit + escrow.replace("FOOD=20", "CREDITS=20")),42)).toMatchObject({ canClaim: false, unavailable: true });
    });
});
