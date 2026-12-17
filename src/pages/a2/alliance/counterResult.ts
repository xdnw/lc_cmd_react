import type { CommandMessage } from "@/components/cmd/useCommandExecution";

export type CounterNation = {
    id: number; name: string; alliance: string; discord?: string;
    score: number | null; active: string; activeSeconds: number | null;
    cities: number | null; infra: number | null; soldiers: number | null;
    tanks: number | null; aircraft: number | null; ships: number | null;
    off: number | null; def: number | null; spies: number | null;
};
export type CounterResult = { enemy: CounterNation; candidates: CounterNation[]; notes: string[] };

const nationLine = /^(.*?)<https:\/\/politicsandwar\.com\/nation\/id=(\d+)>\s+\|\s*(.*?)\s+\|\s*(.*?)\s*$/;
const discordPrefix = /^(?:(\w+) \| )?(.+?) \/ (?:`<@!?\d+>`\s*|<@!?\d+>\s*)$/;
const factLine = /^```\s*(-?\d+) ns\s*\|\s*(.*?) 🕒\s*\|\s*(-?\d+) 🏙\s*\|\s*(-?\d+) 🏗\s*\|\s*(-?\d+) 💂\s*\|\s*(-?\d+) ⚙\s*\|\s*(-?\d+) ✈\s*\|\s*(-?\d+) ⛵\s*\|\s*(-?\d+) 🗡\s*\|\s*(-?\d+) 🛡\s*\|\s*(-?\d+) 🔍```$/;
const count = (value: string): number | null => {
    const n = Number(value);
    return Number.isSafeInteger(n) && n >= 0 ? n : null;
};
const durationUnits: Record<string, number> = { y: 33868800, w: 604800, d: 86400, h: 3600, m: 60, s: 1 };
function activitySeconds(value: string): number | null {
    if (!/^(?:\d+[ywdhms])+$/.test(value)) return null;
    const total = [...value.matchAll(/(\d+)([ywdhms])/g)].reduce((sum, [, n, unit]) => sum + Number(n) * durationUnits[unit], 0);
    return Number.isSafeInteger(total) ? total : null;
}

function nation(identity: string, facts: string): CounterNation | null {
    const link = nationLine.exec(identity);
    const data = factLine.exec(facts);
    if (!link || !data) return null;
    const [, prefix, idText, name, alliance] = link;
    const id = count(idText);
    const discord = prefix ? discordPrefix.exec(prefix) : null;
    if (!id || !name.trim() || name.includes("|") || alliance.includes("|") || (prefix && !discord)) return null;
    const [, score, activity, cities, infra, soldiers, tanks, aircraft, ships, off, def, spies] = data;
    return { id, name: name.trim(), alliance: alliance.trim(),
        ...(discord ? { discord: [discord[2], discord[1]].filter(Boolean).join(" · ") } : {}),
        score: count(score), active: activity.trim(), activeSeconds: activitySeconds(activity.trim()),
        cities: count(cities), infra: count(infra), soldiers: count(soldiers), tanks: count(tanks),
        aircraft: count(aircraft), ships: count(ships), off: count(off), def: count(def),
        // DBNation.getSpies() maps the unknown sentinel to zero.
        spies: count(spies) || null };
}

/** Exact WarCommands.counter / DBNation.toMarkdown frame. Do not derive
 * participants from names, arbitrary links, or partial/unrecognized output. */
export function parseCounterResult(messages: readonly CommandMessage[], expectedEnemy: number): CounterResult | null {
    const plain = (message: CommandMessage) => Object.keys(message).every(key => ["id", "timestamp", "author", "content", "success"].includes(key));
    const frames = messages.filter(message => !(message.content === "Please wait..." && plain(message) && message.success === undefined));
    if (frames.length !== 1 || typeof frames[0].content !== "string" ||
        !plain(frames[0]) || frames[0].success === false) return null;
    const lines = frames[0].content.trim().split(/\r?\n/);
    if (!lines[0]?.startsWith("**Enemy: **") || lines[2] !== "**Counters**") return null;
    const enemy = nation(lines[0].slice("**Enemy: **".length), lines[1] ?? "");
    if (!enemy || enemy.id !== expectedEnemy) return null;
    const candidates: CounterNation[] = [];
    const ids = new Set([enemy.id]);
    let i = 3;
    for (; i < lines.length && lines[i].trim() && lines[i] !== "__**note:**__"; i += 2) {
        const candidate = nation(lines[i], lines[i + 1] ?? "");
        if (!candidate || ids.has(candidate.id) || candidates.length === 25) return null;
        ids.add(candidate.id);
        candidates.push(candidate);
    }
    while (i < lines.length && !lines[i].trim()) i++;
    const notes: string[] = [];
    if (i < lines.length) {
        if (lines[i++] !== "__**note:**__") return null;
        for (; i < lines.length; i++) {
            if (!lines[i].startsWith("- ")) return null;
            notes.push(lines[i].slice(2));
        }
    }
    return { enemy, candidates, notes };
}
