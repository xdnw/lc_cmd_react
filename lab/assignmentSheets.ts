import { assertArgs, guilds, scalar, type Args, type LabState } from "./fixtures";

const warSheet = "sheet:LABAssignedWars";
const oldSheet = "sheet:LABLegacyWars";
const spySheet = "sheet:LABAssignedSpies";
const generatedDocument = "https://docs.google.com/spreadsheets/d/LABAssignedSpies/";
const spySources = [spySheet, spySheet + ",12", generatedDocument + "edit#gid=12"];
type Assignment = { attacker: number; defender: number };
const war: Assignment[] = [{ attacker: 92001, defender: 92003 }, { attacker: 92002, defender: 92003 }, { attacker: 92002, defender: 92004 }];
const spy: Assignment[] = [{ attacker: 92001, defender: 92003 }, { attacker: 92002, defender: 92004 }];
const fail = (content: string) => [{ content, success: false }];
const summary = "header_row: 1\nattacker_1: B1";
const value = (args: Args, key: string) => scalar(args, key) ?? "";
const selection = (text: string, nation: number) => !text || text === "*" || text.split(",").some(id => id === String(nation) || id === "nation:" + nation);

// Bounded synthetic rows, matching the real response shapes. No Google or
// P&W calls; intentional mixed mail/DM outcomes exercise returned files.
export function assignmentCommand(state: LabState, name: string, args: Args): object[] | undefined {
    const path = name.replaceAll("/", " ").toLowerCase();
    if (!["spy sheet generate", "war sheet validate", "spy sheet validate", "mail targets"].includes(path)) return undefined;
    if (path === "spy sheet generate") {
        // Mirrors the current command response, not a local allocation solver.
        if (state.guild !== guilds[0].id || !["officer", "member"].includes(state.profile)) return fail("No permission: Requires MEMBER");
        assertArgs(args, "attackers", "defenders", "allowedTypes", "checkEspionageSlots", "prioritizeKills", "maxDef", "doubleOps", "removeSheets", "sheet", "prioritizeAlliances", "attackerWeighting", "defenderWeighting", "forceUpdate");
        if (!value(args, "attackers") || !value(args, "defenders")) return fail("Choose attackers and defenders");
        if (value(args, "sheet") && !spySources.includes(value(args, "sheet"))) return fail("Sheet not found");
        return [{ content: value(args, "sheet") ? generatedDocument + "#gid=12" : generatedDocument }];
    }
    if (state.profile !== "officer" || state.guild !== guilds[0].id) return fail("No permission: Requires MILCOM");
    if (path === "war sheet validate") {
        assertArgs(args, "sheet", "maxWars", "nationsFilter", "attackerFilter", "useLeader", "headerRow");
        if (![warSheet, oldSheet].includes(value(args, "sheet"))) return fail("Sheet not found");
        const maxWars = Number(value(args, "maxWars") || 3);
        const error = maxWars < 2 ? "92002 has more than " + maxWars + " offensive assignments\n" : "";
        return [{ content: error + "```\nheader_row: " + (Number(value(args, "headerRow") || 0) + 1) + "\nattacker_1: B1\n```\n" + (error ? "" : "**All checks passed**"), success: true }];
    }
    if (path === "spy sheet validate") {
        assertArgs(args, "sheet", "dayChange", "filter", "useLeader");
        if (!spySources.includes(value(args, "sheet"))) return fail("Sheet not found");
        return [{ content: "```\n" + summary + "\n```\n**All checks passed**", success: true }];
    }
    assertArgs(args, "blitzSheet", "spySheet", "useLeader", "allowedNations", "allowedEnemies", "header", "sendFromGuildAccount", "hideDefaultBlurb", "dm", "force");
    const warInput = value(args, "blitzSheet"), spyInput = value(args, "spySheet");
    if ((!warInput && !spyInput) || (warInput && ![warSheet, oldSheet].includes(warInput)) || (spyInput && !spySources.includes(spyInput))) return fail("Sheet not found");
    const old = warInput === oldSheet;
    const recipient = (row: Assignment) => selection(value(args, "allowedNations"), row.attacker);
    const defender = (row: Assignment) => old || selection(value(args, "allowedEnemies"), row.defender);
    const wars = warInput ? war.filter(row => recipient(row) && defender(row)) : [];
    const spies = spyInput ? spy.filter(row => recipient(row) && defender(row)) : [];
    const all = [...wars, ...spies];
    const recipients = [...new Set(all.map(row => row.attacker))];
    if (!recipients.length) return [{ content: "No assignments match the selected recipients and defenders.", success: true }];
    const dm = value(args, "dm").toLowerCase() === "true";
    const force = value(args, "force").toLowerCase() === "true";
    if (!force) {
        return [{ embeds: [{
            title: wars.length + " wars & " + spies.length + " spyops to " + recipients.length + " nations",
            description: "**subject:** `Targets-2026-12-16/0`\n\n" +
                (old ? "" : "**Defenders included:** " + new Set(all.map(row => row.defender)).size + "\n\n") +
                (dm ? "**Also send Discord DMs:** " + recipients.length + " nations\n\n" : "") +
                (warInput ? "War Blitz Sheet Summary:\n" + summary + "\n" : "") +
                (spyInput ? "Spy Blitz Sheet Summary:\n" + summary : ""),
        }], buttons: [{ label: "Confirm", cmd: JSON.stringify({ ...args, "": "mail targets", force: "true" }) }, { label: "Cancel", cmd: "" }] }];
    }
    const mailErrors = recipients.includes(92002) ? [92002] : [];
    const dmErrors = dm && recipients.includes(92001) ? [92001] : [];
    return [{ content: "P&W mail: " + (recipients.length - mailErrors.length) + " accepted of " + recipients.length + " attempted (" + mailErrors.length + " failed or unconfirmed)" +
        (dm ? "\nDiscord DMs: " + (recipients.length - dmErrors.length) + " sent of " + recipients.length + " attempted (" + dmErrors.length + " failed or unconfirmed)" : ""),
        ...((mailErrors.length || dmErrors.length) ? { files: { "Errors.txt": [mailErrors.length ? "Mail errors:\n- 92002: NON_MAIL_KEY" : "", dmErrors.length ? "DM errors:\n- 92001: No discord user set" : ""].filter(Boolean).join("\n") } } : {}) }];
}
