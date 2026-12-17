import { describe, expect, it } from "vitest";
import type { WebTable } from "@/lib/apitypes";
import {
    ALLIANCE_DIRECTORY_COLUMNS, ALLIANCE_DIRECTORY_QUERY, allianceMemberPath,
    alliancePath, allianceSearchText, decodeAllianceDirectory,
} from "./allianceDirectoryModel";

const table = (...rows: WebTable["cells"]): WebTable => ({
    cells: [ALLIANCE_DIRECTORY_COLUMNS, ...rows], errors: [], renderers: [],
});

describe("alliance directory", () => {
    it("requests one actual alliance population with inexpensive typed columns", () => {
        expect(ALLIANCE_DIRECTORY_QUERY).toEqual({
            type: "DBAlliance", selection_str: "*",
            columns: ["{getid}", "{getname}", "{getacronym}", "{getscore}", "{getcities}", "{countmembers}"],
        });
        const data = decodeAllianceDirectory(table(
            [98, "Copper Coast", "CC", 15430.5, 40, 3],
            [12, "Harbor Council", "HC", 9728, 31, 2],
        ));
        expect(data.rows).toEqual([[98, "Copper Coast", "CC", 15430.5, 40, 3], [12, "Harbor Council", "HC", 9728, 31, 2]]);
        expect(data.omitted).toBe(0);
    });

    it("rejects mismatched projections, bad identities or duplicate IDs without synthesizing rows", () => {
        expect(() => decodeAllianceDirectory({ ...table(), cells: [["{getname}"]] })).toThrow();
        const result = decodeAllianceDirectory(table(
            [99, "Known", null, 0, 0, 0], [99, "Duplicate", null, 8, 1, 1],
            [0, "None", null, 2, 4, 1], [100, "", null, 2, 4, 1],
            [101, "Incomplete", "", null, -1, "3"],
        ));
        expect(result.rows).toEqual([[99, "Known", null, 0, 0, 0], [101, "Incomplete", null, null, null, null]]);
        expect(result.omitted).toBe(3);
    });

    it("keeps a valid empty population distinct from an unavailable response", () => {
        expect(decodeAllianceDirectory(table()).rows).toEqual([]);
        expect(() => decodeAllianceDirectory(null)).toThrow();
    });

    it("searches recognizable identity and binds navigation to the same real ID", () => {
        expect(allianceSearchText(12, "Harbor Council", "HC")).toContain("Harbor Council HC 12 AA:12 https://politicsandwar.com/alliance/id=12");
        expect(alliancePath(12)).toBe("/alliance/12");
        expect(decodeURIComponent(allianceMemberPath(12)!)).toBe("/nations/AA:12,#position>1,#vm_turns=0");
    });
});
