import type { WebRoleAliases } from "@/lib/apitypes";
import { LOCUTUS_ROLE_OPTIONS } from "@/pages/server/roles/rolesDomain";
import type { CommandActionResult } from "./useCommandExecution";
import { accessRoleIdentities } from "./memberAccessModel";
import { exactMemberId } from "@/pages/server/roles/autoroleWorkflow";

export const alertPreferences = [
    { key: "audit", label: "Audit reminders", role: "AUDIT_ALERT_OPT_OUT", command: "alerts audit optout", explicit: true },
    { key: "enemy", label: "Enemy alerts", role: "WAR_ALERT_OPT_OUT", command: "alerts enemy optout", explicit: true },
    { key: "bounty", label: "Bounty alerts", role: "BOUNTY_ALERT_OPT_OUT", command: "alerts bounty opt_out", explicit: true },
    { key: "beige", label: "Beige exit alerts", role: "BEIGE_ALERT_OPT_OUT", command: "alerts beige beigealertoptout", explicit: false },
] as const;

export type AlertPreference = typeof alertPreferences[number];

// Beige retains its distinct toggle/fallback command; the other commands
// accept an explicit desired state even when role readback is unavailable.
export function alertActions(preference: AlertPreference, observed: boolean | undefined): (boolean | undefined)[] {
    if (observed !== undefined) return [!observed];
    return preference.explicit ? [true, false] : [undefined];
}

export function alertActionLabel(desired: boolean | undefined) {
    return desired === undefined ? "Change mute" : desired ? "Mute" : "Unmute";
}

// PlayerSettingCommands uses toRole2(guild), which resolves the global
// mapping only. Never substitute an alliance-specific alias or role name.
export function mappedOptOutRole(directory: WebRoleAliases | null | undefined, preference: AlertPreference) {
    const ordinal = LOCUTUS_ROLE_OPTIONS.findIndex(name => name === preference.role);
    if (ordinal < 0 || !directory) return undefined;
    const roleId = exactMemberId(directory.mappings?.[String(ordinal)]?.["0"]);
    return roleId && Object.prototype.hasOwnProperty.call(directory.discord_role_names ?? {}, roleId) ? roleId : undefined;
}

export const optOutRoleFilter = alertPreferences.map(row => row.role).join(",");
export function observedOptOut(roles: Map<string, boolean> | undefined, role: string | undefined) {
    return role ? roles?.get(role) : undefined;
}

export function alertMuteStatus(observed: boolean | undefined) {
    return observed === undefined ? "Mute status unknown" : observed ? "Muted" : "Not muted";
}

/** IACommands.listAssignableRoles exposes display names grouped by required role.
 * Only consume a complete, ordinary text result; other responses remain visible. */
export function listedSelfRoleNames(result: CommandActionResult | undefined): string[] | undefined {
    if (!result || (result.status !== "success" && result.status !== "output") || result.interruption) return undefined;
    const message = result.message;
    if (!message) return undefined;
    if (message.startsWith("No roles found. See ") || message === "You do not have permission to assign any roles") return [];
    const names = new Set<string>();
    let inGroup = false;
    let hasRole = false;
    for (const line of message.split(/\r?\n/)) {
        if (line.startsWith("- ") && line.length > 2 && inGroup) {
            names.add(line.slice(2));
            hasRole = true;
        } else if (!line.startsWith("- ") && line.length > 1 && line.endsWith(":") && (!inGroup || hasRole)) {
            inGroup = true;
            hasRole = false;
        } else return undefined;
    }
    return inGroup && hasRole ? [...names] : undefined;
}

/** Names are discovery hints, not authorization. A full current directory
 * can uniquely identify an ordinary name; duplicate/missing names stay text. */
export function selfRoleChoices(names: readonly string[], directory: Record<string, string>, guild: string) {
    const identities = accessRoleIdentities(names, directory, "");
    return {
        options: identities.filter(role => role.id && role.id !== guild)
            .map(role => ({ label: role.name, value: role.id! }))
            .sort((a, b) => a.label.localeCompare(b.label)),
        unresolved: identities.filter(role => !role.id || role.id === guild).map(role => role.name),
    };
}
