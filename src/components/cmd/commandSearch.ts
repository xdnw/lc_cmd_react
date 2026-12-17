import type { BaseCommand } from "@/utils/Command";

// Vocabulary gaps in the generated descriptions, not an intent router. These
// phrases only rank existing commands and never imply eligibility or execute.
const vocabulary = new Map<string, readonly string[]>([
    ["who", ["inspect a nation", "look up a nation", "inspect an alliance", "look up an alliance"]],
    ["infra cost", ["calculate infrastructure cost", "infrastructure cost", "infrastructure cost calculator", "infrastructure purchase cost"]],
    ["me", ["my nation", "inspect my nation"]],
    ["transfer self", ["get resources", "withdraw resources", "withdraw my deposits"]],
    ["transfer resources", ["send resources", "fund a member", "send money", "send resources to a nation"]],
    ["mail send", ["send in-game mail", "message selected nations", "send mail", "message members"]],
    ["nation set rank", ["accept applicant", "change alliance position", "promote member", "set position"]],
    ["deposits add", ["correct recorded deposits", "adjust deposit balance", "credit account", "debit account", "correct balance"]],
    ["bank deposit", ["collect resources", "collect from members", "deposit stockpile", "keep a reserve", "request deposits"]],
    ["deposits check", ["my balance", "check my balance", "deposit balance", "check deposits"]],
    ["war find raid", ["find profitable raids", "raid targets", "find loot targets", "raid finder"]],
    ["war find enemy", ["war targets", "find war targets", "enemy targets", "war finder"]],
    ["war find damage", ["damage targets", "find damage targets", "damage finder"]],
    ["war card", ["war lookup", "look up a war", "lookup a war by id", "find a known war"]],
    ["war dnr", ["can i raid", "check do not raid", "check raid permission"]],
    ["war info", ["active wars", "check wars"]],
    ["simulate casualties", ["attack odds", "estimate battle losses", "attack outcome"]],
    ["city cost", ["cost of next city", "buy city cost", "city purchase cost", "city cost calculator"]],
    ["land cost", ["land purchase cost", "land cost calculator"]],
    ["project cost", ["project purchase cost", "project cost calculator"]],
    ["research cost", ["research upgrade cost", "research cost calculator"]],
    ["building cost", ["improvement cost", "city improvement cost"]],
    ["unit cost", ["military unit cost", "military upkeep", "unit cost calculator"]],
    ["color revenue", ["color bloc bonus", "color bonus income"]],
    ["continent radiation", ["world radiation by continent", "radiation levels"]],
    ["city optimalbuild", ["best city build", "optimize city build", "city build optimizer"]],
    ["project roi", ["best projects", "project payback"]],
    ["nation turntimer", ["city project timer", "next city timer"]],
    ["nation stockpile", ["check stockpile", "nation resources"]],
    ["trade price", ["market price", "current resource prices", "trade prices"]],
    ["trade value", ["value of resources", "resource market value"]],
    ["alliance listalliancemembers", ["alliance roster", "list alliance members"]],
    ["audit run", ["check member readiness", "nation audit", "member audit"]],
    ["audit hasnotboughtspies", ["spy purchase audit", "spy audit", "check spy purchases", "missed spy buys"]],
    ["tax info", ["my tax rate", "check tax bracket", "internal tax rate"]],
    ["tax records", ["member taxes paid", "in-game tax receipts", "tax payment history"]],
    ["tax deposits", ["tax deposit credits", "member tax deposits"]],
    ["tax bracketsheet", ["tax bracket rates", "current tax brackets"]],
    ["tax listbracketauto", ["required tax rates", "required tax brackets"]],
    ["alerts beige beigealert", ["remind me when beige ends", "beige reminder", "beige alert"]],
    ["alliance revenue", ["alliance income", "alliance production"]],
    ["alliance stats ranking", ["alliance rankings", "rank alliances"]],
    ["spy find target", ["spy targets", "espionage targets", "spy finder"]],
    ["grant request create", ["request funding", "request a grant"]],
]);

const stopWords = new Set(["a", "an", "the", "to", "for", "of", "about"]);
const termAliases = new Map([
    ["information", "info"],
    ["lookup", "info"],
    ["inspect", "info"],
    ["nations", "nation"],
    ["alliances", "alliance"],
    ["resources", "resource"],
    ["raids", "raid"],
    ["targets", "target"],
    ["cities", "city"],
    ["attacks", "attack"],
    ["wars", "war"],
    ["prices", "price"],
    ["projects", "project"],
    ["members", "member"],
    ["deposits", "deposit"],
    ["builds", "build"],
    ["rankings", "ranking"],
    ["grants", "grant"],
    ["requests", "request"],
    ["infrastructure", "infra"],
    ["espionage", "spy"],
    ["spies", "spy"],
    ["alerts", "alert"],
]);

function terms(value: string): string[] {
    return (value.toLowerCase().match(/[a-z0-9]+/g) ?? [])
        .filter((term) => !stopWords.has(term))
        .map((term) => termAliases.get(term) ?? term);
}

function asSet(value: string): Set<string> {
    // Index both words and the literal identifier (e.g. listRawUserIds).
    return new Set([...terms(value), ...terms(value.replace(/([a-z0-9])([A-Z])/g, "$1 $2"))]);
}

type SearchDocument = {
    path: string;
    leaf: string;
    pathTerms: Set<string>;
    summaryTerms: Set<string>;
    detailTerms: Set<string>;
    argumentTerms: Set<string>;
    aliases: string[];
    aliasTerms: Set<string>;
    maintenance: boolean;
};

const documentCache = new WeakMap<BaseCommand, SearchDocument>();

function isMaintenance(command: BaseCommand, path: string): boolean {
    return /^(admin|settings[^ ]*|help|test)\b/.test(path)
        || Boolean((command.command.annotations?.role as { root?: boolean } | undefined)?.root);
}

function searchDocument(command: BaseCommand): SearchDocument {
    const cached = documentCache.get(command);
    if (cached) return cached;

    const path = command.getPathString().toLowerCase();
    const argumentText = Object.values(command.command.arguments ?? {}).map(
        (arg) => [arg.name, arg.type, arg.desc ?? ""].join(" "),
    ).join(" ");
    const aliases = (vocabulary.get(path) ?? []).map((alias) => terms(alias).join(" "));
    const document = {
        path,
        leaf: command.name.toLowerCase(),
        pathTerms: asSet(command.getPathString()),
        summaryTerms: asSet(command.getDescShort()),
        detailTerms: asSet([command.command.desc ?? "", command.command.help ?? ""].join(" ")),
        argumentTerms: asSet(argumentText),
        aliases,
        aliasTerms: asSet(aliases.join(" ")),
        maintenance: isMaintenance(command, path),
    };
    documentCache.set(command, document);
    return document;
}

export function normalizeCommandQuery(input: string): string {
    return input.trim().replace(/^\/+/, "").trim().replace(/\s+/g, " ").toLowerCase();
}

function matchTerm(term: string, words: Set<string>): number {
    if (words.has(term)) return 2;
    // Incomplete terms are useful while typing, but don't let one-character
    // words expand to every description containing a matching initial.
    if (term.length >= 3) {
        for (const word of words) {
            if (word.startsWith(term)) return 1;
        }
    }
    return 0;
}

function score(document: SearchDocument, query: string, queryTerms: string[]): number {
    if (document.path === query) return 1000;
    if (document.leaf === query) return 950;
    if (document.path.startsWith(query) || document.leaf.startsWith(query)) return 850;
    if (document.path.includes(query)) return 800;
    // Phrase aliases are intentionally small and below literal names.
    if (queryTerms.length >= 2 && document.aliases.includes(queryTerms.join(" "))) return 750;

    if (queryTerms.length) {
        const matches = queryTerms.map((term) => Math.max(
            matchTerm(term, document.pathTerms) * 16,
            matchTerm(term, document.aliasTerms) * 12,
            matchTerm(term, document.summaryTerms) * 8,
            matchTerm(term, document.detailTerms) * 4,
            matchTerm(term, document.argumentTerms) * 2,
        ));
        if (matches.every((match) => match > 0)) {
            // Prefer a description that actually covers the task over matches
            // assembled from unrelated parameter names. Administrative/settings
            // paths still participate, and exact/prefix lookup above wins.
            const directDescription = queryTerms.every(term => matchTerm(term, document.summaryTerms) > 0);
            const administrativePath = document.maintenance;
            const explicitAdmin = queryTerms.some(term => matchTerm(term, document.pathTerms) > 0 && /^(admin|setting|help)/.test(term));
            const directAlias = document.aliases.some(alias => {
                const aliasWords = asSet(alias);
                return queryTerms.every(term => matchTerm(term, aliasWords) > 0);
            });
            return 100 + matches.reduce((sum, match) => sum + match, 0) / matches.length
                + (directDescription ? 60 : 0) + (directAlias ? 65 : 0)
                - (administrativePath && !explicitAdmin ? 35 : 0);
        }
    }
    // Preserve path abbreviations (e.g. "wfr" for "war find raid") without
    // the old character-frequency match accepting unrelated anagrams.
    if (/^[a-z0-9]+$/.test(query) && query.length >= 2) {
        let cursor = 0;
        for (const character of document.path) {
            if (character === query[cursor]) cursor++;
            if (cursor === query.length) return 1;
        }
    }
    return 0;
}

/** Search all supplied commands; filters are deliberately owned by the caller. */
export function searchCommands<T extends BaseCommand>(commands: T[], input: string): T[] {
    const query = normalizeCommandQuery(input);
    if (!query) return commands;
    const queryTerms = [...new Set(terms(query))];

    return commands
        .map((command) => ({ command, score: score(searchDocument(command), query, queryTerms) }))
        .filter((entry) => entry.score > 0)
        .sort((left, right) => right.score - left.score)
        .map((entry) => entry.command);
}


// Browse facets classify generated path families; they do not define commands,
// duplicate the search vocabulary, or claim that a user can execute a command.
// New families automatically remain reachable in Server & tools.
export const commandBrowseTopics = [
    { id: "nation", label: "Nations & alliances", families: "me who nation alliance" },
    { id: "war", label: "War & spies", families: "war spy simulate conflict unit" },
    { id: "costs", label: "Costs & builds", families: "city infra land project building build research" },
    { id: "trade", label: "Trade & income", families: "trade color" },
    { id: "bank", label: "Bank, taxes & grants", families: "bank deposits transfer grant grant_template escrow offshore tax" },
    { id: "staff", label: "Alliance staff", families: "audit alerts mail announcement interview coalition coalitions treaty embassy report" },
    { id: "stats", label: "Stats & sheets", families: "stats stats_other stats_tier stats_war sheets_econ sheets_ia sheets_milcom sheet_custom sheet_template continent" },
    { id: "server", label: "Server & tools", families: "" },
] as const;

export type CommandBrowseTopic = typeof commandBrowseTopics[number]["id"];
const topicByFamily = new Map<string, CommandBrowseTopic>(
    commandBrowseTopics.flatMap(topic => topic.families.split(" ").filter(Boolean)
        .map(family => [family, topic.id] as const)),
);

export function commandBrowseTopic(command: BaseCommand): CommandBrowseTopic {
    const [family, subfamily] = command.getPathString().toLowerCase().split(" ");
    if ((family === "alliance" || family === "nation") && subfamily === "stats") return "stats";
    if (family === "alliance" && subfamily === "treaty") return "staff";
    // A purchase/upkeep calculator belongs with other costs, even for units.
    // Buying sheets and history concern military readiness, not nation upgrades.
    if (family === "unit" && subfamily === "cost") return "costs";
    if (family === "project" && subfamily === "sheet") return "stats";
    if (family === "research") {
        if (subfamily === "sync") return "server";
        if (subfamily === "sheet") return "stats";
        if (subfamily === "view_nation") return "nation";
    }
    // Subscription and reminder commands live under /alerts for historical
    // reasons. Browse them beside the activity they concern, not as staff work.
    if (family === "alerts") {
        if (subfamily === "bank") return "bank";
        if (subfamily === "trade") return "trade";
        if (subfamily === "beige" || subfamily === "enemy" || subfamily === "bounty" || subfamily === "login") return "war";
    }
    return topicByFamily.get(family) ?? "server";
}

// Intent aliases improve typed search, but adding a niche synonym should not
// displace the common first action in a topic on cold entry.
const browseLeads = new Set([
    "me", "war find raid", "city cost", "trade price", "deposits check", "audit run", "alliance stats ranking",
]);

function discoveryScore(command: BaseCommand): number {
    const path = command.getPathString().toLowerCase();
    const summary = command.getDescShort();
    // Ordinary purposes with recognisable language come first. The same
    // vocabulary serves typed search; this is not a second list of actions.
    return (browseLeads.has(path) ? 100 : 0)
        + (vocabulary.has(path) ? 70 : 0)
        + (command.command.viewable ? 12 : 0)
        + (/^(get|find|calculate|simulate|displays?|generate)\b/i.test(summary) ? 14
            : /^(check|show|view|list)\b/i.test(summary) ? 8 : 0)
        - (isMaintenance(command, path) ? 90 : 0)
        - path.split(" ").length * 3;
}

/** Cold presentation only: preserve every supplied command and diversify the
 * first screen across game activities. Typed search retains its own ranking. */
export function browseCommands<T extends BaseCommand>(commands: T[], topic?: CommandBrowseTopic): T[] {
    const buckets = new Map<CommandBrowseTopic, {command: T; score: number}[]>(
        commandBrowseTopics.map(({id}) => [id, []]),
    );
    for (const command of commands) {
        buckets.get(commandBrowseTopic(command))?.push({ command, score: discoveryScore(command) });
    }
    for (const bucket of buckets.values()) {
        bucket.sort((a, b) => b.score - a.score || a.command.getPathString().localeCompare(b.command.getPathString()));
    }
    if (topic) return (buckets.get(topic) ?? []).map(entry => entry.command);

    // Interleave ordinary game activities without giving a very large family
    // the entire first screen. Server maintenance remains in the same catalog.
    const ordinary = commandBrowseTopics.filter(({id}) => id !== "server").map(({id}) => buckets.get(id)!);
    const result: T[] = [];
    const depth = Math.max(...ordinary.map(bucket => bucket.length));
    for (let i = 0; i < depth; i++) {
        for (const bucket of ordinary) if (bucket[i]) result.push(bucket[i].command);
    }
    result.push(...buckets.get("server")!.map(entry => entry.command));
    return result;
}
