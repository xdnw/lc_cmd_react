import { describe, expect, it } from "vitest";
import {
    encodeTableSelectionFilterValue,
    isTableSelectionFilterValue,
    parseTableSelectionFilterValue,
} from "./filterValue";

describe("grid filter value helpers", () => {
    it("encodes selection filters with sorted unique ids", () => {
        expect(encodeTableSelectionFilterValue([202, "101", 202, " 303 "])).toBe(
            "select:101,202,303",
        );
    });

    it("parses tagged selection filters and ignores plain text", () => {
        expect(parseTableSelectionFilterValue("select:202, 101,202")).toEqual([
            "101",
            "202",
        ]);
        expect(parseTableSelectionFilterValue("alliance")).toBeNull();
        expect(isTableSelectionFilterValue("select:101")).toBe(true);
        expect(isTableSelectionFilterValue("rose")).toBe(false);
    });
});
