import { describe, it, expect } from "vitest";
import { normalizeResourceQuoteRows, resourceQuoteDependencies, resourceQuoteCell } from "./resourceQuoteSemantics";
describe("resource price projection", () => {
    it("requires both quote sides only for spread and never turns missing offers into prices", () => {
        expect(resourceQuoteDependencies("ResourceType", ["{getmargin}", "{getname}"])).toEqual(["{gethigh}", "{getlow}"]);
        expect(resourceQuoteDependencies("ResourceType", ["{gethighaverage}"])).toEqual([]);
        const rows = normalizeResourceQuoteRows("ResourceType", ["{getmargin}","{getname}","{gethigh}","{getlow}"],
            [[100,"STEEL",4010,3910],[2145,"BAUXITE",2145,0],[2147483647,"CREDITS",2147483647,0]]);
        expect(rows).toEqual([[100,"STEEL",4010,3910],[null,"BAUXITE",2145,null],[null,"CREDITS",null,null]]);
        expect(resourceQuoteCell(rows[1][0])).toMatchObject({sortValue:null,exportText:""});
    });
});
