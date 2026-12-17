import { describe, expect, it } from "vitest";
import { PROJECT_QUOTE_COLUMNS, projectDraft, projectQuoteArgs, projectRequirement, readProjectQuotes } from "./growthProjectModel";

const row = [7, "ADVANCED_ENGINEERING_CORPS", false, 0, 2147483647, ["CENTER_FOR_CIVIL_ENGINEERING"],
    2, 3, { MONEY: 900 }, 900, ["Missing required projects"], true, false, false, { MONEY: 1000 }, 1000,
    ["CENTER_FOR_CIVIL_ENGINEERING"], true, true];
const table = (r: unknown[] = row) => ({ cells: [PROJECT_QUOTE_COLUMNS.slice(), r] });
describe("project growth", () => {
    it("carries meaningful project and discount choices without a sheet or foreign nation", () => {
        expect(projectDraft({ projects: "ADVANCED_ENGINEERING_CORPS,ARABLE_LAND_AGENCY", nations: "other", sheet: "sheet", technologicalAdvancement: "true" }))
            .toMatchObject({ selected: new Set(["ADVANCED_ENGINEERING_CORPS", "ARABLE_LAND_AGENCY"]), assumptions: { technologicalAdvancement: true } });
        expect(projectQuoteArgs(7, { technologicalAdvancement: true })).toEqual({ nation: "https://politicsandwar.com/nation/id=7",
            technologicalAdvancement: "true", governmentSupportAgency: "false", domesticAffairs: "false" });
    });
    it("keeps advanced project expressions intact for the manual sheet", () => {
        const raw = "ADVANCED_ENGINEERING_CORPS,*";
        expect(projectDraft({ projects: raw })).toMatchObject({ raw, unsupported: true, selected: new Set() });
    });
    it("reads independently quoted costs and actual requirements without declaring buyability", () => {
        const [project] = readProjectQuotes(table(), 7);
        expect(project.value).toBe(900);
        expect(project.baseValue).toBe(1000);
        expect(projectRequirement(project, 15)).toBe("Needs Center For Civil Engineering");
        expect(projectRequirement({ ...project, missingProjects: [], blockers: [] }, 15)).toBe("—");
        expect(projectRequirement({ ...project, owned: true }, 15)).toBe("Owned");
        expect(projectRequirement({ ...project, blockers: ["Project ownership unavailable"] }, 15)).toBe("Ownership unknown");
        expect(projectRequirement({ ...project, blockers: ["Project unavailable: EXAMPLE"] }, 15)).toBe("Unavailable");
    });
    it("rejects wrong nation, malformed cost, missing or duplicate project rows", () => {
        expect(() => readProjectQuotes(table(), 8)).toThrow();
        const invalid: unknown[] = row.slice(); invalid[8] = { MONEY: "900" };
        expect(() => readProjectQuotes(table(invalid), 7)).toThrow();
        expect(() => readProjectQuotes({ cells: [PROJECT_QUOTE_COLUMNS.slice(), row, row] }, 7)).toThrow();
        expect(() => readProjectQuotes({ cells: [["nationId"], [7]] }, 7)).toThrow();
    });
});
