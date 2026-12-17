import { describe, expect, it } from "vitest";
import { assignmentMailError, assignmentReviewBlock, isAssignmentSheet, sheetIdentity } from "./assignmentSheets";
import { generatedSpySheet, isGeneratedTab, normalizeSpyDestination, spyGenerationError, SPY_GENERATION_DEFAULTS } from "./spySheetGeneration";
import type { CommandActionResult } from "@/components/cmd/useCommandExecution";
const war = "sheet:fixture_war#tab";
const spy = "https://docs.google.com/spreadsheets/d/fixture_spy/edit#gid=12";
describe("assignment distribution", () => {
    it("opens exact numeric tabs without leaking URL query data; named tab selectors open their document", () => {
        expect(sheetIdentity("sheet:LAB,12")).toEqual({id: "LAB", tab: "Tab 12", href: "https://docs.google.com/spreadsheets/d/LAB/edit#gid=12", exactTab: true});
        expect(sheetIdentity("sheet:LAB,ops")).toMatchObject({ tab: "ops", href: "https://docs.google.com/spreadsheets/d/LAB/edit", exactTab: false });
        expect(sheetIdentity("https://docs.google.com/spreadsheets/d/LAB/edit?usp=sharing#gid=0")?.href).toBe("https://docs.google.com/spreadsheets/d/LAB/edit#gid=0");
        expect(assignmentMailError({ spySheet: "https://docs.google.com/spreadsheets/d/LAB/edit?access_token=fixture" })).toMatch(/query parameters/);
    });
    it("requires valid sheet sources and supports single or combined mail", () => {
        expect(isAssignmentSheet(war)).toBe(true);
        expect(assignmentMailError({})).toMatch(/Select/);
        expect(assignmentMailError({ blitzSheet: "broken" })).toMatch(/valid sheet/);
        expect(assignmentMailError({ blitzSheet: war })).toBeUndefined();
        expect(assignmentMailError({ spySheet: spy })).toBeUndefined();
        expect(assignmentMailError({ blitzSheet: war, spySheet: spy, allowedNations: "nation:92001", dm: "true", allowedEnemies: "*" })).toBeUndefined();
    });
    it("does not offer pre-force or credentials and uses nation names for spy mail", () => {
        expect(assignmentMailError({ blitzSheet: war, force: "true" })).toMatch(/force/);
        expect(assignmentMailError({ blitzSheet: war, apiKey: "fixture-only" })).toMatch(/credentials/);
        expect(assignmentMailError({ spySheet: spy, useLeader: "true" })).toMatch(/nation names/);
        expect(assignmentMailError({ blitzSheet: war, useLeader: "true" })).toBeUndefined();
    });
    it("only confirms restricted mail with the corrected server review", () => {
        const old = { status: "action" as const, raw: {}, messages: [{ embeds: [{ description: "**subject:** `Targets`\n\nWar Blitz Sheet Summary:" }] }] };
        const fixed = { ...old, messages: [{ embeds: [{ description: "**subject:** `Targets`\n\n**Defenders included:** 1\n\nWar Blitz Sheet Summary:" }] }] };
        const selection = { blitzSheet: war, allowedEnemies: "nation:92003" };
        expect(assignmentMailError(selection)).toBeUndefined();
        expect(assignmentReviewBlock(old, selection)).toMatch(/cannot review/);
        expect(assignmentReviewBlock(fixed, selection)).toBeUndefined();
        expect(assignmentReviewBlock(old, { blitzSheet: war })).toBeUndefined();
    });
});

describe("spy sheet generation", () => {
    const doc = "https://docs.google.com/spreadsheets/d/LABAssignedSpies/";
    const completed = (content: string): CommandActionResult => ({ status: "output", raw: { content }, messages: [{ content }] });
    const draft = { ...SPY_GENERATION_DEFAULTS, attackers: "nation:92001", defenders: "nation:92003" };
    it("requires deliberate populations and operations, accepts the configured or explicit output", () => {
        expect(spyGenerationError(draft)).toBeUndefined();
        expect(spyGenerationError({ ...draft, defenders: "" })).toMatch(/attackers and defenders/i);
        expect(spyGenerationError({ ...draft, allowedTypes: "" })).toMatch(/operation/);
        expect(spyGenerationError({ ...draft, maxDef: "0" })).toMatch(/at least one/);
        expect(spyGenerationError({ ...draft, sheet: "sheet:LABAssignedSpies,12", doubleOps: "true" })).toBeUndefined();
        expect(spyGenerationError({ ...draft, sheet: doc + "edit?access_token=fixture" })).toMatch(/query parameters/);
        expect(normalizeSpyDestination(doc + "edit?gid=12&usp=sharing#gid=12")).toBe(doc + "edit#gid=12");
        expect(spyGenerationError({ ...draft, sheet: normalizeSpyDestination(doc + "edit?gid=invalid") })).toMatch(/valid destination/);
    });
    it("uses the actual returned tab; retains explicit selector for legacy output", () => {
        expect(generatedSpySheet(completed(doc + "#gid=12"), { ...draft, doubleOps: "true" })).toEqual({
            documentUrl: doc + "edit", sheet: doc + "edit#gid=12", doubleOps: true,
        });
        expect(generatedSpySheet(completed(doc + "<@900000000000000000>"), { ...draft, sheet: "sheet:LABAssignedSpies,ops" })?.sheet)
            .toBe("sheet:LABAssignedSpies,ops");
        expect(generatedSpySheet(completed(doc), { ...draft, sheet: "sheet:Other" })).toBeUndefined();
        expect(generatedSpySheet(completed(doc), { ...draft, sheet: "sheet:LABAssignedSpies" })?.sheet).toBeUndefined();
    });
    it("does not invent a configured tab or adopt unrelated, partial or CSV outcomes", () => {
        const generated = generatedSpySheet(completed(doc), draft)!;
        expect(generated.sheet).toBeUndefined();
        expect(isGeneratedTab(doc + "edit", generated)).toBe(false);
        expect(isGeneratedTab(doc + "edit#gid=12", generated)).toBe(true);
        expect(isGeneratedTab("sheet:Other,12", generated)).toBe(false);
        expect(generatedSpySheet(completed("ops\\n```csv\\n" + doc), draft)).toBeUndefined();
        expect(generatedSpySheet({ ...completed(doc), status: "unknown", interruption: "Connection closed" }, draft)).toBeUndefined();
        expect(generatedSpySheet({ ...completed(doc), status: "error" }, draft)).toBeUndefined();
    });
});
