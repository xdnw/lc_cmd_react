import type { CommandMessage } from "./useCommandExecution";
import { parseCityRangePairs } from "./cityRangesValue";
import { CITY_BUILD_GROUPS, isFullCityBuildJson, parseCityBuildInput } from "./cityBuildInputUtils";

export type BuildResultCommand = "build get" | "build assign" | "city optimalbuild";
export type ReturnedCityBuild = {
    json: string;
    cityIds: string[];
    instructions?: string;
    dailyEstimate?: string;
    metrics?: { label: string; value: string }[];
    conversionResources?: string;
    importUrl?: string;
};
export type BuildSource = { cityId: string; nation?: string; nationLabel?: string; json: string };

function bodyEntries(messages: readonly CommandMessage[]): { body: string; title?: string }[] {
    return messages.flatMap(message => {
        const embeds = Array.isArray(message.embeds) ? message.embeds : message.embed ? [message.embed] : [];
        return [
            ...(typeof message.content === "string" ? [{ body: message.content }] : []),
            ...embeds.flatMap(embed => typeof embed?.description === "string" ?
                [{ body: embed.description as string, title: typeof embed.title === "string" ? embed.title as string : undefined }] : []),
        ];
    });
}

/** GetBuild names the inspected nation in its response header. */
export function returnedBuildNation(messages: readonly CommandMessage[]): string | undefined {
    for (const { body } of bodyEntries(messages)) {
        const header = body.match(/^([^\r\n]+?) has \d+ unique builds in \d+ cities:/);
        if (header) return header[1];
    }
    return undefined;
}

/** A nested command can change its arguments. Only compare with the city
 * whose current build was inspected, or the nation being converted. */
export function matchingBuildSource(source: BuildSource | undefined, command: BuildResultCommand,
    nation?: string, buildArgument?: string): BuildSource | undefined {
    if (!source) return undefined;
    if (command === "build assign") return nation && nation === source.nation ? source : undefined;
    if (command === "city optimalbuild") {
        const parsed = parseCityBuildInput(buildArgument);
        return !parsed.error && parsed.cityId === source.cityId ? source : undefined;
    }
    return undefined;
}

/** Interpret only full fenced CityBuild exports from the real commands.
 * The optimizer reports a search candidate, not a guarantee of optimality. */
export function returnedCityBuilds(messages: readonly CommandMessage[], command: BuildResultCommand): ReturnedCityBuild[] {
    const result: ReturnedCityBuild[] = [];
    for (const { body, title } of bodyEntries(messages)) {
        let previousEnd = 0;
        for (const match of body.matchAll(/```(?:json)?\s*(\{[\s\S]*?\})\s*```/gi)) {
            const start = match.index!;
            const json = match[1];
            const before = body.slice(previousEnd, start);
            previousEnd = start + match[0].length;
            if (!isFullCityBuildJson(json)) continue;
            const cityIds = [...new Set([...before.matchAll(/https?:\/\/politicsandwar\.com\/city\/id=(\d+)(?!\d)/gi)].map(value => value[1]))];
            if (command === "build get" && !cityIds.length) continue;
            if (result.some(item => item.json === json && item.cityIds.join(",") === cityIds.join(","))) continue;
            const details = (body.slice(0, start) + body.slice(previousEnd)).trim();
            if (command === "city optimalbuild") {
                // OptimalBuild emits the daily converted profit as its embed title
                // (or as the first plaintext line), followed by metrics and a Discord grant prompt.
                const estimate = title ?? before.trim();
                const dailyEstimate = /^\$[^\n]{1,40} \/ day$/.test(estimate) ? estimate : undefined;
                const metrics = details.split("\n").flatMap(line => {
                    const metric = line.trim().match(/^(Net Profit|ROI \(weekly\)|Disease|Pollution|Crime|Commerce|Population):\s*(.+)$/);
                    return metric ? [{ label: metric[1], value: metric[2] }] : [];
                });
                result.push({ json, cityIds: [], dailyEstimate, metrics });
            } else if (command === "build assign") {
                // JavaCity.instructions emits a map, optional city purchase lines,
                // the game import URL and the full build export. Keep unfamiliar
                // text in the original result rather than guessing at costs.
                const resources = details.match(/^1\. Ensure you have the following resources:\s*\n```([^\r\n`]+)```/m);
                const imported = details.match(/^\d+\. Go to <(https?:\/\/politicsandwar\.com\/city\/improvements\/(?:bulk-import\/|import\/id=\d+))>\s*$/m);
                const instructions = imported ? details
                    .replace(/^\d+\. Go to <https?:\/\/politicsandwar\.com\/city\/improvements\/(?:bulk-import\/|import\/id=\d+)>\s*$/m, "")
                    .replace(/^\d+\. Copy the following build:\s*$/m, "")
                    .replace(/^\d+\. /gm, "").trim() : details;
                result.push({ json, cityIds, instructions, conversionResources: resources?.[1], importUrl: imported?.[1] });
            } else {
                result.push({ json, cityIds });
            }
        }
    }
    return result;
}

/** GetBuild's grouped links and full JSON are already present in the selected
 * build workspace. Do not hide extra frames, contradictory groups or controls. */
export function buildOriginalMatches(messages: readonly CommandMessage[], command: BuildResultCommand, builds: readonly ReturnedCityBuild[]): boolean {
    if (messages.length !== 1 || !builds.length) return false;
    const frame = messages[0];
    const populated = (value: unknown) => value != null &&
        (typeof value === "object" ? Object.keys(value).length > 0 : Boolean(value));
    if (["buttons", "files", "images", "tables", "action", "error"].some(key => populated(frame[key]))) return false;
    if (frame.embeds && frame.embed) return false;
    const entries = Array.isArray(frame.embeds) ? frame.embeds : frame.embed ? [frame.embed] : [];
    if (entries.some(entry => Object.entries(entry).some(([key, value]) =>
        !["title", "description", "color"].includes(key) && populated(value)))) return false;
    const bodies = bodyEntries(messages).filter(entry => entry.body.trim());
    if (command === "build get") {
        const header = typeof frame.content === "string" && /^([^\r\n]+?) has (\d+) unique builds in (\d+) cities:/.exec(frame.content);
        if (!header || Number(header[2]) !== builds.length || Number(header[3]) !== builds.reduce((sum, build) => sum + build.cityIds.length, 0)) return false;
        const ids = builds.flatMap(build => build.cityIds);
        if (new Set(ids).size !== ids.length) return false;
        const groupMatches = (title: string, body: string, build: ReturnedCityBuild) => {
            if (title !== build.cityIds.length + " cities") return false;
            const links = build.cityIds.map(id => "[" + id + "](https://politicsandwar.com/city/id=" + id + ")");
            const start = body.trim().match(/^([\s\S]*?)```(?:json)?\s*(\{[\s\S]*?\})\s*```$/i);
            if (!start || start[2] !== build.json) return false;
            const prefix = start[1].trim();
            const list = prefix.startsWith("(") && prefix.endsWith(")") ? prefix.slice(1, -1).trim() : prefix;
            return list.split(/,\s*/).every((link, i) => link === links[i]) && list.split(/,\s*/).length === links.length;
        };
        if (entries.length) return frame.content === header[0] && entries.length === builds.length &&
            entries.every((entry, i) => groupMatches(entry.title, entry.description, builds[i]));
        // Large GetBuild uses plaintext group headings instead of embeds.
        const groups = (frame.content as string).slice(header[0].length).trim().split(/(?:^|\r?\n)### /).filter(Boolean);
        return groups.length === builds.length && groups.every((group, i) => {
            const heading = /^(\d+ cities):\r?\n/.exec(group);
            return !!heading && groupMatches(heading[1], group.slice(heading[0].length), builds[i]);
        });
    }
    // The assignment adapter represents the resource map, the full import
    // export and remaining instructions. Other data/controls stay in ordinary
    // original output. Optimizer prose not represented by metric rows must
    // likewise stay visible; don't turn a server Grant into a fabricated action.
    if (bodies.length !== 1 || builds.length !== 1) return false;
    const { body, title } = bodies[0];
    const fences = [...body.matchAll(/```(?:json)?\s*(\{[\s\S]*?\})\s*```/gi)].filter(match => isFullCityBuildJson(match[1]));
    if (fences.length !== 1 || fences[0][1] !== builds[0].json) return false;
    if (command === "build assign") {
        const imports = [...body.matchAll(/^\d+\. Go to <(https?:\/\/politicsandwar\.com\/city\/improvements\/(?:bulk-import\/|import\/id=\d+))>\s*$/gm)];
        const copyLines = [...body.matchAll(/^\d+\. Copy the following build:\s*$/gm)];
        return title === "Build" && imports.length === 1 && copyLines.length === 1 && imports[0][1] === builds[0].importUrl;
    }
    const rest = (body.slice(0, fences[0].index) + body.slice(fences[0].index! + fences[0][0].length)).trim();
    const estimate = builds[0].dailyEstimate;
    if (!estimate || (title && title !== estimate)) return false;
    return rest.split(/\r?\n/).every(line => !line.trim() || line.trim() === estimate ||
        /^(Net Profit|ROI \(weekly\)|Disease|Pollution|Crime|Commerce|Population):\s*(.+)$/.test(line.trim()));
}

export type BuildCityRange = { min: number; max: number };
export type ReturnedBuildCategory = { name: string; ranges: BuildCityRange[] };
export type BuildPolicyCategory = { name: string; ranges: { min: number; max?: number }[] };

export function formatBuildCityRange({ min, max }: BuildCityRange): string {
    if (max === 2147483647) return `c${min}+`;
    return min === max ? `c${min}` : `c${min}–${max}`;
}

/** The stored identity is category + minimum, even on older servers which
 * printed the minimum twice. Do not mistake ambiguous maxima for singletons. */
export function returnedBuildPolicy(messages: readonly CommandMessage[]): BuildPolicyCategory[] | undefined {
    const categories = new Map<string, ReturnedBuildCategory & { complete: boolean }>();
    let found = false;
    for (const { body } of bodyEntries(messages)) {
        const lines = body.trim().split(/\r?\n/);
        if (!/^\*\*Build Categories\*\*:\s*$/i.test(lines[0])) continue;
        found = true;
        let current: (ReturnedBuildCategory & { complete: boolean }) | undefined;
        for (const line of lines.slice(1)) {
            const header = line.match(/^\*\*(.+?)\*\*:\s*$/);
            if (header) {
                current = categories.get(header[1]) ?? { name: header[1], ranges: [], complete: true };
                categories.set(current.name, current);
            } else if (current && line.trim()) {
                const range = line.match(/^-\s+(\d+)-(\d+)\s*$/);
                const min = Number(range?.[1]);
                const max = Number(range?.[2]);
                if (!Number.isInteger(min) || !Number.isInteger(max) || min < 1 || max < min || max > 2147483647) {
                    current.complete = false;
                } else if (!current.ranges.some(r => r.min === min)) {
                    current.ranges.push({ min, max });
                }
            }
        }
    }
    if (!found) return undefined;
    const result = [...categories.values()];
    const hasKnownUpperBound = result.some(category => category.complete && category.ranges.some(range => range.min !== range.max));
    return result.map(({ name, ranges, complete }) => ({
        name,
        ranges: ranges.map(range => ({ min: range.min, max: hasKnownUpperBound && complete ? range.max : undefined })),
    }));
}

export function returnedBuildCategories(messages: readonly CommandMessage[]): ReturnedBuildCategory[] {
    return (returnedBuildPolicy(messages) ?? []).map(({ name, ranges }) => ({
        name, ranges: ranges.flatMap(({ min, max }) => max === undefined ? [] : [{ min, max }]),
    }));
}

/** Add returns overlaps with the pre-write snapshot, not a review.
 * A matching minimum has already been replaced, not a record to delete. */
export function returnedBuildAddEffect(messages: readonly CommandMessage[], category?: string, ranges?: string) {
    const submitted = ranges && parseCityRangePairs(ranges);
    if (!category || !submitted) return undefined;
    const minimums = new Set(submitted.map(([min]) => min));
    const prefix = "- Overlaps with (category, min-city, max-city) " + category.toLowerCase() + " ";
    for (const { body } of bodyEntries(messages)) {
        if (!body.startsWith("Added build: ```")) continue;
        const end = body.indexOf("```", "Added build: ```".length);
        if (end < 0) continue;
        const overlaps: { min: number; max: number; replaced: boolean }[] = [];
        const lines = body.slice(end + 3).trim().split(/\r?\n/).filter(Boolean);
        for (const line of lines) {
            if (!line.startsWith(prefix)) return undefined;
            const match = line.slice(prefix.length).match(/^(\d+) (\d+)\. Use .+ to delete it\.$/);
            if (!match) return undefined;
            const min = Number(match[1]), max = Number(match[2]);
            if (!overlaps.some(range => range.min === min)) overlaps.push({ min, max, replaced: minimums.has(min) });
        }
        return { overlaps, ranges: submitted.flatMap(([min, max]) => min === null ? [] : [{ min, max: max ?? 2147483647 }]) };
    }
    return undefined;
}

export type CityRevenueQuote = {
    json: string;
    total: number;
    land: number;
    age: number;
    resourceMap?: string;
    powered?: false;
    damagedInfra?: number;
    metrics?: { label: string; value: string }[];
    originalMatches?: boolean;
};

const numberText = (text: string) => {
    if (!/^[+-]?(?:(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?|\.\d+)$/.test(text)) return undefined;
    const value = Number(text.replace(/,/g, ""));
    return Number.isFinite(value) ? value : undefined;
};

/** The cityRevenue contract emits the evaluated build before its resource map.
 * Require all the scenario inputs, not fallback defaults or arbitrary money text. */
export function returnedCityRevenue(messages: readonly CommandMessage[]): CityRevenueQuote | undefined {
    for (const { body } of bodyEntries(messages)) {
        const match = body.match(/Daily city revenue\s*```(?:json)?\s*(\{[\s\S]*?\})\s*```/i);
        if (!match || !isFullCityBuildJson(match[1])) continue;
        const details = body.slice(match.index! + match[0].length);
        // AMessageBuilder appends the fences and converted total directly;
        // allow the newline form but not an intervening arbitrary code block.
        const quote = /^\s*```(\{[^{}\r\n]*\})```\s*Converted total: \$([^\r\n]+)(?:\r?\n|$)/.exec(details);
        if (!quote) continue;
        const total = numberText(quote[2]);
        const lines = details.slice(quote[0].length).trimEnd().split(/\r?\n/);
        const consumed = new Set<number>();
        const take = (pattern: RegExp) => {
            const i = lines.findIndex((line, index) => !consumed.has(index) && pattern.test(line));
            if (i < 0) return undefined;
            consumed.add(i);
            return lines[i].match(pattern)?.[1] ?? lines[i];
        };
        const age = numberText(take(/^Age: (.+)$/) ?? "");
        const land = numberText(take(/^Land: (.+)$/) ?? "");
        if (total === undefined || age === undefined || !Number.isInteger(age) || age <= 0 || land === undefined || land <= 0 ||
            /Add a `(?:age|land)` key/.test(details)) continue;
        const damage = take(/^Infra \(damaged\): (.+)$/);
        const damagedInfra = damage === undefined ? undefined : numberText(damage);
        const powered = take(/^\*\*UNPOWERED\*\*$/) ? false : undefined;
        const metrics = lines.flatMap((line, i) => {
            if (consumed.has(i)) return [];
            const metric = /^(Population|Commerce|crime|disease|pollution): ([^\r\n]+)$/.exec(line);
            const nuked = /^Nuked: ([0-9a-zA-Z ]+ ago)$/.exec(line);
            if (metric && numberText(metric[2]) !== undefined) {
                consumed.add(i);
                return [{ label: metric[1][0].toUpperCase() + metric[1].slice(1), value: metric[2] }];
            }
            if (nuked) {
                consumed.add(i);
                return [{ label: "Nuked", value: nuked[1] }];
            }
            return [];
        });
        // Only the exact standalone plaintext quote may be put on demand.
        // Additional markup, buttons, embeds, attachments or other frames are
        // still shown through the existing result lifecycle.
        const frame = messages[0];
        const otherPayload = ["buttons", "embeds", "embed", "files", "images", "tables", "action", "error"].some(key => {
            const value = frame?.[key];
            return value != null && (typeof value !== "object" ? Boolean(value) : Object.keys(value).length > 0);
        });
        const originalMatches = messages.length === 1 && frame.content === body && match.index === 0 &&
            !otherPayload && consumed.size === lines.length && (damage === undefined || damagedInfra !== undefined);
        return { json: match[1], total, age, land, resourceMap: quote[1], powered, damagedInfra,
            metrics, originalMatches };
    }
    return undefined;
}

export function sameBuildCounts(a: string, b: string): boolean {
    const left = parseCityBuildInput(a), right = parseCityBuildInput(b);
    if (left.error || right.error || left.cityId || right.cityId || !left.modifiers.length || !right.modifiers.length) return false;
    const values = (parts: typeof left.modifiers) => new Map(parts.map(({ key, value }) => [key, Number(value)]));
    const x = values(left.modifiers), y = values(right.modifiers);
    return CITY_BUILD_GROUPS.every(group => group.fields.every(([key]) => (x.get(key) ?? 0) === (y.get(key) ?? 0)));
}
