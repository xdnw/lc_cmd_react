import { CM, type AnyCommandPath } from "@/utils/Command";
import { returnedGrantTemplates, type GrantTemplateRow } from "./personalEconomyResults";
import type { CommandActionResult, CommandMessage } from "./useCommandExecution";

export const grantTypes = ["CITY", "BUILD", "INFRA", "LAND", "PROJECT", "RESEARCH", "RAWS", "WARCHEST"] as const;
export const grantGoalLabels: Record<string, string> = {
    CITY: "City", BUILD: "City build", INFRA: "Infrastructure", LAND: "Land",
    PROJECT: "Project", RESEARCH: "Research", RAWS: "Raw resources", WARCHEST: "Warchest",
};
export function templateCreatePath(type: string): AnyCommandPath {
    return ["grant_template", "create", type.toLowerCase()] as AnyCommandPath;
}
export function managementList(result?: CommandActionResult): GrantTemplateRow[] | undefined {
    if (!result || result.interruption || !["success", "output"].includes(result.status)) return;
    const rows = returnedGrantTemplates(result.messages);
    if (rows) return rows;
    if (result.messages.some(message => {
        const embeds = Array.isArray(message.embeds) ? message.embeds : message.embed ? [message.embed] : [];
        return embeds.some(e => e.title === "No Templates Found" && e.description?.startsWith("No templates found for all categories"));
    })) return [];
}
export const templateIdentity = (row: GrantTemplateRow) => row.type + ':' + row.name;
export function templateStatus(row: GrantTemplateRow, enabled?: ReadonlySet<string>): string {
    if (row.access === "Disabled") return "Disabled";
    if (row.access !== "No Access") return "Enabled";
    return enabled === undefined ? "Unknown" : enabled.has(templateIdentity(row)) ? "Enabled" : "Disabled";
}
const readableEnum = (value: string) => value.toLowerCase().replace(/_/g, " ").replace(/^./, c => c.toUpperCase());
const resourceNames: Record<string, string> = { GASOLINE: "Gas", MUNITIONS: "Munitions", ALUMINUM: "Aluminum", MONEY: "Cash" };
function readableMap(value: string, resources = false): string {
    const match = value.match(/^\{([\s\S]*)\}(.*)$/);
    if (!match) return value;
    // Use the key boundaries, not commas inside formatted quantities.
    const entries = match[1].split(/,\s*(?=[A-Z_]+\s*=)/);
    if (!entries.every(e => /^[A-Z_]+\s*=\s*-?[\d,.]+$/.test(e.trim()))) return value;
    return entries.map(e => {
        const [key, amount] = e.trim().split(/\s*=\s*/);
        return (resources ? resourceNames[key] ?? readableEnum(key) : readableEnum(key)) + " " + amount;
    }).join(" · ") + match[2];
}
export function templateGoal(row: GrantTemplateRow) {
    const parts = row.terms.split(/\s+\|\s+/).map(part => part.trim()).filter(Boolean);
    // Only interpret actual type suffixes. Recipient filters are arbitrary
    // expressions; they must not be mistaken for a grant target.
    const targetIndex = parts.map((part, index) => ({ part, index })).reverse().find(({part}) => {
        switch (row.type) {
            case "CITY": return /^c\d+-\d+$/.test(part);
            case "INFRA": case "LAND": return /^@[\d,.]+$/.test(part);
            case "RAWS": return /^\d+d$/.test(part);
            case "PROJECT": return /^[A-Z][A-Z_0-9]+$/.test(part);
            case "RESEARCH": return /^\{[A-Z_]+\s*=/.test(part);
            case "WARCHEST": return /^city=\{/.test(part);
            case "BUILD": return /^MMR=/.test(part);
            default: return false;
        }
    })?.index ?? -1;
    const target = parts[targetIndex];
    const label = grantGoalLabels[row.type] ?? row.type;
    let goal = label;
    if (target) {
        switch (row.type) {
            case "CITY": goal = "Cities " + target.slice(1).replace("-", "–"); break;
            case "INFRA": case "LAND": goal = label + " ≤ " + target.slice(1); break;
            case "PROJECT": goal = "Project · " + readableEnum(target); break;
            case "RESEARCH": goal = "Research · " + readableMap(target); break;
            case "RAWS": goal = "Raw resources · " + target.slice(0,-1) + " days"; break;
            case "WARCHEST": goal = "Warchest/city · " + readableMap(target.slice(5), true); break;
            case "BUILD": goal = "City build · MMR " + target.slice(4); break;
        }
    } else if (row.type === "WARCHEST") goal = "Warchest · Guild setting";
    const restrictions = parts.filter((_, i) => i !== targetIndex).map(part => {
        switch (part) {
            case "new_cities=true": return "New cities only";
            case "rebuild=true": return "Rebuild allowed";
            case "damaged=allow": return "Switch after offensive";
            case "expenditure": return "Subtract expenditure";
            case "infra": return "Includes infra";
        }
        if (/^land=\d+$/.test(part)) return "Includes land " + part.slice(5);
        // Server attaches tax and deposit-note tags to the filter, sometimes
        // without a separating pipe. Keep the filter expression itself intact.
        return part.replace(/(?:^|,)tax_id=receiver(?=\s|$)/g, " · Receiver tax account")
            .replace(/(?:^|,)tax_id=(\d+)(?=\s|$)/g, " · Tax #" + "$1")
            .replace(/(?:^|\s)#expire=([^#]+?)(?=\s#|$)/g, " · Expiry $1")
            .replace(/(?:^|\s)#decay=([^#]+?)(?=\s#|$)/g, " · Decay $1")
            .replace(/(?:^|\s)#ignore$/g, " · Excluded from balances")
            .replace(/^\s*·\s*/, "").trim();
    }).join(" · ");
    return { goal, restrictions };
}

export type PolicyField = { label: string; value: string };
export type PolicyGroup = { label: string; fields: PolicyField[] };
export function templatePolicy(detail: string, row: GrantTemplateRow, values?: Record<string, string>) {
    // Locutus sometimes appends Cost immediately after the last quoted value.
    const exampleStart = detail.search(/Cost: `|^(?:Errors|Warnings|Instructions):/m);
    const configured = exampleStart < 0 ? detail : detail.slice(0, exampleStart);
    const example = exampleStart < 0 ? undefined : detail.slice(exampleStart);
    const groups: PolicyGroup[] = [
        {label: "Grant", fields: []},
        {label: "Recipients & roles", fields: []},
        {label: "Grant limits", fields: []},
        {label: "Funding & balance", fields: []},
    ];
    const add = (group: number, label: string, value: string) => groups[group].fields.push({label, value});
    const fields = new Map<string, string>();
    for (const line of configured.split("\n")) {
        const match = line.match(/^([^:]+): (.+)$/);
        if (!match) continue;
        const value = match[2].trim().replace(/^`([^`]+)`$/, "$1");
        if (value === "```json") continue;
        fields.set(match[1], value);
    }
    const put = (group: number, name: string, label = name, transform = (s: string) => s) => {
        const value = fields.get(name);
        if (value !== undefined) add(group, label, transform(value));
    };
    const yesNo = (s: string) => s === "true" ? "Yes" : s === "false" ? "No" : s;
    switch (row.type) {
        case "CITY": {
            const min = fields.get("Min City"), max = fields.get("Max City");
            if (min !== undefined && max !== undefined) add(0, "City range", min + "–" + max);
            break;
        }
        case "INFRA": case "LAND":
            put(0, "level", "Maximum level"); put(0, "Only New Cities", "New cities only", yesNo);
            put(0, "Require No Offensives", "Required offensives"); put(0, "Allow Rebuild", "Allow rebuild", yesNo);
            break;
        case "PROJECT": put(0, "Project", "Project", readableEnum); break;
        case "RESEARCH": put(0, "Research", "Research", s => readableMap(s.replace(/^`|`(?= \(from zero\)$)/g, ""))); break;
        case "RAWS": put(0, "Days", "Maximum days"); put(0, "Overdraw Percentage", "Overdraw", s => s + "%"); break;
        case "BUILD":
            if (/^build: ```json/m.test(configured)) add(0, "Build", "Fixed city build");
            put(0, "MMR"); put(0, "Only New Cities", "New cities only", yesNo);
            put(0, "Allow Switch After Days", "Switch after", s => s + " days");
            put(0, "Allow Switch After Offensive", "Switch after offensive", yesNo);
            put(0, "Allow Switch After Infra", "Switch after infra", yesNo);
            put(0, "Allow All", "Allow all", yesNo);
            put(0, "Include Infra", "Includes infra", yesNo); put(0, "Include Land", "Includes land");
            if (values?.allow_after_land_or_project === "true") add(0, "Switch after land/project", "Yes");
            break;
        case "WARCHEST":
            if (!row.terms.includes("city={")) add(0, "Allowance", "Guild warchest setting");
            put(0, "Allowance per city", row.terms.includes("city={") ? "Allowance per city" : "Your allowance per city", s => readableMap(s, true));
            put(0, "Track days", "Track receipts", s => /^\d+$/.test(s) ? s + " days" : s);
            put(0, "Subtract expenditure", "Subtract expenditure", yesNo);
            put(0, "Overdraw percent", "Overdraw"); put(0, "Transfer mode", "Transfer");
            break;
    }
    put(1, "Allowed", "Recipient filter", s => s === "*" ? "Any nation" : s);
    put(1, "Granter Other", "Grant to others"); put(1, "Grant Self", "Grant to self");
    put(2, "Total", "Total used"); put(2, "Daily", "Today used");
    put(2, "Total(Granter)", "Your total used"); put(2, "Daily(Granter)", "Your daily used");
    if (values?.repeatable_time) add(2, "Repeat after", values.repeatable_time);
    put(3, "Tax account", "Tax account", s => s === "receiver" ? "Receiver's tax account" : s);
    put(3, "Allow Expiry", "Expiry"); if (values?.decayTime) add(3, "Decay", values.decayTime);
    put(3, "Allow #ignore", "Allow #ignore", yesNo);
    return { groups: groups.filter(g => g.fields.length), example };
}

export function templateDetail(messages: readonly CommandMessage[], row: GrantTemplateRow): string | undefined {
    for (const message of messages) {
        const embeds = Array.isArray(message.embeds) ? message.embeds : message.embed ? [message.embed] : [];
        for (const embed of embeds) {
            if (embed.title !== row.name || typeof embed.description !== "string") continue;
            const body = embed.description.replace(/\r\n/g, "\n");
            if (body.includes("Name: `" + row.name + "`\nType: `" + row.type + "`")) return body;
        }
    }
}
export function templateDefinition(messages: readonly CommandMessage[]): string | undefined {
    for (const message of messages) {
        if (typeof message.content !== "string") continue;
        const match = message.content.trim().match(/^### Edit Command\s*\n`{1,3}\s*(\/grant_template create [\s\S]*?)\s*`{1,3}$/i);
        if (match) return match[1];
    }
}

/** Locutus emits named values without quoting spaces. Only import a matching
 * definition, retaining whole values rather than tokenizing JSON or role names. */
export function templateEditDraft(definition: string, row: GrantTemplateRow, detail?: string) {
    const path = templateCreatePath(row.type);
    const prefix = "/" + path.join(" ");
    if (!definition.toLowerCase().startsWith(prefix + " ")) return;
    const command = CM.get(path);
    const argsByName = new Map(command.getArguments().map(arg => [arg.name.toLowerCase(), arg.name]));
    const body = definition.slice(prefix.length).trim();
    const markers = [...body.matchAll(/(?:^|\s)([A-Za-z][A-Za-z0-9_]*):\s+/g)];
    if (!markers.length || markers[0].index !== 0) return;
    const values: Record<string, string> = {};
    for (let i = 0; i < markers.length; i++) {
        const marker = markers[i];
        const key = argsByName.get(marker[1].toLowerCase());
        if (!key || key.toLowerCase() === "force" || key in values) return;
        const value = body.slice(marker.index! + marker[0].length, markers[i + 1]?.index ?? body.length).trim();
        if (!value) return;
        values[key] = value;
    }
    if (values.name?.toUpperCase() !== row.name || command.getArguments().some(arg => !arg.arg.optional && !(arg.name in values))) return;
    // Known source-definition losses must not silently change a stored policy.
    if (row.type === "INFRA" && values.requireNOffensives !== undefined && !/^\d+$/.test(values.requireNOffensives)) return;
    if (row.type === "RAWS" && !values.overdrawPercent) return;
    if (detail) {
        // Missing/deleted roles are serialized as null, but create applies
        // defaults. Do not silently replace a stored role.
        for (const [label, key] of [["Granter Other", "econRole"], ["Grant Self", "selfRole"]]) {
            const role = detail.match(new RegExp("^" + label + ": `?(<@&\\d+>)`?$", "m"))?.[1];
            if (!role || values[key] !== role) return;
        }
        const allowed = detail.match(/^Allowed: `([^\n]*)`$/m)?.[1];
        if (allowed === undefined || allowed !== values.allowedRecipients) return;
        const configured = detail.split(/Cost: `|^(?:Errors|Warnings|Instructions):/m, 1)[0];
        const field = (label: string) => configured.split("\n").find(line => line.startsWith(label + ": "))?.slice(label.length + 2).trim().replace(/^`([^`]+)`$/, "$1");
        const matchesNumber = (label: string, key: string) => {
            const actual = field(label);
            return actual !== undefined && /^\d+$/.test(actual) && Number(actual) === Number(values[key] ?? 0);
        };
        if (row.type === "CITY" && (!matchesNumber("Min City", "minCity") || !matchesNumber("Max City", "maxCity"))) return;
        if (["INFRA", "LAND"].includes(row.type) && !matchesNumber("level", "level")) return;
        if (row.type === "RAWS" && !matchesNumber("Days", "days")) return;
        if (row.type === "PROJECT" && field("Project") !== values.project) return;
        const matchesFlag = (label: string, key: string) => {
            const actual = field(label);
            return actual === undefined || (actual === "true" || actual === "false") && (actual === "true") === (values[key] === "true");
        };
        if (!matchesFlag("Only New Cities", row.type === "BUILD" ? "only_new_cities" : "onlyNewCities") ||
            !matchesFlag("Allow Rebuild", "allowRebuild") || !matchesFlag("Allow #ignore", "allowIgnore")) return;
        const tax = field("Tax account");
        if (tax === "receiver" && values.useReceiverBracket !== "true" ||
            tax?.startsWith("#") && values.bracket !== "tax_id=" + tax.slice(1)) return;
        if (row.type === "WARCHEST") {
            const overdraw = detail.match(/^Overdraw percent: ([\d.]+)%$/m)?.[1];
            if (overdraw !== undefined && Number(overdraw) !== Number(values.overdrawPercent ?? 0)) return;
            const fixed = row.terms.split(/\s+\|\s+/).some(part => /^city=\{/.test(part.trim()));
            if (fixed !== Boolean(values.allowancePerCity)) return;
            if (fixed) {
                const requested = detail.match(/^Requested per city: `([^\n]+)`$/m)?.[1];
                const parseMap = (value: string | undefined) => {
                    if (!value?.startsWith("{") || !value.endsWith("}")) return;
                    const items = value.slice(1,-1).trim();
                    const entries = items ? items.split(/,\s*(?=[A-Z_]+\s*=)/) : [];
                    if (!entries.every(entry => /^[A-Z_]+\s*=\s*[\d,.]+$/.test(entry.trim()))) return;
                    return JSON.stringify(entries.map(entry => {
                        const [key, amount] = entry.trim().split(/\s*=\s*/);
                        return [key, Number(amount.replace(/,/g, ""))];
                    }).sort(([a], [b]) => String(a).localeCompare(String(b))));
                };
                if (!requested || !parseMap(requested) || parseMap(requested) !== parseMap(values.allowancePerCity)) return;
            }
        }
        if (row.type === "RAWS") {
            const overdraw = detail.match(/^Overdraw Percentage: `(\d+)`$/m)?.[1];
            if (overdraw !== undefined && Number(overdraw) !== Number(values.overdrawPercent)) return;
        }
        if (row.type === "INFRA") {
            const count = detail.match(/^Require No Offensives: `(\d+)`$/m)?.[1];
            if (count !== undefined && Number(count) !== Number(values.requireNOffensives ?? 0)) return;
        }
    }
    return { path, values };
}
