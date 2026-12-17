import type { WebAudit, WebTable } from "@/lib/apitypes";
import type { TableCellModel } from "@/pages/custom_table/grid/types";

const labels: Record<string, string> = {
    CHECK_RANK: "Alliance membership", INACTIVE: "Inactivity", FINISH_OBJECTIVES: "Finish objectives",
    FIX_COLOR: "Alliance color", CHANGE_CONTINENT: "Continent", FIX_WAR_POLICY: "War policy",
    RAID: "Raid targets", UNUSED_MAP: "Unused MAP", BARRACKS: "Build barracks", INCORRECT_MMR: "Required MMR",
    BUY_SOLDIERS: "Buy soldiers", BUY_HANGARS: "Build hangars", BUY_PLANES: "Buy aircraft",
    BUY_SHIPS: "Buy ships", BEIGE_LOOT: "Beige loot", RAID_TURN_CHANGE: "Raid at turn change",
    BUY_SPIES: "Buy spies", GATHER_INTEL: "Gather intel", SPY_COMMAND: "Spy lookup", LOOT_COMMAND: "Loot lookup",
    DAILY_SPYOPS: "Daily spy ops", DEPOSIT_RESOURCES: "Deposit resources", CHECK_DEPOSITS: "Check deposits",
    WITHDRAW_DEPOSITS: "Withdraw deposits", OBTAIN_RESOURCES: "Resource shortage", SAFEKEEP: "Safekeep resources",
    OBTAIN_WARCHEST: "Warchest shortage", ACTIVITY_CENTER: "Activity Center", BUY_CITY: "Build a city",
    BUY_PROJECT: "Buy a project", BUY_INFRA: "Buy infrastructure", BUY_LAND: "Buy land", UNPOWERED: "Unpowered cities",
    OVERPOWERED: "Excess power plants", NOT_NUCLEAR: "Nuclear power", FREE_SLOTS: "Free improvement slots",
    NEGATIVE_REVENUE: "Negative revenue", GENERATE_CITY_BUILDS: "City builds",
    MISSING_PRODUCTION_BONUS: "Production bonus", EXCESS_HOSPITAL: "Excess hospitals",
    EXCESS_POLICE: "Excess police stations", EXCESS_RECYCLING: "Excess recycling centers", BLOCKADED: "Blockaded",
};
const danger = new Set(["INACTIVE", "OBTAIN_RESOURCES", "UNPOWERED", "OVERPOWERED", "FREE_SLOTS", "NEGATIVE_REVENUE"]);
const info = new Set(["BEIGE_LOOT", "RAID_TURN_CHANGE", "GATHER_INTEL", "SPY_COMMAND", "LOOT_COMMAND", "CHECK_DEPOSITS", "WITHDRAW_DEPOSITS", "BUY_CITY", "BUY_PROJECT", "GENERATE_CITY_BUILDS"]);
export const auditCheckIds = Object.keys(labels);
export function auditLabel(check: string): string {
    return labels[check] ?? check.toLowerCase().replace(/_/g, " ").replace(/^./, char => char.toUpperCase());
}
export function auditSeverity(check: string): number {
    return danger.has(check) ? 2 : info.has(check) ? 0 : 1;
}
export function auditSeverityClass(severity: number) {
    return severity >= 2 ? "text-red-700 dark:text-red-300" : severity === 1 ? "text-amber-700 dark:text-amber-300" : "";
}
export const recruitAuditPaths: Record<string, string> = {
    BUY_SPIES: "spies", BUY_SOLDIERS: "soldiers", BUY_PLANES: "aircraft", BUY_SHIPS: "navy",
};
export const cityBuildAudits = new Set(["BARRACKS", "BUY_HANGARS", "INCORRECT_MMR", "UNPOWERED", "OVERPOWERED", "NOT_NUCLEAR", "FREE_SLOTS", "NEGATIVE_REVENUE", "MISSING_PRODUCTION_BONUS", "EXCESS_HOSPITAL", "EXCESS_POLICE", "EXCESS_RECYCLING", "GENERATE_CITY_BUILDS"]);
export const stockpileAudits = new Set(["OBTAIN_RESOURCES", "OBTAIN_WARCHEST", "SAFEKEEP"]);
export const depositAudits = new Set(["CHECK_DEPOSITS", "DEPOSIT_RESOURCES", "WITHDRAW_DEPOSITS"]);
export function auditValue(audit: WebAudit): string | null {
    if (!audit.value || audit.value === "false" || audit.value === "true") return null;
    if (audit.audit === "BUY_SPIES") return `${audit.value} spies`;
    if (audit.audit === "RAID") return `${audit.value} available`;
    return audit.value;
}
export const auditContextColumns = ["Nation ID", "Nation", "Audit status", "Interview", "Discord user", "Active minutes", "Cities", "Avg. infra", "Offensive wars"];
const statuses: Record<string, string> = {
    "Findings reported": "Findings", "No failed checks reported": "No findings reported",
    "Outside the guild alliance": "Outside alliance", "Not a member": "Not a member",
    "Vacation mode": "Vacation mode", "No audit result": "No audit result",
};
export type AuditFinding = { check: string; detail: string; blockedBy?: string };
export type AuditNation = { id: number; name: string; status: string; interview?: string; discord?: string; findings: AuditFinding[] };
export type AuditReport = { checks: string[]; nations: AuditNation[] };
export function auditStatus(status: string) { return statuses[status] ?? status; }
export function isDirectFinding(finding: AuditFinding) { return !finding.blockedBy; }
export function affectedNations(report: AuditReport, check: string) {
    return report.nations.filter(nation => nation.status === "Findings reported" &&
        nation.findings.some(finding => finding.check === check && isDirectFinding(finding)));
}

// The native report and corrected audit run were introduced in 0c75f68df.
// Only accept a complete result for the exact population before offering delivery.
export function parseAuditReport(report: WebTable, ids: readonly number[]): AuditReport | null {
    if (!report || report.errors?.length || !Array.isArray(report.cells)) return null;
    const [header, ...rows] = report.cells;
    if (!Array.isArray(header) || !auditContextColumns.every((name, index) => header[index] === name) || rows.length !== ids.length) return null;
    const checks: string[] = header.slice(auditContextColumns.length);
    if (!checks.length || checks.some(check => typeof check !== "string" || !Object.prototype.hasOwnProperty.call(labels, check)) || new Set(checks).size !== checks.length) return null;
    const remaining = new Set(ids);
    if (remaining.size !== ids.length || ids.some(id => !Number.isSafeInteger(id) || id <= 0)) return null;
    const nations: AuditNation[] = [];
    for (const row of rows) {
        if (!Array.isArray(row) || row.length !== header.length || !remaining.delete(row[0]) ||
            typeof row[1] !== "string" || !row[1].trim() || !Object.prototype.hasOwnProperty.call(statuses, row[2])) return null;
        const findings: AuditFinding[] = [];
        for (let i = 0; i < checks.length; i++) {
            const detail = row[i + auditContextColumns.length];
            if (detail == null || detail === "") continue;
            if (typeof detail !== "string" || !detail.trim()) return null;
            const blockedBy = /^Blocked by ([A-Z_]+):/.exec(detail)?.[1];
            findings.push({ check: checks[i], detail, blockedBy });
        }
        if (findings.length && row[2] !== "Findings reported") return null;
        nations.push({ id: row[0], name: row[1], status: row[2], findings,
            interview: typeof row[3] === "string" && /^https:\/\/discord\.com\/channels\/\d+\/\d+$/.test(row[3]) ? row[3] : undefined,
            discord: typeof row[4] === "string" ? row[4] : undefined });
    }
    return { checks, nations };
}
// Dependency cells repeat the same prerequisite's result. Show it once
// in a nation's remedy region, without turning it into an independent
// reported/selected check when it wasn't requested in the report.
export function auditRemedyGroups(findings: readonly AuditFinding[]) {
    const groups = new Map<string, { finding: AuditFinding; blockedChecks: string[] }>();
    for (const finding of findings) {
        const key = finding.blockedBy ?? finding.check;
        let group = groups.get(key);
        if (!group) {
            group = { finding, blockedChecks: [] };
            groups.set(key, group);
        }
        if (finding.blockedBy) group.blockedChecks.push(finding.check);
        else group.finding = finding;
    }
    return [...groups.values()];
}

export function findingPreview(finding: AuditFinding): string {
    if (finding.blockedBy) return `Blocked: ${auditLabel(finding.blockedBy)}`;
    if (finding.check === "INCORRECT_MMR") {
        const patterns = finding.detail.split("\n").flatMap(line => /^mmr=([0-9Xx]{4}) \(/.exec(line)?.[1] ?? []);
        if (patterns.length) return patterns.join(" · ");
    }
    if (finding.check === "BUY_SPIES") {
        const spies = /^You have (\d+) spies\b/.exec(finding.detail);
        if (spies) return `${spies[1]} spies`;
    }
    if (finding.check === "INACTIVE") {
        const inactivity = /^Hasn't logged in for ([^.]+)\./.exec(finding.detail);
        if (inactivity) return inactivity[1];
    }
    if (finding.check === "FIX_COLOR") {
        const colors = /change your trade bloc from (\w+) to (\w+)\b/.exec(finding.detail);
        if (colors) return `${colors[1]} → ${colors[2]}`;
    }
    if (finding.check === "UNPOWERED") {
        const buildings = finding.detail.includes("unpowered (insufficient power buildings)");
        const resources = finding.detail.includes("unpowered (insufficient resources)");
        if (buildings || resources) return buildings && resources ? "Buildings + fuel" : buildings ? "Power buildings" : "Fuel shortage";
    }
    const line = finding.detail.split("\n")[0].trim();
    return line.length > 90 ? `${line.slice(0, 87)}…` : line;
}
// IAAuditReport.cell omits both unavailable observations and no-finding
// observations. A blank is neither an evaluated pass nor a failure.
export function auditComparisonCell(nation: AuditNation, finding: AuditFinding | undefined, singleCheck = false): TableCellModel {
    if (!finding) {
        const unavailable = nation.status !== "Findings reported" && nation.status !== "No failed checks reported";
        const text = singleCheck && nation.status !== "Findings reported" ? auditStatus(nation.status) : "—";
        return { view: text === "—" ? { kind: "empty" } : { kind: "text", text, tone: "muted" }, sortValue: null,
            filterText: unavailable ? auditStatus(nation.status) : "No finding reported", exportText: singleCheck && text !== "—" ? text : "" };
    }
    const preview = findingPreview(finding);
    const severity = auditSeverity(finding.check);
    return {
        view: finding.blockedBy ? { kind: "text", text: preview, tone: "muted" } :
            { kind: "badge", text: preview, tone: severity === 2 ? "danger" : severity === 1 ? "warning" : "default" },
        sortValue: preview, filterText: finding.detail, exportText: finding.detail, inspectText: finding.detail,
    };
}

export type AuditDeliveryOptions = { mail: boolean; interview: boolean; mentions: boolean };
export function auditDeliveryArgs(report: AuditReport, check: string, selected: ReadonlySet<number>, options: AuditDeliveryOptions): Record<string, string> | null {
    if (!report.checks.includes(check) || !selected.size || !(options.mail || options.interview || options.mentions)) return null;
    const recipients = affectedNations(report, check).filter(nation => selected.has(nation.id));
    if (recipients.length !== selected.size) return null;
    return { nationList: recipients.map(nation => `nation:${nation.id}`).join(","), audits: check,
        ...(options.mail ? { mailResults: "True" } : {}),
        ...(options.interview ? { postInInterviewChannels: "True" } : {}),
        ...(options.mentions ? { pingUser: "True" } : {}) };
}

// Only normalize the check-heading syntax emitted by checkCities. Keep the
// original response, delivery statuses, mentions and every remedy untouched.
export function friendlyAuditOutput(content: string): string {
    return content.replace(/(^|\n)\*\*([A-Z_]+):\*\*/g, (match, line, check) =>
        Object.prototype.hasOwnProperty.call(labels, check) ? `${line}**${auditLabel(check)}:**` : match);
}
