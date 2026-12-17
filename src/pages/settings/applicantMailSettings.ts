import type { SettingRow } from "./settingsDomain";

export const APPLICANT_MAIL_SETTING = "MAIL_NEW_APPLICANTS";
export const APPLICANT_MAIL_SUBJECT = "MAIL_NEW_APPLICANTS_SUBJECT";
export const APPLICANT_MAIL_TEXT = "MAIL_NEW_APPLICANTS_TEXT";

export function applicantMailActivation(row: SettingRow) {
    const raw = (row.value.hasValue ? row.value.rawText : row.value.inherited?.rawText ?? "").trim().toLowerCase();
    if (row.value.unreadable) return { status: "Unavailable", label: "Set disabled", next: "false" };
    if (row.flags.invalid || ((row.value.hasValue || row.value.inherited) && raw !== "true" && raw !== "false")) return { status: "Invalid value", label: "Set disabled", next: "false" };
    if (raw === "true") return { status: "Enabled", label: "Disable", next: "false" };
    // The subject/body require a *local* non-null flag, not an enabled flag.
    // Even inherited false must first be explicitly saved here.
    if (!row.value.hasValue) return { status: row.value.inherited ? "Disabled" : "Not set (off)", label: "Set disabled", next: "false" };
    return { status: "Disabled", label: "Enable", next: "true" };
}

export function applicantMailContent(row: SettingRow): string {
    if (row.value.unreadable) return "Unavailable";
    const raw = row.value.hasValue ? row.value.rawText : row.value.inherited?.rawText;
    if (!raw) return row.settingKey === APPLICANT_MAIL_SUBJECT ? "Default: Joining [alliance name]" : "Default Discord join instructions";
    return (row.value.hasValue ? row.value.displayText : row.value.inherited?.displayText) || raw;
}

export function applicantMailContentKnown(rows: readonly SettingRow[]): boolean {
    return [APPLICANT_MAIL_SUBJECT, APPLICANT_MAIL_TEXT].every(key => {
        const row = rows.find(item => item.settingKey === key);
        return row && !row.value.unreadable && !row.flags.invalid && row.flags.isAllowed && row.rowParseErrors.length === 0;
    });
}

// Preserve other setup/permission blockers; Locutus's generic "enable" wording
// means configured (non-null) for this particular dependency.
export function applicantMailBlocker(row: SettingRow, reason: string): string {
    if (row.settingKey !== APPLICANT_MAIL_SUBJECT && row.settingKey !== APPLICANT_MAIL_TEXT) return reason;
    return reason.replace(/^You must first enable `MAIL_NEW_APPLICANTS`(?:\s+\(see:.*\))?$/gim, "Set applicant mail to disabled first.");
}
