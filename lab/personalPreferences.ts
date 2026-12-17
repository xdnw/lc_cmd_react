import { assertArgs, guilds, profiles, scalar, type Args, type LabState } from "./fixtures";
import { COMMANDS } from "../src/lib/commands";
const roleOptions = typeof COMMANDS.options.Roles === "string" ? [] : COMMANDS.options.Roles.options as readonly string[];

// Isolated test scope. No state survives a lab profile reset, no actual Discord connection.
const audit = "900000000000000411", enemy = "900000000000000412", bounty = "900000000000000413",
    known = "900000000000000414", denied = "900000000000000415", duplicateA = "900000000000000416", duplicateB = "900000000000000417";
const names: Record<string, string> = { [audit]: "No audits", [enemy]: "No enemy alerts", [bounty]: "No bounties", [known]: "Trade chatter", [denied]: "Officer only", [duplicateA]: "Events", [duplicateB]: "Events" };
const roles = { AUDIT_ALERT_OPT_OUT: audit, WAR_ALERT_OPT_OUT: enemy, BOUNTY_ALERT_OPT_OUT: bounty };
const stateRoles = new WeakMap<LabState, Set<string>>();
const bountyMapped = new WeakSet<LabState>();
const privacyOptOut = new WeakMap<LabState, boolean>();
function current(state: LabState) {
    let ids = stateRoles.get(state);
    if (!ids) { ids = new Set([enemy]); stateRoles.set(state, ids); }
    return ids;
}
const active = () => process.env.LC_LAB_PERSONAL_PREFERENCES === "1";
export function preferencePrivacyState(state: LabState): boolean | undefined {
    return active() ? privacyOptOut.get(state) ?? false : undefined;
}
export function preferenceEndpoint(state: LabState, name: string, args: Args): unknown | undefined {
    if (!active()) return;
    if (name === "list_role_aliases" && scalar(args, "roles_filter")?.includes("AUDIT_ALERT_OPT_OUT")) {
        assertArgs(args, "roles_filter");
        if (state.guild !== guilds[0].id) return { error: "No permission" };
        return { mappings: Object.fromEntries(Object.entries(roles).filter(([, id]) => id !== bounty || bountyMapped.has(state)).map(([name, id]) => [roleOptions.indexOf(name), {"0":id}])),
            discord_role_names: names, invalid_role_ordinals: [], allows_alliance: [], requiresSettings: {} };
    }
    if (name === "table" && scalar(args, "type") === "UserWrapper") {
        assertArgs(args, "type", "selection_str", "columns");
        const actor = profiles[state.profile];
        if (scalar(args, "selection_str") !== `<@${actor.id}>` || state.guild !== guilds[0].id) return { error: "Invalid member scope" };
        const columns = Array.isArray(args.columns) ? args.columns : [scalar(args, "columns")];
        if (columns.slice(0,6).join("|") !== "{getuserid}|{getusername}|{geteffectivename}|{getroles}|{getnation.getnation_id}|{getnation}") return {error:"Unexpected user projection"};
        const ids = current(state);
        const flags = columns.slice(6).map(col => {
            const id = /^\{hasrole\(role:<@&(\d+)>\)\}$/.exec(col ?? "")?.[1];
            if (!id || !names[id]) throw new Error("Unexpected role ID");
            return ids.has(id);
        });
        return { cells: [columns, [actor.id, actor.name, actor.name, [...ids].map(id => names[id]), actor.nation, actor.nationName, ...flags]] };
    }
    if (name === "permission" && ["self add","self remove"].includes(scalar(args, "command") ?? "")) {
        // The command-level check cannot distinguish a caller from another member;
        // the command applies the assignment rule and third-party staff check.
        return {success: true, message: null};
    }
    if (name === "input_options" && scalar(args,"type") === "Role") return {size: Object.keys(names).length, key_string: Object.keys(names), text: Object.values(names)};
    return undefined;
}
export function preferenceCommand(state: LabState, name: string, args: Args): object[] | undefined {
    if (!active()) return;
    const path = name.replaceAll("/", " ").toLowerCase();
    const output = (content: string) => [{content,success:true}];
    const ids = current(state);
    const target = path === "alerts audit optout" ? audit : path === "alerts enemy optout" ? enemy : path === "alerts bounty opt_out" ? bounty : undefined;
    if (target) {
        assertArgs(args, "optOut");
        const desired = scalar(args, "optOut");
        if (desired !== undefined && desired !== "true" && desired !== "false") throw new Error("Invalid desired state");
        const optOut = desired === undefined ? !ids.has(target) : desired === "true";
        if (optOut) {
            if (ids.has(target)) return output("You are already opted out of " + names[target] + " alerts");
            if (target === bounty) bountyMapped.add(state);
            ids.add(target); return output("Opted out of " + names[target] + " alerts");
        }
        if (!ids.delete(target)) return output("You are not opted out of " + names[target] + " alerts");
        return output(target === enemy ? "Your opt-out role has been removed. However, you lack a role required to opt back in" : "Your opt-out role has been removed");
    }
    if (path === "alerts beige beigealertoptout") { assertArgs(args); return output("Set beige alert mode to NO_ALERTS"); }
    if (path === "role optout") {
        assertArgs(args,"optOut");
        const value = scalar(args,"optOut") ?? "true";
        if (value !== "true" && value !== "false") throw new Error("Invalid opt-out value");
        privacyOptOut.set(state, value === "true");
        return output("Set OPT_OUT to " + value);
    }
    if (path === "self list") { assertArgs(args); return output("Member:\n- Trade chatter\n- Events"); }
    if (path === "self add" || path === "self remove") {
        assertArgs(args,"member","addRole");
        if (scalar(args,"member") !== profiles[state.profile].id) throw new Error("Expected exact acting user");
        if (scalar(args,"addRole") !== known) return output("No permission to assign this role");
        if (path === "self add") ids.add(known); else ids.delete(known);
        return output((path === "self add" ? "Added " : "Removed ") + "Trade chatter " + (path === "self add" ? "to " : "from ") + profiles[state.profile].name);
    }
    return undefined;
}
