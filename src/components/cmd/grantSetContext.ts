import { parseTimediffMs } from "@/lib/temporal";
import { parseResourceMap } from "@/components/ui/resourceMap";
import { CM, getCommandAndBehavior, type AnyCommandPath } from "@/utils/Command";
import type { NationActionContext } from "./contextualNationActions";
import type { CommandActionResult, CommandMessage } from "./useCommandExecution";

type Draft = Record<string, string | string[]>;
const scalar = (value: unknown) => typeof value === "string" ? value.trim() : "";
const enabled = (value: unknown) => scalar(value).toLowerCase() === "true";

// Only the direct GrantCommands set-taking operations. Templates and cost
// sheets have different contracts. The metadata check is in the shared registry.
export const grantSetGoals = {
    "grant city": { label: "Grant cities", options: ["upTo"] },
    "grant infra": { label: "Grant infrastructure", options: ["single_new_city"] },
    "grant land": { label: "Grant land", options: [] },
    "grant project": { label: "Grant a project", options: [] },
    "grant research": { label: "Grant research", options: ["research_from_zero"] },
    "grant build": { label: "Grant city builds", options: ["grant_infra", "grant_land"] },
    "grant unit": { label: "Grant military units", options: ["no_cash"] },
    "grant mmr": { label: "Grant MMR", options: ["is_additional_units"] },
    "grant consumption": { label: "Grant attack resources", options: ["missiles", "nukes"] },
    "grant warchest": { label: "Grant warchest", options: [] },
} as const;

export type GrantSetPath = keyof typeof grantSetGoals;
export function isGrantSetPath(path: string): path is GrantSetPath {
    return Object.prototype.hasOwnProperty.call(grantSetGoals, path);
}

export function grantGoalHint(path: GrantSetPath, values: Draft): string {
    switch (path) {
        case "grant city": return enabled(values.upTo) ? "Target city count per nation · money" : "Additional cities per nation · money";
        case "grant infra": return enabled(values.single_new_city) ? "Target infrastructure for one new city · money" : "Target infrastructure per city · money";
        case "grant land": return "Target land per city · money";
        case "grant unit": return (enabled(values.only_missing_units) ? "Target unit counts" : "Additional units") + (enabled(values.scale_per_city) ? " per city" : " per nation") + " · purchase cost";
        case "grant mmr": return enabled(values.is_additional_units) ? "Additional units at the chosen MMR · purchase cost" : "Fill to the chosen MMR · purchase cost";
        case "grant research": return enabled(values.research_from_zero) ? "Cost from research level zero" : "Cost to reach the chosen research levels";
        case "grant warchest": return "Multiplier of the configured per-city warchest";
        case "grant consumption": return "Resources for the specified attacks per nation";
        case "grant build": return enabled(values.is_new_city) ? "Build cost for a new city" : "Cost to reach the chosen build";
        default: return "";
    }
}

export const grantFundingOptions = ["onlySendMissingFunds", "use_receiver_tax_account"] as const;

// Do not offer arguments whose advertised behavior is not implemented, or
// notification switches that send a role ping during the preview itself.
export function editableGrantArgument(path: GrantSetPath, name: string, count: number): boolean {
    return !["receivers", "force", "ping_role"].includes(name)
        && !(count > 1 && ["ping_when_sent", "city_ids"].includes(name))
        && !(path === "grant land" && name === "single_new_city")
        && !(path === "grant mmr" && ["mode", "multiplier"].includes(name));
}

export function grantSetDraftError(path: GrantSetPath, context: NationActionContext, values: Draft): string | undefined {
    if (context.kind !== "selected") return "Choose the recipients from the roster.";
    const count = new Set(context.ids).size;
    if (values.key || values.sheet || values.calling_command || values.ping_role ||
        (count > 1 && (enabled(values.ping_when_sent) || values.city_ids))) return "Reopen the grant from the intended selection.";
    if (path === "grant land" && enabled(values.single_new_city)) return "Single-new-city land funding is unavailable.";
    if (path === "grant mmr" && ((scalar(values.mode) && scalar(values.mode).toUpperCase() !== "FULL") || (scalar(values.multiplier) && scalar(values.multiplier) !== "1"))) return "Only full MMR with one buy is available.";
    if (values.tax_account && enabled(values.use_receiver_tax_account)) return "Choose a tax account or the recipients’ tax accounts, not both.";
    const command = CM.get(path.split(" ") as AnyCommandPath);
    const required = command.getArguments().filter(arg => !arg.arg.optional && arg.name !== "receivers");
    if (required.some(arg => !scalar(values[arg.name]))) return "Enter the grant goal.";
    if (path === "grant consumption") {
        const counts = ["soldier_attacks", "tank_attacks", "airstrikes", "naval_attacks", "missiles", "nukes"].map(key => Number(scalar(values[key]) || "0"));
        if (counts.some(count => !Number.isSafeInteger(count) || count < 0) || !counts.some(count => count > 0)) return "Choose at least one attack or weapon use.";
    }
    return undefined;
}

// The server canonicalizes bound entities into qualified IDs in generated
// continuation arguments. Do not accept an ambiguous name as a match.
function qualifiedId(value: unknown, kind: "nation" | "aa" | "tax_id"): string {
    const raw = scalar(value);
    if (!raw) return "";
    const prefix = kind === "aa" ? "(?:aa|alliance)" : kind;
    const match = raw.match(new RegExp("^(?:" + prefix + ":)?([1-9]\\d*)$", "i"))
        ?? (kind === "tax_id" ? null : raw.match(new RegExp("^https?://(?:www\\.)?politicsandwar\\.com/" + (kind === "aa" ? "alliance" : "nation") + "/id=([1-9]\\d*)/?$", "i")));
    return match ? match[1] : raw;
}
const fundingIds = { nation_account: "nation", ingame_bank: "aa", offshore_account: "aa", tax_account: "tax_id" } as const;
const fundingFlags = ["use_receiver_tax_account", "deduct_as_cash", "bypass_checks"] as const;
const fundingKeys = [...Object.keys(fundingIds), ...fundingFlags, "expire", "decay", "bank_note", "escrow_mode"];

function sameFunding(expected: Draft, actual: Draft): boolean {
    if (Object.entries(fundingIds).some(([key, kind]) => qualifiedId(expected[key], kind) !== qualifiedId(actual[key], kind))) return false;
    if (fundingFlags.some(key => enabled(expected[key]) !== enabled(actual[key]))) return false;
    for (const key of ["expire", "decay"]) {
        const a = scalar(expected[key]), b = scalar(actual[key]);
        if (a !== b && (!a || !b || parseTimediffMs(a) === null || parseTimediffMs(a) !== parseTimediffMs(b))) return false;
    }
    const normalizeNote = (value: unknown) => scalar(value).replace(/^#?(grant|ignore|deposit|loan)$/i, (_, name: string) => "#" + name.toLowerCase());
    return normalizeNote(expected.bank_note || "#grant") === normalizeNote(actual.bank_note)
        && scalar(expected.escrow_mode).toUpperCase() === scalar(actual.escrow_mode).toUpperCase();
}

function originalGrantMatches(path: GrantSetPath, expected: Draft, raw: string): boolean {
    try {
        const original = getCommandAndBehavior(raw);
        if (original.command !== path || enabled(original.args.force)) return false;
        const args = CM.get(path.split(" ") as AnyCommandPath).getArguments();
        return args.every(arg => {
            if (fundingKeys.includes(arg.name)) return true;
            if (arg.arg.type === "boolean") return enabled(expected[arg.name]) === enabled(original.args[arg.name]);
            return scalar(expected[arg.name] || arg.arg.def) === scalar(original.args[arg.name] || arg.arg.def);
        }) && sameFunding(expected, { ...original.args, bank_note: original.args.bank_note || "#grant" });
    } catch { return false; }
}

export function grantBulkDecision(frame: CommandMessage) {
    const embeds = Array.isArray(frame.embeds) ? frame.embeds : [];
    if (embeds.length !== 1 || typeof embeds[0]?.title !== "string" || typeof embeds[0]?.description !== "string") return null;
    const title = /^Transfer ~\$([^\n]+) to \((\d+) nations(?: in \d+ AAs)?\)$/.exec(embeds[0].title);
    const description: string = embeds[0].description;
    const total = /^Total: `([^`]+)`/m.exec(description)?.[1];
    const note = /^Note: `([^`]+)`/m.exec(description)?.[1];
    if (!title || !total || !note) return null;
    const costs = Object.values(parseResourceMap(total));
    const count = Number(title[2]);
    if (!Number.isSafeInteger(count) || count <= 0 || !costs.some(amount => amount > 0) || costs.some(amount => amount < 0)) return null;
    return { count, value: title[1], total, note, description };
}

const reviewMismatch = "The grant review does not match this selection or funding. Review again.";
// Multi-receiver grants generate a transfer sheet and a server approval UUID.
// For one recipient the server instead returns an ordinary transfer preview,
// with the originating grant JSON. Neither path may rerun the grant with force.
export function grantSetReviewBlock(path: GrantSetPath, context: NationActionContext, result: CommandActionResult, values: Draft): string | undefined {
    if (result.status !== "action") return undefined;
    if (context.kind !== "selected" || grantSetDraftError(path, context, values)) return reviewMismatch;
    const ids = [...new Set(context.ids)];
    if (scalar(values.receivers) !== ids.map(id => "nation:" + id).join(",")) return reviewMismatch;
    const commands = result.messages.flatMap(frame => (Array.isArray(frame.buttons) ? frame.buttons : [])
        .filter(button => typeof button?.cmd === "string" && button.cmd.trim()).map(button => ({ button, frame })));
    if (commands.length !== 1) return reviewMismatch;
    try {
        const { command, args } = getCommandAndBehavior(commands[0].button.cmd);
        if (!sameFunding(values, args)) return reviewMismatch;
        const allowed = new Set(fundingKeys);
        if (ids.length > 1) {
            const decision = grantBulkDecision(commands[0].frame);
            if (!decision || decision.count > ids.length) return reviewMismatch;
            if (command !== "transfer bulk" || !enabled(args.force)
                || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(scalar(args.key))
                || !/^(?:sheet:[\w-]+|https:\/\/docs\.google\.com\/spreadsheets\/d\/[\w-]+(?:\/edit)?(?:[?#].*)?)$/i.test(scalar(args.sheet))) return reviewMismatch;
            ["force", "key", "sheet"].forEach(key => allowed.add(key));
        } else {
            if (command !== "transfer resources" || enabled(args.force)
                || qualifiedId(args.receiver, "nation") !== String(ids[0])
                || !originalGrantMatches(path, values, scalar(args.calling_command))
                || enabled(args.ping_when_sent) !== enabled(values.ping_when_sent)) return reviewMismatch;
            const costs = Object.values(parseResourceMap(scalar(args.transfer)));
            if (!costs.length || costs.some(amount => amount < 0) || !costs.some(amount => amount > 0)) return reviewMismatch;
            ["receiver", "transfer", "calling_command", "ping_when_sent", "force"].forEach(key => allowed.add(key));
        }
        return Object.keys(args).every(key => allowed.has(key)) ? undefined : reviewMismatch;
    } catch { return reviewMismatch; }
}
