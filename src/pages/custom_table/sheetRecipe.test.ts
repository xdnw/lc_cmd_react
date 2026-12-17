import { describe, expect, it } from "vitest";
import { buildSheetRecipe, parseSheetDestination, returnedSheetLink } from "./sheetRecipe";

describe("Google Sheets import recipe", () => {
    const id = "fixture_abcdefghijklmnopqrstuvwxyz123";
    it("normalizes spreadsheet links but never treats gid or shorthand tab as the target", () => {
        const expected = { sheet: "sheet:" + id, url: "https://docs.google.com/spreadsheets/d/" + id + "/edit" };
        expect(parseSheetDestination(expected.url + "?usp=sharing#gid=42")).toEqual(expected);
        expect(parseSheetDestination("sheet:" + id + ",Other tab")).toEqual(expected);
        expect(parseSheetDestination(id)).toEqual(expected);
        expect(parseSheetDestination("https://docs.google.com.evil.test/spreadsheets/d/" + id)).toBeUndefined();
        expect(parseSheetDestination("javascript:alert(1)")).toBeUndefined();
        expect(parseSheetDestination("https://docs.google.com/spreadsheets/d/e/" + id + "/pubhtml")).toBeUndefined();
    });

    it("only links the issued spreadsheet when Locutus actually returns its URL", () => {
        const url = "https://docs.google.com/spreadsheets/d/" + id + "/edit";
        expect(returnedSheetLink([{ content: "**Result**:\nUrl: <" + url + ">\n" }], "sheet:" + id)).toBe(url);
        expect(returnedSheetLink([{ content: "Spreadsheet not found" }], "sheet:" + id)).toBeUndefined();
        expect(returnedSheetLink([{ content: "Url: <" + url + ">" }], "sheet:other")).toBeUndefined();
    });

    it("uses Locutus's entity type spelling and the ordered expressions, not aliases or rendered cell values", () => {
        const recipe = buildSheetRecipe("DBNation", { "": "AA:91001,#cities>10" }, ["{getnation}", "{getcities}"], "");
        expect(recipe.error).toBeUndefined();
        expect(JSON.parse(recipe.json)).toEqual({ "nation:AA:91001,#cities>10": ["{getnation}", "{getcities}"] });
    });

    it("preserves the chosen label and applied selection in the tab name", () => {
        const recipe = buildSheetRecipe("DBNation", { "": "AA:91001" }, ["{getcities}"], "alliance cities");
        expect(recipe.error).toBeUndefined();
        expect(recipe.tab).toBe("alliance cities | nation:AA:91001");
        expect(JSON.parse(recipe.json)).toEqual({ [recipe.tab]: ["{getcities}"] });
        expect(buildSheetRecipe("DBNation", { "": "*" }, ["{getcities}"], "Bad: name").error).toBeTruthy();
    });

    it("does not silently drop modifiers or truncate an overlong tab", () => {
        const modified = buildSheetRecipe("DBNation", { "": "*", snapshot: "1d" }, ["{getcities}"], "");
        expect(modified.error).toMatch(/modifiers/);
        expect(modified.json).toContain("snapshot:1d");
        expect(buildSheetRecipe("DBNation", { "": "x".repeat(101) }, ["{getcities}"], "").error).toMatch(/100/);
    });
});
