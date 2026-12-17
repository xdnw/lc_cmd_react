import { CM, type Argument, type BaseCommand, type AnyCommandPath } from "@/utils/Command";
import { browseCommands, searchCommands } from "./commandSearch";
import { getCommandAndBehavior } from "@/utils/Command";
import type { CommandActionResult } from "./useCommandExecution";
import type { WebOptions } from "@/lib/apitypes";
import { formatResourceMapText, parseResourceMap } from "@/components/ui/resourceMap";
import { grantSetGoals, isGrantSetPath, grantSetDraftError, grantSetReviewBlock } from "./grantSetContext";

export type NationActionContext =
    | { kind: "nation"; id: number; name: string; allianceId?: number; position?: string }
    | { kind: "selected"; ids: readonly number[]; names?: readonly string[] }
    | { kind: "alliance"; id: number; name: string }
    | { kind: "alliances"; ids: readonly number[]; names?: readonly string[] }
    | { kind: "war"; id: number; name: string };

// Target-role evidence, not a second command catalog. These are verified
// paths. The native audit report uses a separate read endpoint; do not bind
// audit run against older backends with implicit channel synchronization, or audit sheet (a write).
// Keep type checks alongside the role so metadata changes fail closed.
type ContextKind = NationActionContext["kind"];
type VerifiedAction = { path: string; argument: string; type: string; selected?: true; selectedOnly?: true; contexts?: readonly ContextKind[]; write?: true; label?: string; decision?: string };
const verifiedActions: readonly VerifiedAction[] = [
    { path: "who", argument: "nationOrAlliances", type: "Set<NationOrAlliance>", selected: true, contexts: ["nation", "selected", "alliance", "alliances"], label: "View nation report" },
    { path: "transfer resources", argument: "receiver", type: "NationOrAlliance", write: true, label: "Send resources" },
    { path: "deposits add", argument: "accounts", type: "Set<NationOrAllianceOrGuildOrTaxid>", selected: true, write: true, label: "Correct recorded deposits" },
    { path: "bank deposit", argument: "nations", type: "Set<DBNation>", selected: true, write: true, label: "Collect resources" },
    { path: "mail send", argument: "nations", type: "Set<DBNation>", selected: true, write: true, label: "Send in-game mail" },
    { path: "nation set rank", argument: "nation", type: "DBNation", write: true, label: "Change alliance position" },
    { path: "war info", argument: "nation", type: "DBNation", label: "War history" },
    { path: "nation loot", argument: "nationOrAlliance", type: "NationOrAlliance", contexts: ["nation", "alliance"], label: "Estimate loot" },
    { path: "project slots", argument: "nation", type: "DBNation", label: "Project slots" },
    { path: "unit history", argument: "nation", type: "DBNation", label: "Military unit history", decision: "Unit" },
    { path: "nation departures", argument: "nationOrAlliance", type: "NationOrAlliance", contexts: ["nation", "alliance"], label: "Membership changes" },
    { path: "nation score", argument: "nation", type: "DBNation", label: "Score calculator" },
    { path: "war counter nation", argument: "target", type: "DBNation", label: "Find war counters" },
    { path: "war blockade find", argument: "allies", type: "Set<DBNation>", label: "Assist blockade" },
    // IACommands.hasNotBoughtSpies validates the supplied alliance set and
    // reports lacking purchases without sending mail or updating channels.
    { path: "audit hasnotboughtspies", argument: "nations", type: "Set<DBNation>", selected: true, label: "Overdue spy purchases" },
    // FACommands: counterparties, never infer the registered acting alliance.
    { path: "alliance treaty list", argument: "alliances", type: "Set<DBAlliance>", contexts: ["alliance", "alliances"], label: "List treaties" },
    { path: "stats_war warscost", argument: "coalition1", type: "Set<NationOrAlliance>", contexts: ["alliance", "alliances"], label: "Compare war costs", decision: "Opposing side · period" },
    { path: "war counter stats", argument: "alliance", type: "DBAlliance", contexts: ["alliance"], label: "Counter statistics" },
    { path: "alliance treaty send", argument: "receivers", type: "Set<DBAlliance>", contexts: ["alliance", "alliances"], write: true, label: "Offer treaty", decision: "From · treaty type · duration" },
    { path: "alliance treaty approve", argument: "senders", type: "Set<DBAlliance>", contexts: ["alliance", "alliances"], write: true, label: "Approve treaty offers", decision: "Receiving alliance" },
    { path: "alliance treaty cancel", argument: "senders", type: "Set<DBAlliance>", contexts: ["alliance", "alliances"], write: true, label: "Cancel treaties", decision: "Acting alliance" },
    { path: "coalition add", argument: "alliances", type: "Set<NationOrAllianceOrGuild>", contexts: ["alliance", "alliances"], write: true, label: "Add to coalition", decision: "Coalition" },
    { path: "coalition remove", argument: "alliances", type: "Set<NationOrAllianceOrGuild>", contexts: ["alliance", "alliances"], write: true, label: "Remove from coalition", decision: "Coalition" },
    { path: "coalition create", argument: "alliances", type: "Set<NationOrAllianceOrGuild>", contexts: ["alliance", "alliances"], write: true, label: "Add to custom coalition", decision: "Coalition name" },
    { path: "stats_war warcost", argument: "war", type: "DBWar", contexts: ["war"], label: "War cost breakdown" },
    { path: "war card", argument: "warId", type: "int", contexts: ["war"], label: "War summary" },
    { path: "war counter url", argument: "war", type: "DBWar", contexts: ["war"], label: "Find counters" },
    { path: "war room list", argument: "nation", type: "DBNation", label: "Find war rooms" },
    ...Object.entries(grantSetGoals).map(([path, goal]): VerifiedAction => ({ path, argument: "receivers", type: "Set<DBNation>", selected: true, selectedOnly: true, write: true, label: goal.label })),
];
const actionsByPath = new Map(verifiedActions.map(action => [action.path, action]));

const nationTypes = new Set(["DBNation", "NationOrAlliance", "NationOrAllianceOrGuild", "NationOrAllianceOrTaxid", "NationOrAllianceOrGuildOrTaxid"]);
const allianceTypes = new Set(["DBAlliance", "NationOrAlliance", "NationOrAllianceOrGuild", "NationOrAllianceOrTaxid", "NationOrAllianceOrGuildOrTaxid"]);
const warTypes = new Set(["DBWar"]);
function compatibleArgument(arg: Argument, kind: ContextKind): boolean {
    const type = arg.getTypeBreakdown();
    const types = kind === "war" ? warTypes : kind === "alliance" || kind === "alliances" ? allianceTypes : nationTypes;
    if (!type.child) return types.has(type.element) || (kind === "nation" && type.element === "NationList");
    return (type.element === "Set" || type.element === "List") && type.child.length === 1
        && !type.child[0].child && types.has(type.child[0].element);
}

function verifiedAction(command: BaseCommand, context: ContextKind) {
    const rule = actionsByPath.get(command.getPathString());
    if (!rule) return;
    const matches = rule.contexts ? rule.contexts.includes(context)
        : context === "selected" ? rule.selected : context === "nation" && !rule.selectedOnly;
    if (!matches) return;
    if (rule.write && rule.path.startsWith("alliance treaty ") &&
        !command.getArguments().some(arg => arg.name === "actingAlliance" && arg.arg.type === "DBAlliance")) return;
    return command.getArguments().some(arg => arg.name === rule.argument && arg.arg.type === rule.type) ? rule : undefined;
}

export type NationActionCandidate = { command: BaseCommand; bound: boolean };
const candidateCache = new Map<ContextKind, NationActionCandidate[]>();
const isGroup = (kind: ContextKind) => kind === "selected" || kind === "alliances";
export function getNationActionCandidates(kind: ContextKind): NationActionCandidate[] {
    let candidates = candidateCache.get(kind);
    if (!candidates) {
        candidates = CM.getCommands().flatMap(command => {
            const bound = !!verifiedAction(command, kind);
            return bound || (!isGroup(kind) && command.getArguments().some(arg => compatibleArgument(arg, kind))) ? [{command, bound}] : [];
        }).sort((a, b) => {
            const rank = (candidate: NationActionCandidate) => candidate.bound
                ? verifiedActions.findIndex(rule => rule.path === candidate.command.getPathString()) : verifiedActions.length;
            return rank(a) - rank(b) || a.command.getPathString().localeCompare(b.command.getPathString());
        });
        const unbound = candidates.filter(candidate => !candidate.bound);
        if (unbound.length) {
            const rank = new Map(browseCommands(unbound.map(candidate => candidate.command)).map((command, index) => [command, index]));
            candidates = [...candidates.filter(candidate => candidate.bound), ...unbound.sort((a, b) => rank.get(a.command)! - rank.get(b.command)!)];
        }
        candidateCache.set(kind, candidates);
    }
    return candidates;
}

export function contextName(context: NationActionContext): string {
    return context.kind === "selected" || context.kind === "alliances" ? `${context.ids.length} selected` : context.name;
}

export function actionCandidateLabel(candidate: NationActionCandidate, kind: ContextKind): string {
    const path = candidate.command.getPathString();
    if (candidate.bound && path === "who" && (kind === "alliance" || kind === "alliances")) return "View alliance report";
    if (candidate.bound && nationActionLabel(path)) return nationActionLabel(path)!;
    const words = path.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/_/g, " ");
    return words.charAt(0).toUpperCase() + words.slice(1);
}

const readableArgument = (name: string) => name.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/_/g, " ").toLowerCase();
export function actionCandidateDecision(candidate: NationActionCandidate, kind: ContextKind): string {
    const rule = verifiedAction(candidate.command, kind);
    if (rule?.decision) return rule.decision;
    const args = candidate.command.getArguments();
    const remaining = args.filter(arg => !arg.arg.optional && arg.name !== rule?.argument);
    if (!rule) {
        const roles = args.filter(arg => compatibleArgument(arg, kind));
        const choices = [...new Set([...roles, ...remaining])].map(arg => readableArgument(arg.name));
        return choices.length ? "Set " + choices.slice(0, 3).join(" · ") : "";
    }
    return remaining.map(arg => readableArgument(arg.name)).slice(0, 3).join(" · ");
}

export function searchNationActions(candidates: NationActionCandidate[], query: string, kind?: ContextKind): NationActionCandidate[] {
    const byCommand = new Map(candidates.map(candidate => [candidate.command, candidate]));
    const commands = candidates.map(candidate => candidate.command);
    const matches = searchCommands(commands, /\b(fund|funding)\b/i.test(query) ? query.replace(/\b(fund|funding)\b/gi, "grant") : query);
    // The catalog describes spy purchases using "spies". Keep the common
    // singular query useful when the shared ranker found nothing, without
    // replacing or bypassing it for literal commands and other intents.
    const ranked = matches.length === 0 && /\bspy\b/i.test(query)
        ? searchCommands(commands, query.replace(/\bspy\b/gi, "spies"))
        : matches;
    if (!kind || !query.trim() || query.trimStart().startsWith("/")) return ranked.map(command => byCommand.get(command)!);
    const words = query.trim().toLowerCase().split(/\s+/);
    const intentMatches = candidates.filter(candidate => candidate.bound && words.every(word => actionCandidateLabel(candidate, kind).toLowerCase().includes(word)));
    return [...new Set([...intentMatches, ...ranked.map(command => byCommand.get(command)!)])];
}

export function nationActionInitialValues(command: BaseCommand, context: NationActionContext): Record<string, string> | null {
    const ids = context.kind === "selected" || context.kind === "alliances" ? context.ids : [context.id];
    if (!ids.length || ids.some(id => !Number.isSafeInteger(id) || id <= 0)) return null;
    const rule = verifiedAction(command, context.kind);
    if (!rule) return !isGroup(context.kind) && command.getArguments().some(arg => compatibleArgument(arg, context.kind)) ? {} : null;
    const prefix = context.kind === "war" ? "" : context.kind === "alliance" || context.kind === "alliances" ? "AA:" : "nation:";
    return { [rule.argument]: [...new Set(ids)].map(id => prefix + id).join(",") };
}

export function isBoundNationWrite(path: string): boolean {
    return actionsByPath.get(path)?.write === true;
}

export function nationActionLabel(path: string): string | undefined {
    return actionsByPath.get(path)?.label;
}

type Draft = Record<string, string | string[]>;
const scalar = (value: unknown) => typeof value === "string" ? value : "";
const enabled = (value: unknown) => scalar(value).toLowerCase() === "true";

export function contextualBinding(path: string, context: NationActionContext): Record<string, string> | null {
    const command = CM.get(path.split(" ") as AnyCommandPath);
    const values = nationActionInitialValues(command, context);
    return values && Object.keys(values).length ? values : null;
}

export function contextualWriteBinding(path: string, context: NationActionContext): Record<string, string> | null {
    return isBoundNationWrite(path) ? contextualBinding(path, context) : null;
}

export function contextualWriteDraftError(path: string, context: NationActionContext, values: Draft): string | undefined {
    const binding = contextualWriteBinding(path, context);
    if (!binding || Object.entries(binding).some(([key, value]) => scalar(values[key]) !== value)
        || values.force || values.apiKey) return "Reopen the action from the intended subject.";
    if (isGrantSetPath(path)) return grantSetDraftError(path, context, values);
    if (path === "deposits add") {
        const amount = scalar(values.amount);
        if (formatResourceMapText(amount) === "—" || !Object.keys(parseResourceMap(amount)).length) return "Enter a signed deposit adjustment.";
        if (!scalar(values.note).trim()) return "Choose the deposit note.";
    }
    if (path === "bank deposit") {
        if (values.sheetAmounts) return "Use the checked nations, not a sheet.";
        const error = collectionDraftError(values);
        if (error) return error;
    }
    if (path === "mail send" && (!scalar(values.subject).trim() || !scalar(values.message).trim())) return "Enter a subject and message.";
    return undefined;
}

export function subjectActionDraftError(path: string, context: NationActionContext, values: Draft, registered: readonly number[]): string | undefined {
    const binding = contextualBinding(path, context);
    if (!binding || Object.entries(binding).some(([key, value]) => scalar(values[key]) !== value))
        return "The subject changed. Reopen this action.";
    if (path === "stats_war warcost" && enabled(values.reimburse)) return "Use the war's reimbursement action to send funds.";
    if (isBoundNationWrite(path)) {
        if (values.force || values.apiKey) return "Reopen this action.";
        if (path.startsWith("alliance treaty ")) {
            const raw = scalar(values.actingAlliance);
            const id = Number(raw.match(/^(?:aa:|alliance:)?([1-9]\d*)$/i)?.[1]);
            if (!registered.includes(id)) return "Choose an acting alliance from this server.";
            const targets = context.kind === "alliances" ? context.ids : context.kind === "alliance" ? [context.id] : [];
            if (targets.includes(id)) return "The acting alliance cannot also be a counterparty.";
            if (path.endsWith("send")) {
                if (new Set(targets).size > 100) return "Choose at most 100 alliance recipients per offer.";
                if (!scalar(values.type) || !/^\d+$/.test(scalar(values.days)) || Number(values.days) <= 0) return "Choose a treaty type and duration.";
            }
        }
        if (path.startsWith("coalition ") && !scalar(values.coalitionName).trim()) return path === "coalition create" ? "Enter a coalition name." : "Choose a coalition.";
    }
    return undefined;
}

const reserveMaps = ["keepTotal", "keepPerCity", "raws_days_by_resource", "unitResources"] as const;
function collectionDraftError(values: Draft): string | undefined {
    const amount = scalar(values.amount);
    const factor = scalar(values.keepWarchestFactor);
    const days = scalar(values.rawsDays);
    const hasReserve = !!(factor || days || reserveMaps.some(key => scalar(values[key])));
    if (amount && hasReserve) return "Choose exact amounts or reserve rules, not both.";
    if (!amount && !hasReserve) return "Enter an amount or a reserve rule.";
    if (amount) {
        if ("credits" in parseResourceMap(amount)) return "P&W bank deposits cannot include credits.";
        const quantities = Object.values(parseResourceMap(amount));
        if (formatResourceMapText(amount) === "—" || !quantities.length || quantities.some(n => n < 0))
            return "Enter positive collection amounts.";
    }
    for (const key of reserveMaps) {
        const map = scalar(values[key]);
        if (!map) continue;
        if ("credits" in parseResourceMap(map)) return "P&W bank deposits cannot include credits.";
        const quantities = Object.values(parseResourceMap(map));
        if (formatResourceMapText(map) === "—" || !quantities.length || quantities.some(n => n < 0 || (key === "raws_days_by_resource" && n < 1 / 12) || (key === "unitResources" && (!Number.isInteger(n) || n > 2147483647))))
            return "Enter valid reserve quantities.";
    }
    if (factor && (!Number.isFinite(Number(factor)) || Number(factor) <= 0)) return "Enter a positive warchest multiplier.";
    if (days && (!Number.isFinite(Number(days)) || Number(days) < 1 / 12)) return "Enter at least two hours of consumption.";
    if ((enabled(values.rawsNoCash) || enabled(values.rawsNoDailyCash)) && !days && !values.raws_days_by_resource)
        return "Choose consumption days before its cash options.";
    if (enabled(values.rawsNoCash) && enabled(values.rawsNoDailyCash)) return "Choose one consumption cash option.";
    if (enabled(values.units_no_cash) && !values.unitResources) return "Choose unit purchases before excluding cash.";
    if (scalar(values.customMessage).trim() && !enabled(values.mailResults) && !enabled(values.dm))
        return "Choose mail or DM to send a custom message.";
    return undefined;
}

// A review may only add force to the exact action already reviewed.
export function contextualWriteReviewBlock(path: string, context: NationActionContext, result: CommandActionResult, values: Draft): string | undefined {
    if (result.status !== "action") return undefined;
    if (isGrantSetPath(path)) return grantSetReviewBlock(path, context, result, values);
    const binding = contextualWriteBinding(path, context);
    if (!binding) return "The review no longer matches this action.";
    const expected: Draft = { ...values, ...binding };
    const buttons = result.messages.flatMap(frame => Array.isArray(frame.buttons) ? frame.buttons : [])
        .filter(button => typeof button?.cmd === "string" && button.cmd.trim());
    const exact = buttons.length > 0 && buttons.every(button => {
        try {
            const parsed = getCommandAndBehavior(button.cmd);
            if (parsed.command !== path || !enabled(parsed.args.force) || parsed.args.apiKey) return false;
            const keys = new Set([...Object.keys(expected), ...Object.keys(parsed.args)]);
            keys.delete("force");
            return [...keys].every(key => {
                if (["sendFromGuildAccount", "doNotUpdateDiscord", "rawsNoCash", "rawsNoDailyCash", "units_no_cash", "mailResults", "dm", "useApi"].includes(key)) return enabled(expected[key]) === enabled(parsed.args[key]);
                const actual = parsed.args[key];
                return (actual === undefined || typeof actual === "string") && scalar(expected[key]) === scalar(actual);
            });
        } catch { return false; }
    });
    return exact ? undefined : "The review does not match the chosen action. Reopen it before proceeding.";
}

export type AlliancePositionChoice = { value: string; label: string };

// IDs are per alliance; the endpoint qualifies names in multi-alliance guilds.
export function alliancePositionChoices(payload: WebOptions | undefined, allianceId: number | undefined,
    registeredAlliances: readonly number[]): AlliancePositionChoice[] {
    if (!allianceId || !registeredAlliances.includes(allianceId) || !payload?.key_numeric || !payload.text) return [];
    const prefix = `${allianceId}:`;
    return payload.key_numeric.flatMap((id, i) => {
        const label = payload.text?.[i]?.trim();
        if (!Number.isSafeInteger(id) || id <= 0 || !label) return [];
        const qualified = label.startsWith(prefix);
        if (!qualified && (registeredAlliances.length !== 1 || /^\d+:/.test(label))) return [];
        const name = qualified ? label.slice(prefix.length) : label;
        return name ? [{ value: `${allianceId}:${id}`, label: name }] : [];
    });
}
