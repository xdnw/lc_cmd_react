import { describe, expect, it } from "vitest";
import type { WebRoleAliases, WebTable } from "@/lib/apitypes";
import { LOCUTUS_ROLE_OPTIONS } from "@/pages/server/roles/rolesDomain";
import { alertActions, alertActionLabel, alertMuteStatus, alertPreferences, listedSelfRoleNames, mappedOptOutRole, observedOptOut, selfRoleChoices } from "./personalPreferenceModel";
import { decodeMemberRoleStates, memberAccessQuery } from "./memberAccessModel";
import { normalizeCommandActionResult } from "./useCommandExecution";
import { personalPreferenceReview } from "./personalPreferenceReview";

const user = "900000000000000201", role = "900000000000000401", second = "900000000000000402";
const row = alertPreferences[0];
const ordinal = LOCUTUS_ROLE_OPTIONS.findIndex(name => name === row.role);
function aliases(scopes: Record<string, unknown>) {
    return { mappings: { [ordinal]: scopes }, discord_role_names: { [role]: "Same name", [second]: "Same name" },
        invalid_role_ordinals: [], allows_alliance: [], requiresSettings: {} } as unknown as WebRoleAliases;
}
function table(id: unknown, name: unknown, flags: unknown[]): WebTable {
    return { cells: [memberAccessQuery(user, [role, second]).columns, [id, "Mira", name, [], 92001, "Alder Reach", ...flags]] };
}
describe("personal role state", () => {
    it("only uses the exact global alias, not an alliance override, display name or rounded ID", () => {
        expect(mappedOptOutRole(aliases({"0": role, "91001": second}), row)).toBe(role);
        expect(mappedOptOutRole(aliases({"91001": second}), row)).toBeUndefined();
        expect(mappedOptOutRole(aliases({"0": Number(role)}), row)).toBeUndefined();
        expect(mappedOptOutRole(aliases({"0": "900000000000000999"}), row)).toBeUndefined();
    });
    it("reads multiple exact role flags in one caller projection; wrong identity/non-member/invalid flags fail closed", () => {
        const roles = decodeMemberRoleStates(table(user, "Mira", [true, false]), user, [role, second]);
        expect(observedOptOut(roles, role)).toBe(true);
        expect(observedOptOut(roles, second)).toBe(false);
        expect(observedOptOut(roles, undefined)).toBeUndefined();
        expect(() => decodeMemberRoleStates(table(second, "Mira", [true, false]), user, [role, second])).toThrow();
        expect(() => decodeMemberRoleStates(table(user, null, [false, false]), user, [role, second])).toThrow();
        expect(() => decodeMemberRoleStates(table(user, "Mira", ["false", false]), user, [role, second])).toThrow();
    });
    it("offers explicit opposite choices for unknown ordinary alerts but retains the beige toggle", () => {
        for (const row of alertPreferences.slice(0, 3)) {
            expect(alertActions(row, undefined)).toEqual([true, false]);
            expect(alertActions(row, false)).toEqual([true]);
            expect(alertActions(row, true)).toEqual([false]);
        }
        expect(alertActions(alertPreferences[3], undefined)).toEqual([undefined]);
    });
    it("requires deliberate review of default or explicit privacy opt-out, re-enable and destructive beige fallback", () => {
        expect(personalPreferenceReview("role optOut", {})?.message).toContain("all Discord servers");
        expect(personalPreferenceReview("role optout", {optOut:"true"})?.confirm).toBe("Opt out and delete records");
        expect(personalPreferenceReview("role optout", {optOut:"false"})?.message).toContain("cannot be restored");
        expect(personalPreferenceReview("alerts beige beigealertoptout", {})?.message).toContain("clears your saved beige reminders");
        expect(personalPreferenceReview("alerts beige beigealertmode", {mode:"NO_ALERTS"})?.confirm).toBe("Disable and clear reminders");
    });
});

describe("self-role discovery", () => {
    const response = (content: string) => normalizeCommandActionResult({ content, success: true });
    it("understands mute state without claiming alert delivery", () => {
        expect([true, false, undefined].map(alertMuteStatus)).toEqual(["Muted", "Not muted", "Mute status unknown"]);
        expect([true, false, undefined].map(alertActionLabel)).toEqual(["Mute", "Unmute", "Change mute"]);
    });
    it("reads caller list groups and deduplicates shared role names without using required-role headers", () => {
        expect(listedSelfRoleNames(response("Member:\n- Trade chatter\n- Events\nVeteran:\n- Trade chatter"))).toEqual(["Trade chatter", "Events"]);
        expect(listedSelfRoleNames(response("No roles found. See /self create"))).toEqual([]);
        expect(listedSelfRoleNames(response("You do not have permission to assign any roles"))).toEqual([]);
        expect(listedSelfRoleNames(response("Member:\n- Trade chatter\nUnexpected output"))).toBeUndefined();
        expect(listedSelfRoleNames({ ...response("Member:\n- Events"), status: "unknown" })).toBeUndefined();
    });
    it("only offers unique exact role identities; duplicate, missing and public names remain unresolved", () => {
        const guild = "900000000000000001";
        const choices = selfRoleChoices(["Trade chatter", "Events", "Missing", "@everyone", "Trade chatter"],
            { [role]: "Trade chatter", [second]: "Events", "900000000000000403": "Events", [guild]: "@everyone" }, guild);
        expect(choices.options).toEqual([{ label: "Trade chatter", value: role }]);
        expect(choices.unresolved).toEqual(["Events", "Missing", "@everyone"]);
        expect(selfRoleChoices(["Trade chatter"], {}, guild).unresolved).toEqual(["Trade chatter"]);
    });
});
