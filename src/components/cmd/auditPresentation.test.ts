import { describe, expect, it } from "vitest";
import { affectedNations, auditComparisonCell, auditRemedyGroups, auditContextColumns, auditDeliveryArgs, auditLabel, findingPreview, parseAuditReport, friendlyAuditOutput } from "./auditPresentation";
const checks = ["BUY_SPIES", "INCORRECT_MMR"];
const header = [...auditContextColumns, ...checks];
const row = (id: number, status: string, spies: string | null, mmr: string | null) =>
    [id, `Nation ${id}`, status, null, null, null, null, null, null, spies, mmr];
const direct = row(1, "Findings reported", "You have 20 spies. Buy more.", "mmr=505X (5 barracks)");
const blocked = row(2, "Findings reported", "Blocked by INACTIVE: Hasn't logged in for 6 days.", null);
const excluded = row(3, "Vacation mode", null, null);
const noFindings = row(4, "No failed checks reported", null, null);
const ids = [1, 2, 3, 4];
const response = { cells: [header, direct, blocked, excluded, noFindings] };

describe("selected audit presentation and delivery", () => {
    it("retains exact population and prerequisite detail, but chooses only direct findings", () => {
        const report = parseAuditReport(response, ids)!;
        expect(report.nations.map(nation => nation.id)).toEqual(ids);
        expect(affectedNations(report, "BUY_SPIES").map(n => n.id)).toEqual([1]);
        expect(report.nations[1].findings[0].blockedBy).toBe("INACTIVE");
        expect(findingPreview(report.nations[0].findings[0])).toBe("20 spies");
        expect(findingPreview(report.nations[0].findings[1])).toBe("505X");
        expect(auditLabel("INCORRECT_MMR")).toBe("Required MMR");
    });
    it("compares actual direct and blocked findings without classifying blanks as passes", () => {
        const report = parseAuditReport(response, ids)!;
        const [direct, blocked, excluded, empty] = report.nations;
        expect(auditComparisonCell(direct, direct.findings[0]).view).toEqual({kind:"badge", text:"20 spies", tone:"warning"});
        expect(auditComparisonCell(blocked, blocked.findings[0]).view).toEqual({kind:"text", text:"Blocked: Inactivity", tone:"muted"});
        expect(auditComparisonCell(empty, undefined).view).toEqual({kind:"empty"});
        expect(auditComparisonCell(empty, undefined, true).view).toEqual({kind:"text", text:"No findings reported", tone:"muted"});
        expect(auditComparisonCell(excluded, undefined, true).view).toEqual({kind:"text", text:"Vacation mode", tone:"muted"});
        expect(findingPreview({check:"UNPOWERED", detail:"The following cities are unpowered (insufficient resources) [1]"})).toBe("Fuel shortage");
        expect(findingPreview({check:"FIX_COLOR", detail:"change your trade bloc from BLUE to GREEN (for trade block revenue)"})).toBe("BLUE → GREEN");
        expect(auditComparisonCell(direct, direct.findings[1]).exportText).toBe("mmr=505X (5 barracks)");
    });
    it("groups repeated prerequisites without inventing an independent direct finding", () => {
        const blocked = {check:"BUY_SPIES", detail:"Blocked by FINISH_OBJECTIVES: Finish objectives", blockedBy:"FINISH_OBJECTIVES"};
        const second = {...blocked, check:"INCORRECT_MMR"};
        const prerequisite = {check:"FINISH_OBJECTIVES", detail:"Finish objectives"};
        expect(auditRemedyGroups([blocked, second])).toEqual([{finding:blocked, blockedChecks:["BUY_SPIES","INCORRECT_MMR"]}]);
        expect(auditRemedyGroups([blocked, second, prerequisite])).toEqual([{finding:prerequisite, blockedChecks:["BUY_SPIES","INCORRECT_MMR"]}]);
    });
    it("rejects wrong, duplicate, truncated, and error reports before delivery", () => {
        expect(parseAuditReport({ cells: [header, direct, blocked, excluded, row(5, "Vacation mode", null, null)] }, ids)).toBeNull();
        expect(parseAuditReport({ cells: [header, direct, direct, excluded, noFindings] }, ids)).toBeNull();
        expect(parseAuditReport({ cells: [header, direct, blocked, excluded] }, ids)).toBeNull();
        expect(parseAuditReport({ ...response, errors: [{ msg: "denied" }] }, ids)).toBeNull();
    });
    it("shows recognizable check names without changing delivery outcomes", () => {
        expect(friendlyAuditOutput("**Alder Reach** failed 1 checks:<@123>\n**BUY_SPIES:** You have 20 spies.\nAlder Reach/1: SUCCESS null\nInterview post skipped: no existing channel")).toBe("**Alder Reach** failed 1 checks:<@123>\n**Buy spies:** You have 20 spies.\nAlder Reach/1: SUCCESS null\nInterview post skipped: no existing channel");
    });
    it("never includes unselected checks, hidden unaffected, blocked or excluded members", () => {
        const report = parseAuditReport(response, ids)!;
        const options = { mail: true, interview: false, mentions: true };
        expect(auditDeliveryArgs(report, "BUY_SPIES", new Set([1]), options)).toEqual({
            nationList: "nation:1", audits: "BUY_SPIES", mailResults: "True", pingUser: "True",
        });
        for (const id of [2, 3, 4, 5]) expect(auditDeliveryArgs(report, "BUY_SPIES", new Set([1,id]), options)).toBeNull();
        expect(auditDeliveryArgs(report, "", new Set([1]), options)).toBeNull();
        expect(auditDeliveryArgs(report, "BUY_SPIES", new Set([1]), {mail:false, interview:false, mentions:false})).toBeNull();
    });
});
