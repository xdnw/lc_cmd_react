import type { SettingRow } from "@/pages/settings/settingsDomain";

export const ASSIGNABLE_ROLE_SETTING = "ASSIGNABLE_ROLES" as const;
export type RoleRule = { required: string; targets: string[] };

export function exactRoleId(value: string): string | undefined {
    return /^(?:<@&(\d+)>|(\d+))$/.exec(value.trim())?.slice(1).find(Boolean);
}

export function parseAssignableRoles(raw: string): RoleRule[] | undefined {
    const rules = new Map<string, string[]>();
    for (const line of raw.split(/\r?\n/).filter(line => line.trim())) {
        const parts = line.split(":");
        if (parts.length !== 2) return undefined;
        const required = exactRoleId(parts[0]);
        if (!required || rules.has(required)) return undefined;
        const targets = parts[1].trim() ? parts[1].split(",").map(exactRoleId) : [];
        if (targets.some(id => !id)) return undefined;
        rules.set(required, [...new Set(targets as string[])]);
    }
    return Array.from(rules, ([required, targets]) => ({ required, targets }));
}

export function policyFromSetting(row?: Pick<SettingRow, "value" | "flags" | "rowParseErrors">): { rules?: RoleRule[]; inherited: boolean; issue?: string } {
    if (!row || row.value.unreadable || row.rowParseErrors.length)
        return { inherited: false, issue: "Could not read self-role rules." };
    const inherited = !!row.value.inherited;
    const rules = parseAssignableRoles(row.value.inherited?.rawText ?? row.value.rawText);
    if (!rules || (row.value.hasValue && !row.value.rawText && row.value.displayText))
        return { inherited, issue: "Could not read configured role IDs." };
    return { rules, inherited, issue: inherited ? "Inherited policy. Edit it in the source server." :
        row.flags.invalid ? "Repair the invalid ASSIGNABLE_ROLES setting before editing." : undefined };
}

export function policyIdentity(rules: RoleRule[]): string {
    return JSON.stringify(rules.map(rule => [rule.required, [...rule.targets].sort()]).sort((a, b) => String(a[0]).localeCompare(String(b[0]))));
}

export function policyDirectoryIssue(rules: RoleRule[], names?: Record<string, string>): string | undefined {
    if (!names) return "Could not read server roles.";
    return rules.some(rule => [rule.required, ...rule.targets].some(id => !Object.prototype.hasOwnProperty.call(names, id))) ?
        "A configured role is missing. Repair ASSIGNABLE_ROLES before editing." : undefined;
}

export function readTargetIds(value: string): string[] | undefined {
    const ids = value.trim() ? value.split(",").map(exactRoleId) : [];
    return ids.some(id => !id) ? undefined : [...new Set(ids as string[])];
}

export function ruleChangeIssue(kind: "add" | "remove", rules: RoleRule[], required: string, targets: string[], names: Record<string, string>): string | undefined {
    if (!Object.prototype.hasOwnProperty.call(names, required) || !targets.length || targets.some(id => !Object.prototype.hasOwnProperty.call(names, id)))
        return "Choose roles from this server.";
    const current = rules.find(rule => rule.required === required)?.targets ?? [];
    if (kind === "add" && targets.some(id => current.includes(id))) return "Remove already-configured targets from the selection.";
    if (kind === "remove" && targets.some(id => !current.includes(id))) return "This rule has changed. Review it again.";
    return undefined;
}
