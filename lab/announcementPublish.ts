// This bounded synthetic command exercises the existing SSE confirmation and
// recipient reader. No production delivery, DB, network or randomization claim.
import { guilds, nations, profiles } from "./nations";
import type { Args, LabState } from "./fixtures";
import type { WebAnnouncement } from "../src/lib/apitypes";

type Stored = { guild: string; nation: number; value: WebAnnouncement };
const stored: Stored[] = [];
let nextId = 200;
const isOfficer = (state: LabState) => state.profile === "officer" && state.guild === guilds[0].id;
const str = (args: Args, key: string) => typeof args[key] === "string" ? args[key] : undefined;
export function publishPermission(state: LabState, args: Args) {
    if (str(args, "command") !== "announcement create") return undefined;
    return { success: isOfficer(state), message: isOfficer(state) ? null : "ADMIN role required" };
}
export function publishedFor(state: LabState): WebAnnouncement[] {
    return stored.filter(entry => entry.guild === state.guild && entry.nation === profiles[state.profile].nation).map(entry => entry.value);
}

function resolve(selection: string) {
    const ids = new Set<number>();
    const tokens = selection.split(",").map(value => value.trim());
    const membersOnly = tokens.includes("#position>1");
    for (const token of tokens) {
        if (token === "#position>1") continue;
        if (/^aa:\d+$/i.test(token)) {
            nations.filter(n => n.alliance_id === Number(token.slice(3))).forEach(n => ids.add(n.id));
            continue;
        }
        const match = /^(?:nation:|https:\/\/politicsandwar\.com\/nation\/id=)?(\d+)$/i.exec(token);
        const nation = nations.find(n => match ? n.id === Number(match[1]) : n.nation.toLowerCase() === token.toLowerCase());
        if (!nation) throw new Error("Lab fixture: select seeded nations or an alliance");
        ids.add(nation.id);
    }
    return nations.filter(n => ids.has(n.id) && (!membersOnly || n.position > 1));
}
export function publishRecipientTable(_state: LabState, args: Args) {
    if (str(args, "type") !== "DBNation" || !Array.isArray(args.columns) ||
        args.columns.join("|") !== "{getnation_id}|{getnation}") return undefined;
    return { cells: [args.columns, ...resolve(str(args, "selection_str") ?? "").map(n => [n.id, n.nation])], errors: [] };
}

export function publishAnnouncement(state: LabState, args: Args): object[] {
    if (!isOfficer(state)) throw new Error("ADMIN role required");
    const allowed = ["sendTo", "subject", "announcement", "replacements", "channel", "bottomText",
        "sendMail", "sendDM", "requiredVariation", "requiredDepth", "seed", "force"];
    for (const key of Object.keys(args)) if (!allowed.includes(key) || typeof args[key] !== "string") throw new Error("Unsupported argument " + key);
    const recipients = resolve(str(args, "sendTo") ?? "");
    const subject = str(args, "subject") ?? "";
    const message = str(args, "announcement") ?? "";
    if (!recipients.length || !subject || !message) throw new Error("Missing announcement fields");
    if (recipients.some(n => n.alliance_id !== guilds[0].alliance)) throw new Error("Lab fixture: only Copper Coast recipients are seeded");
    if (str(args, "bottomText") && !str(args, "channel")) throw new Error("Bottom text requires a channel");
    // Deliberately only model the single-line, one-term fixture variants.
    // The Java command owns full enumeration, ordering, seed/depth and delivery.
    const line = str(args, "replacements") ?? "";
    if (line.includes("\\n") || str(args, "requiredDepth") || str(args, "requiredVariation") || str(args, "seed")) {
        throw new Error("Lab fixture: advanced variation simulation is not seeded");
    }
    const [term, ...alternatives] = line.split("|");
    if (!term || message.indexOf(term) < 0 || !alternatives.length) throw new Error("No matching phrase with alternatives");
    const variants = [...new Set([message, ...alternatives.map(value => message.replace(term, value))])];
    if (variants.length < recipients.length) return [{ content: "Not enough entropy. Please provide more replacements" }];
    const dm = str(args, "sendDM") === "true", mail = str(args, "sendMail") === "true";
    if (str(args, "force") !== "true") {
        return [{ embeds: [{ title: "Send to " + recipients.length + " nations", description:
            (dm || mail ? "" : "**Warning: No ingame or direct message option has been specified**\n") +
            "Send DM (-d): " + dm + "\nSend Ingame (-m): " + mail + "\nPress to confirm" }],
            buttons: [{ label: "Confirm", cmd: JSON.stringify({ ...args, force: "true", "": "announcement create" }) }] }];
    }
    if (dm || mail || str(args, "channel")) throw new Error("Lab fixture: external delivery outcomes are not seeded");
    const id = ++nextId;
    recipients.forEach((nation, i) => stored.push({
        guild: state.guild!, nation: nation.id, value: { id, type: 0, active: true, title: subject, content: variants[i] },
    }));
    // Seeded command result shape follows AdminCommands.announce: officer variants and ID.
    const result = recipients.map((nation, i) => "```" + variants[i] + "```^ " + nation.nation).join("\n\n");
    return [{ content: result + "\n\n------\n\nAnnouncement ID: " + id }];
}
