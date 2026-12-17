import { isWaitPlaceholder, type CommandMessage } from "@/components/cmd/useCommandExecution";

export type BlockadeStrength = { score: number; cities: number; soldiers: number; tanks: number; aircraft: number; ships: number; off: number; def: number };
export type Blockader = BlockadeStrength & { id: number; allianceId: number; odds: number; otherOdds?: number; also: string };
export type BlockadedAlly = BlockadeStrength & { id: number; identity: string; alliance: string; request?: string; enemies: Blockader[]; unavailable?: string };

// WarCommands.unblockade returns grouped markdown, not WebTargets. Only
// promote the exact recognizable shape; otherwise leave the original result.
const fence = "```";
const stats = new RegExp("^" + fence + "\\s*(\\d+) ns \\|\\s*(\\d+) 🏙 \\|\\s*(\\d+) 💂 \\|\\s*(\\d+) ⚙ \\|\\s*(\\d+) ✈ \\|\\s*(\\d+) ⛵ \\|\\s*(\\d+) 🗡 \\|\\s*(\\d+) 🛡" + fence + " (.*)$", "u");
function strength(line: string): [BlockadeStrength, string] | undefined {
    const match = stats.exec(line);
    if (!match) return;
    const [score, cities, soldiers, tanks, aircraft, ships, off, def] = match.slice(1, 9).map(Number);
    if (![score, cities, soldiers, tanks, aircraft, ships, off, def].every(Number.isSafeInteger)) return;
    return [{score, cities, soldiers, tanks, aircraft, ships, off, def}, match[9]];
}
const idValue = (v: string) => Number(v);
function odds(line: string, who: "You have" | "Another attacker has"): number | undefined {
    const m = new RegExp("^- " + who + " ([0-9]+(?:\\.[0-9]+)?)% to break blockade$").exec(line);
    if (!m) return;
    const n = Number(m[1]);
    return n >= 0 && n <= 100 ? n : undefined;
}
const allyHeader = /^\*\*ALLY \*\*(.*?)<https:\/\/politicsandwar\.com\/nation\/id=(\d+)> \| (.*)$/;
const enemyHeader = /^\*\*Enemy\*\*: <https:\/\/politicsandwar\.com\/nation\/war\/declare\/id=(\d+)> \| <https:\/\/politicsandwar\.com\/alliance\/id=(\d+)>$/;
const notePrefix = "- Requested Blockade Broken: `";

export function parseBlockadeResult(frames: readonly CommandMessage[]): BlockadedAlly[] | undefined {
    const messages = frames.filter(frame => !isWaitPlaceholder(frame));
    // Keep unfamiliar/extra frames visible, including errors and decisions.
    if (messages.length !== 1 || typeof messages[0].content !== "string" || messages[0].error != null ||
        messages[0].action != null || messages[0].embed || (Array.isArray(messages[0].embeds) && messages[0].embeds.length > 0) || (Array.isArray(messages[0].buttons) && messages[0].buttons.length > 0)) return;
    const lines = messages[0].content.replace(/\r\n/g, "\n").trimEnd().split("\n");
    const allies: BlockadedAlly[] = [];
    let i = 0;
    while (i < lines.length) {
        const line = lines[i++];
        if (!line.trim()) continue;
        if (line.startsWith("`note: 3.4x ships") && i === lines.length) return allies.length ? allies : undefined;
        const header = allyHeader.exec(line);
        const military = strength(lines[i++] ?? "");
        if (!header || !military) return;
        const id = idValue(header[2]);
        if (!Number.isSafeInteger(id) || id <= 0) return;
        let remainder = military[1];
        let request: string | undefined;
        if (remainder.startsWith(notePrefix)) {
            remainder = remainder.slice(notePrefix.length);
            // Notes can contain newlines. The terminating backtick is followed
            // by the actual group separator; preserve the submitted text.
            while (!remainder.endsWith("`") && i < lines.length) remainder += "\n" + lines[i++];
            if (!remainder.endsWith("`")) return;
            request = remainder.slice(0, -1);
            if (lines[i++] !== "------") return;
        } else if (remainder !== "------") return;
        const ally: BlockadedAlly = {...military[0], id, identity: header[1].trim().replace(/\|$/, "").trim(), alliance: header[3], request, enemies: []};
        while (i < lines.length) {
            const h = enemyHeader.exec(lines[i]);
            if (!h) break;
            i++;
            const enemyMilitary = strength(lines[i++] ?? "");
            if (!enemyMilitary) return;
            let firstOdds = enemyMilitary[1];
            const otherOdds = odds(firstOdds, "Another attacker has");
            if (otherOdds !== undefined) firstOdds = lines[i++] ?? "";
            const myOdds = odds(firstOdds, "You have");
            const enemyId = idValue(h[1]), allianceId = idValue(h[2]);
            if (myOdds === undefined || !Number.isSafeInteger(enemyId) || enemyId <= 0 || !Number.isSafeInteger(allianceId)) return;
            const alsoPrefix = "- enemy also blockading: ";
            const also = lines[i]?.startsWith(alsoPrefix) ? lines[i++].slice(alsoPrefix.length) : "";
            ally.enemies.push({...enemyMilitary[0], id: enemyId, allianceId, odds: myOdds, otherOdds, also});
        }
        if (!ally.enemies.length) return;
        if (/^- \d+ blockading not in range /.test(lines[i] ?? "")) ally.unavailable = lines[i++];
        allies.push(ally);
    }
    return undefined;
}

/** Locutus StringMan.getString(Collection) emits "( 123,456 )".
 * Accept older bare lists too, and leave unfamiliar text unmodified. */
export function blockadeRelatedNationIds(text: string): number[] | undefined {
    const clean = text.trim().replace(/^\(\s*|\s*\)$/g, "");
    if (!/^\d+(?:\s*,\s*\d+)*$/.test(clean)) return;
    const ids = clean.split(",").map(Number);
    return ids.every(id => Number.isSafeInteger(id) && id > 0) ? ids : undefined;
}
