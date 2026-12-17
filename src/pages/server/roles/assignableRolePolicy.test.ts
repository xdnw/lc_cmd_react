import { describe, expect, it } from "vitest";
import type { SettingRow } from "@/pages/settings/settingsDomain";
import { parseAssignableRoles, policyFromSetting, policyDirectoryIssue, policyIdentity, readTargetIds, ruleChangeIssue } from "./assignableRolePolicy";
const a = "900000000000001001", b = "900000000000001002", c = "900000000000001003", d = "900000000000001004";
const raw = `<@&${a}>:<@&${b}>,<@&${c}>\n<@&${d}>:<@&${b}>`;
const names = { [a]: "Member", [b]: "Alerts", [c]: "Alerts", [d]: "Staff" };
const row = (value: Partial<SettingRow["value"]>): Pick<SettingRow, "value" | "flags" | "rowParseErrors"> => ({
    value: { rawText: raw, displayText: "Member:Alerts", hasValue: true, ...value },
    flags: { invalid: false, isAllowed: true, isChannelType: false }, rowParseErrors: [],
});

describe("configured assignable-role policy", () => {
    it("uses exact IDs and preserves distinct required groups, even for duplicate names", () => {
        const rules = parseAssignableRoles(raw)!;
        expect(rules).toEqual([{ required: a, targets: [b,c] }, { required: d, targets: [b] }]);
        expect(policyIdentity(rules)).toBe(policyIdentity([...rules].reverse()));
        expect(readTargetIds(`${b},<@&${c}>`)).toEqual([b,c]);
        expect(readTargetIds("Alerts")).toBeUndefined();
    });
    it("distinguishes unavailable, inherited and empty policy; shows historical empty groups", () => {
        expect(policyFromSetting(undefined).rules).toBeUndefined();
        expect(policyFromSetting(row({ unreadable: true })).rules).toBeUndefined();
        expect(policyFromSetting(row({ inherited: { rawText: raw, displayText: "x" } })).inherited).toBe(true);
        expect(policyFromSetting(row({ rawText: "", displayText: "", hasValue: false })).rules).toEqual([]);
        expect(policyFromSetting(row({ rawText: `<@&${a}>:` }))).toEqual({ rules: [{ required: a, targets: [] }], inherited: false, issue: undefined });
        expect(policyFromSetting(row({ rawText: "", displayText: "", hasValue: true }))).toEqual({ rules: [], inherited: false, issue: undefined });
        expect(policyFromSetting(row({ rawText: "Member:Alerts" })).rules).toBeUndefined();
    });
    it("only offers incremental operations on known pairs and fences loss of unresolved targets", () => {
        const rules = parseAssignableRoles(raw)!;
        expect(policyDirectoryIssue(rules, names)).toBeUndefined();
        expect(policyDirectoryIssue(rules, { [a]: "Member", [b]: "Alerts" })).toMatch(/missing/i);
        expect(ruleChangeIssue("add", rules, a, [d], names)).toBeUndefined();
        expect(ruleChangeIssue("add", rules, a, [b], names)).toMatch(/already/);
        expect(ruleChangeIssue("remove", rules, a, [c], names)).toBeUndefined();
        expect(ruleChangeIssue("remove", rules, d, [b], names)).toBeUndefined();
        expect(ruleChangeIssue("remove", [{ required: d, targets: [b] }], d, [b], names)).toBeUndefined();
        expect(ruleChangeIssue("remove", rules, d, [c], names)).toMatch(/changed/);
    });
});
