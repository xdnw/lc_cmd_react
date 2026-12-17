import { describe, expect, it } from "vitest";
import type { AdvMultiReport, AdvMultiRow } from "@/lib/apitypes";
import { matchesMultiSubject, multiCheckPath, multiNumber, multiRow, multiTimestamp, normalizeMultiSubject } from "./multiCheckModel";

describe("multi check subjects and signals", () => {
    it("normalizes an exact nation and refuses a mismatched response", () => {
        expect(normalizeMultiSubject(" https://politicsandwar.com/nation/id=92101 ")).toBe("92101");
        expect(multiCheckPath(92101)).toBe("/multi_v2/92101");
        expect(normalizeMultiSubject("Fern Crossing")).toBe("Fern Crossing");
        expect(normalizeMultiSubject("nation:92101")).toBe("92101");
        expect(normalizeMultiSubject("https://example.invalid/?token=fixture")).toBe("");
        expect(normalizeMultiSubject("0")).toBe("");
        const report = {nationId:92101} as AdvMultiReport;
        expect(matchesMultiSubject(report,"92101")).toBe(true);
        expect(matchesMultiSubject(report,"92001")).toBe(false);
    });
    it("keeps source nullable overlap, zero, false and login-gap values distinct", () => {
        const row = {id:92001,Nation:"Fixture",alliance_id:0,alliance:"None",shared_ips:1,shared_percent:null,shared_nation_percent:0,
            same_ip:false,login_diff:0,same_activity_percent:null,percentOnline:0,banned:false,customization:0} as unknown as AdvMultiRow;
        const cells = multiRow(row);
        expect(cells.slice(4,12)).toEqual([1,null,0,false,0,null,0,false]);
        expect(multiNumber(undefined)).toBeNull();
        expect(multiTimestamp(0)).toBeNull();
    });
});
