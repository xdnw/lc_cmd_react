import { COMMANDS } from "@/lib/commands";
import { formatResourceMapText, parseResourceMap } from "../ui/resourceMap";
import type { CommandActionResult, CommandMessage } from "./useCommandExecution";
import { getCommandAndBehavior } from "@/utils/Command";

export type ResourceAmounts = Record<string, number>;
const resourceKeys = COMMANDS.options.ResourceType.options.map(key => key.toLowerCase());

function amounts(text: string, allowSigned = false): ResourceAmounts | undefined {
    if (!/^\{[^{}]*\}$/.test(text) || formatResourceMapText(text) === "—") return undefined;
    const values = parseResourceMap(text);
    if (Object.entries(values).some(([key, value]) => !resourceKeys.includes(key) || (!allowSigned && value < 0))) return undefined;
    return values;
}

function embeds(messages: readonly CommandMessage[]): { title: string; body: string }[] {
    return messages.flatMap(message => {
        const values = Array.isArray(message.embeds) ? message.embeds : message.embed ? [message.embed] : [];
        return values.flatMap(value => typeof value?.title === "string" && typeof value?.description === "string" ?
            [{ title: value.title, body: value.description.replace(/\r\n/g, "\n") }] : []);
    });
}

/** The explicit TransferResult failures that support grant requests. Bind
 * the returned amount to the actual own recipient, not a stale editor,
 * converted worth, partial/uncertain result, or another nation. */
export function returnedFailedTransferAmount(messages: readonly CommandMessage[], nationId: number): ResourceAmounts | undefined {
    let result: ResourceAmounts | undefined;
    const entries = embeds(messages);
    if (entries.length !== 1) return undefined;
    for (const { title, body } of entries) {
        if (!title.startsWith("Failed to transfer to ") || !/\((INSUFFICIENT_FUNDS|GRANT_REQUIREMENT|AUTHORIZATION)\)$/.test(title)) continue;
        const matched = body.match(/^\*\*Status:\*\* `(INSUFFICIENT_FUNDS|GRANT_REQUIREMENT|AUTHORIZATION)`\n\*\*To:\*\* ([^\n]+)\n\*\*Amount:\*\* `(\{[^{}\n]*\})`(?:\n|$)/);
        if (!matched || !title.endsWith("(" + matched[1] + ")")) continue;
        // The first linked subject is the receiver, not the adjacent alliance
        // or a nation mentioned in response prose.
        const receiver = matched[2].split(" | ")[0];
        const to = receiver.match(/^\[[^\n]*\]\(<?https?:\/\/(?:[a-z]+\.)?politicsandwar\.com\/nation\/id=(\d+)>?\)$/i)
            ?? receiver.match(/^<?https?:\/\/(?:[a-z]+\.)?politicsandwar\.com\/nation\/id=(\d+)>?$/i);
        if (!to || Number(to[1]) !== nationId) continue;
        const value = amounts(matched[3]);
        if (!value || !Object.values(value).some(amount => amount > 0) || result) return undefined;
        result = value;
    }
    return result;
}

export type OwnStockpile = {
    title: string; stockpile: ResourceAmounts; worth: string;
    missing?: ResourceAmounts; excess?: ResourceAmounts;
    originalMatches?: true;
};

// ResourceType.resourcesToFancyString prints the same rounded amounts as
// its canonical map. Only put the table on demand when every row matches.
function stockpileTableMatches(table: string, rawMap: string): boolean {
    const lines = table.trimEnd().split("\n");
    if (lines.shift()?.trimEnd() !== "Resource   | Amount" || lines.shift() !== "-----------+-----------------+") return false;
    const values = new Map<string, string>();
    const body = rawMap.slice(1, -1);
    if (body) for (const entry of body.split(/,\s*(?=[A-Z]+=)/)) {
        const match = /^([A-Z]+)=([\d,.+-]+)$/.exec(entry);
        if (!match || !resourceKeys.includes(match[1].toLowerCase()) || values.has(match[1])) return false;
        values.set(match[1], match[2]);
    }
    const seen = new Set<string>();
    for (const line of lines) {
        const row = /^([A-Z]+) +\| +([\d,.+-]+) *$/.exec(line);
        if (!row || !resourceKeys.includes(row[1].toLowerCase()) || seen.has(row[1])) return false;
        // The table and map use the same MathMan formatter. Comparing the
        // actual tokens avoids treating two rounded JS numbers as identical.
        if (row[2] !== (values.get(row[1]) ?? "0")) return false;
        seen.add(row[1]);
    }
    return [...values.keys()].every(key => seen.has(key));
}

function standaloneStockpile(messages: readonly CommandMessage[]) {
    if (messages.length !== 1) return false;
    const frame = messages[0];
    const populated = (value: unknown) => value != null &&
        (typeof value === "object" ? Object.keys(value).length > 0 : Boolean(value));
    const entries = Array.isArray(frame.embeds) ? frame.embeds : frame.embed ? [frame.embed] : [];
    return entries.length === 1 && !(frame.embed && frame.embeds) && !["content", "buttons", "files", "images", "tables", "action", "error"].some(key => populated(frame[key])) &&
        Object.entries(entries[0]).every(([key, value]) => ["title", "description", "color"].includes(key) || !populated(value));
}

/** Read the canonical map, never scrape approximate monetary values or a denial. */
export function returnedStockpile(messages: readonly CommandMessage[]): OwnStockpile | undefined {
    for (const { title, body } of embeds(messages)) {
        if (!title.endsWith(" stockpile")) continue;
        const match = body.match(/^\s*```Resource[^\n]*\n[\s\S]*?```\s*\*\*Total\*\*:\s*(worth ~\$[^\n]+)\n```(\{[^{}\n]*\})```([\s\S]*)$/);
        if (!match) continue;
        const stockpile = amounts(match[2]);
        if (!stockpile) continue;
        const remaining = match[3].trim();
        const result: OwnStockpile = { title, stockpile, worth: match[1] };
        let rest = remaining;
        for (const part of remaining.matchAll(/(Missing|Excess) Warchest:\s*```(\{[^{}\n]*\})```/g)) {
            const map = amounts(part[2]);
            const key = part[1] === "Missing" ? "missing" : "excess";
            if (!map || result[key]) return undefined;
            result[key] = map;
            rest = rest.replace(part[0], "");
        }
        if (rest.trim()) continue;
        if (result.missing || result.excess) {
            result.missing ??= {};
            result.excess ??= {};
        }
        const table = /^\s*```(Resource[^\n]*\n[\s\S]*?)```/.exec(body)?.[1];
        if (table && stockpileTableMatches(table, match[2]) && standaloneStockpile(messages)) result.originalMatches = true;
        return result;
    }
}

export type GrantAccess = "Grant Self" | "Grant Others" | "Disabled" | "No Access";
export type GrantTemplateRow = { name: string; type: string; access: GrantAccess; terms: string };
const types = "CITY|PROJECT|BUILD|INFRA|LAND|RAWS|WARCHEST|RESEARCH";

/** The list is a role-access grouping, not recipient-specific eligibility. */
export function returnedGrantTemplates(messages: readonly CommandMessage[]): GrantTemplateRow[] | undefined {
    const rows: GrantTemplateRow[] = [];
    const seen = new Set<string>();
    let access: GrantAccess | undefined;
    for (const message of messages) {
        if (typeof message.content !== "string") continue;
        for (const line of message.content.split(/\r?\n/)) {
            const group = line.match(/^### (Grant Self|Grant Others|Disabled|No Access):\s*$/);
            if (group) { access = group[1] as GrantAccess; continue; }
            if (!access || !line.startsWith("- ")) continue;
            const match = line.match(new RegExp("^\\- ([A-Z0-9_-]+) \\| (" + types + ")(?=tax_id=|[ ,|#]|$)(.*)$"));
            if (!match) return undefined;
            if (seen.has(match[1])) continue;
            seen.add(match[1]);
            rows.push({ name: match[1], type: match[2], access, terms: match[3].trim().replace(/^\|\s*/, "") });
        }
    }
    return rows.length ? rows : undefined;
}

export type GrantInfo = { cost: ResourceAmounts; errors?: string; warnings?: string; instructions?: string; requestedPerCity?: ResourceAmounts; taxAccount?: string; fixedGoal?: string };
export function returnedGrantInfo(messages: readonly CommandMessage[], name: string, type: string, review = false): GrantInfo | undefined {
    for (const { title, body } of embeds(messages)) {
        if (title !== (review ? `Send grant: ${name}` : name) || !body.startsWith("Name: `" + name + "`\nType: `" + type + "`\n")) continue;
        // Project/research and partial level info append Cost without a newline.
        const costMatch = body.match(/(?:^|`(?: \(from zero\))?)Cost: `(\{[^{}\n]*\})`$/m);
        const quoted = costMatch && amounts(costMatch[1], type !== "WARCHEST");
        if (!quoted) continue;
        // Build conversions can include demolition refunds. templateSend clamps
        // every negative component to zero before transferring funds.
        const cost = Object.fromEntries(Object.entries(quoted).filter(([, amount]) => amount > 0));
        let requestedPerCity: ResourceAmounts | undefined;
        if (type === "WARCHEST") {
            // Older servers may display a cost without supporting a safe template send.
            const allowance = body.match(/^Allowance per city: \x60(\{[^{}\n]*\})\x60$/m);
            const requested = body.match(/^Requested per city: \x60(\{[^{}\n]*\})\x60$/m);
            if (!allowance || !amounts(allowance[1]) || !requested ||
                !/^Transfer mode: direct \(no escrow\)$/m.test(body)) continue;
            requestedPerCity = amounts(requested[1]);
            if (!requestedPerCity) continue;
        }
        const section = (heading: string) => {
            const match = body.match(new RegExp("^" + heading + ":\\n([\\s\\S]*?)(?=^(?:Errors|Warnings|Instructions):\\s*$|(?![\\s\\S]))", "m"));
            return match?.[1].trim();
        };
        const taxAccount = body.match(/^Tax account: `([^`\n]+)`$/m)?.[1];
        const fixedGoal = type === "PROJECT" ? body.match(/^Project: `([^`]+)`/m)?.[1] :
            type === "RESEARCH" ? body.match(/^Research: `([^`]+)`( \(from zero\))?/m)?.slice(1).filter(Boolean).join("") : undefined;
        return { cost, ...(fixedGoal ? { fixedGoal } : {}), ...(requestedPerCity ? { requestedPerCity } : {}), ...(taxAccount ? { taxAccount } : {}),
            errors: section("Errors"), warnings: section("Warnings"), instructions: section("Instructions") };
    }
}


export function grantTemplateAccess(row: GrantTemplateRow, own: boolean): boolean {
    return row.access === "Grant Others" || (own && row.access === "Grant Self");
}

// These are exact, configured integer targets carried by the list. Never
// interpret arbitrary recipient filters or calculator costs as grant values.
export function grantDefaultValue(row: GrantTemplateRow): string {
    const parts = row.terms.split("|").map(part => part.trim());
    if (row.type === "INFRA" || row.type === "LAND") {
        const target = parts.find(part => /^@\d{1,3}(?:,\d{3})*$|^@\d+$/.test(part));
        return target?.slice(1).replace(/,/g, "") ?? "";
    }
    if (row.type === "RAWS") return parts.find(part => /^\d+d$/.test(part))?.slice(0, -1) ?? "";
    return "";
}

export function grantReviewDescription(message: CommandMessage, name: string): string | undefined {
    return embeds([message]).find(embed => embed.title === `Send grant: ${name}`)?.body;
}

export function grantHasCost(info?: GrantInfo): boolean {
    return !!info && Object.values(info.cost).some(value => value > 0);
}

// The review itself is recalculated by Locutus. Fence a mismatched or now
// ineligible review instead of enabling its Confirm button.
export function grantReviewBlock(row: GrantTemplateRow, result: CommandActionResult, values: Record<string, string | string[]>): string | undefined {
    if (result.status !== "action") return;
    const info = returnedGrantInfo(result.messages, row.name, row.type, true);
    if (!info || info.errors || !grantHasCost(info)) return "Grant cannot be confirmed. Check the requirements and amount.";
    const commands = result.messages.flatMap(frame => Array.isArray(frame.buttons) ? frame.buttons : [])
        .filter(button => typeof button?.cmd === "string" && button.cmd.trim());
    if (commands.length !== 1) return "Unexpected grant confirmation. Review again.";
    try {
        const parsed = getCommandAndBehavior(commands[0].cmd);
        // The server binds an omitted Warchest default to the exact per-city request
        // shown in its confirmation. Permit only that extra argument, not an arbitrary change.
        const boundWarchestDefault = row.type === "WARCHEST" && !("customValue" in values);
        if (boundWarchestDefault) {
            const scope = typeof parsed.args.customValue === "string" ? amounts(parsed.args.customValue) : undefined;
            const requested = info.requestedPerCity;
            if (!scope || !requested || Object.keys(scope).length !== Object.keys(requested).length ||
                Object.entries(scope).some(([key, value]) => requested[key] !== value)) {
                return "Grant confirmation does not match the reviewed per-city amounts.";
            }
        }
        if (parsed.command !== "grant_template send" || String(parsed.args.force).toLowerCase() !== "true" ||
            Object.entries(values).some(([key, value]) => key !== "force" && parsed.args[key] !== value) ||
            Object.keys(parsed.args).some(key => key !== "force" && !(key in values) && !(boundWarchestDefault && key === "customValue"))) {
            return "Grant confirmation does not match the selected recipient and options.";
        }
    } catch {
        return "Unexpected grant confirmation. Review again.";
    }
}
