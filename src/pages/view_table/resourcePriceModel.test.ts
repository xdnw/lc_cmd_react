import { describe, expect, it } from "vitest";
import { adaptPrices, isPricePreset, priceAlertArgs, priceColumns, priceExpressions, resourcePriceHref, tradeHref } from "./resourcePriceModel";
import type { WebTable } from "@/lib/apitypes";

describe("trade price view", () => {
    it("uses the actual ask/bid and suppresses unavailable quotes and spreads", () => {
        const table = { cells: [priceExpressions, ["STEEL", 4010, 3910, 100],
            ["BAUXITE", 2145, 0, 2145], ["COAL", 2147483647, 2203, 2147481444],
            ["MONEY", 1, 1, 0], ["OIL", 3000, 3050, -50]], errors: [] } as WebTable;
        expect(adaptPrices(table)).toEqual({ rows: [["STEEL",4010,3910,100],["BAUXITE",2145,null,null],
            ["COAL",null,2203,null],["OIL",3000,3050,-50]], incomplete:false });
    });
    it("rejects a mismatched projection rather than interpreting other columns as prices", () => {
        expect(() => adaptPrices({ cells: [["{getname}","{getlow}","{gethigh}","{getmargin}"],
            ["STEEL",3910,4010,100]] } as WebTable)).toThrow("Unexpected price table");
    });
    it("recognizes the real preset without hijacking arbitrary custom tables", () => {
        expect(isPricePreset(priceColumns)).toBe(true);
        expect(isPricePreset(new Map([["{getname}", "Resource"]]))).toBe(false);
        const url = new URL(resourcePriceHref("raws"), "https://example.invalid");
        expect(url.pathname).toBe("/view_table");
        expect(url.searchParams.get("type")).toBe("ResourceType");
        expect(url.searchParams.get("sel")).toBe("raws");
    });
    it("binds player decisions to the opposite offer side without inventing a price", () => {
        expect(priceAlertArgs("STEEL","buy",4010)).toEqual({ resource:"STEEL",buyOrSell:"SELL",aboveOrBelow:"<",ppu:"4010",duration:"7d" });
        expect(priceAlertArgs("STEEL","sell",null)).toEqual({ resource:"STEEL",buyOrSell:"BUY",aboveOrBelow:">",duration:"7d" });
        expect(new URL(tradeHref("STEEL","buy")).searchParams.get("buysell")).toBe("sell");
        expect(new URL(tradeHref("STEEL","sell")).searchParams.get("buysell")).toBe("buy");
    });
});
