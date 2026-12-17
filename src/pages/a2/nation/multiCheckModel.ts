import type { AdvMultiReport, AdvMultiRow } from "@/lib/apitypes";
import type { JSONValue } from "@/lib/internaltypes";
import { parseNationId } from "./nationModel";

export const multiCheckPath = (subject: string | number) =>
    "/multi_v2/" + encodeURIComponent(String(subject));

export function normalizeMultiSubject(value: string): string {
    const trimmed = value.trim();
    const id = parseNationId(trimmed);
    if (id !== null) return String(id);
    // Do not copy arbitrary pasted URLs, selectors or credentials into a route.
    if (/[:/\\\\?#=&\u0000-\u001f\u007f]/u.test(trimmed) || /^\d+$/.test(trimmed)) return "";
    return trimmed;
}

export function matchesMultiSubject(report: AdvMultiReport, requested: string): boolean {
    const id = parseNationId(requested);
    // Names are resolved by Locutus; exact numeric selections must never substitute another nation.
    return Number.isSafeInteger(report.nationId) && report.nationId > 0 && (id === null || report.nationId === id);
}

export const multiTimestamp = (value: unknown): number | null =>
    typeof value === "number" && value > 0 && Number.isFinite(new Date(value).getTime()) ? value : null;

export const multiNumber = (value: unknown): number | null =>
    typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;

export const multiPercentage = (value: number, scale = 100) =>
    (value * scale).toLocaleString(undefined, { maximumFractionDigits: 2 }) + "%";

export function multiRow(row: AdvMultiRow): JSONValue[] {
    // Keep zero, false and unchecked separate, including nullable fields in the Java record.
    return [
        row.id, row.Nation ?? "", row.alliance_id, row.alliance ?? "",
        multiNumber(row.shared_ips), multiNumber(row.shared_percent), multiNumber(row.shared_nation_percent),
        row.same_ip ?? null, multiNumber(row.login_diff), multiNumber(row.same_activity_percent),
        multiNumber(row.percentOnline), row.banned ?? null, multiNumber(row.cities), multiNumber(row.age),
        row.discord ?? "", row.discord_linked ?? null, row.irl_verified ?? null, multiNumber(row.customization),
    ];
}

export function multiReportSummary(report: AdvMultiReport) {
    return { total: report.rows.length, unchecked: report.rows.filter(row => multiNumber(row.shared_percent) === null || multiNumber(row.shared_nation_percent) === null).length };
}
