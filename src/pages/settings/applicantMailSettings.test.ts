import { describe, expect, it } from "vitest";
import { normalizeGuildSettingRows } from "./settingsDomain";
import { applicantMailActivation, applicantMailContent, applicantMailContentKnown, applicantMailBlocker } from "./applicantMailSettings";

function row(key: string, raw: string | boolean | null, effective = raw, allowed = true) {
    return normalizeGuildSettingRows({ cells: [[], [key, key === "MAIL_NEW_APPLICANTS" ? "boolean" : "String", "RECRUIT", "ALLIANCE_APPLICATION", "Help", effective, raw, false, false, allowed, null, effective]] }).rows[0];
}

describe("applicant mail settings", () => {
    it("requires saving explicit false before offering enable, including inherited false", () => {
        expect(applicantMailActivation(row("MAIL_NEW_APPLICANTS", null))).toMatchObject({ status: "Not set (off)", next: "false" });
        expect(applicantMailActivation(row("MAIL_NEW_APPLICANTS", null, false))).toMatchObject({ status: "Disabled", next: "false" });
        expect(applicantMailActivation(row("MAIL_NEW_APPLICANTS", false))).toMatchObject({ status: "Disabled", next: "true" });
    });
    it("disables rather than clearing local or inherited true", () => {
        expect(applicantMailActivation(row("MAIL_NEW_APPLICANTS", "true"))).toMatchObject({ status: "Enabled", next: "false" });
        expect(applicantMailActivation(row("MAIL_NEW_APPLICANTS", null, "true"))).toMatchObject({ status: "Enabled", next: "false" });
    });
    it("preserves other blockers without implying activation is a prerequisite", () => {
        const subject = row("MAIL_NEW_APPLICANTS_SUBJECT", null);
        expect(applicantMailBlocker(subject, "You must first enable `MAIL_NEW_APPLICANTS` (see: /settings info)\nRegister an alliance")).toBe("Set applicant mail to disabled first.\nRegister an alliance");
    });
    it("distinguishes actual saved values, defaults and unavailable data", () => {
        const subject = row("MAIL_NEW_APPLICANTS_SUBJECT", null);
        const body = row("MAIL_NEW_APPLICANTS_TEXT", "Join us");
        expect(applicantMailContent(subject)).toBe("Default: Joining [alliance name]");
        expect(applicantMailContent(body)).toBe("Join us");
        expect(applicantMailContentKnown([subject, body])).toBe(true);
        expect(applicantMailContentKnown([subject])).toBe(false);
        expect(applicantMailContentKnown([subject, row("MAIL_NEW_APPLICANTS_TEXT", null, null, false)])).toBe(false);
        expect(applicantMailContent({ ...body, value: { ...body.value, unreadable: true } })).toBe("Unavailable");
    });
});
