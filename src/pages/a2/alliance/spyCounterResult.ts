import type { CommandMessage } from "@/components/cmd/useCommandExecution";

export const SPY_OPERATION_UNITS = {
    SPIES: { name: "spies", icon: "SPIES" }, SOLDIER: { name: "soldiers", icon: "SOLDIER" },
    TANKS: { name: "tanks", icon: "TANK" }, AIRCRAFT: { name: "aircraft", icon: "AIRCRAFT" },
    SHIPS: { name: "navy", icon: "SHIP" }, MISSILE: { name: "missiles", icon: "MISSILE" }, NUKE: { name: "nukes", icon: "NUKE" },
} as const;
export type SpyOperation = keyof typeof SPY_OPERATION_UNITS;
export type SpySafety = "quick" | "normal" | "covert";
type Identity = { id: number; name: string; allianceId: number; alliance: string };
export type SpyCandidate = Identity & { operation: SpyOperation; safety: SpySafety; ownedSpies: number | null; odds: number; netDamage: number; kills: number; unit: typeof SPY_OPERATION_UNITS[SpyOperation]["name"] };
export type SpyCounterResult = { enemy: Identity & { spies: number | null }; candidates: SpyCandidate[] };

const identityLine = /^\[(.+?)\]\(<?https:\/\/politicsandwar\.com\/nation\/id=(\d+)>?\) \| \[(.+?)\]\(<?https:\/\/politicsandwar\.com\/alliance\/id=(\d+)>?\)$/;
// MathMan.format groups digits, reports at most two decimals, and may omit the leading zero.
const decimal = "-?(?:\\d+(?:\\.\\d{1,2})?|\\d{1,3}(?:,\\d{3})+(?:\\.\\d{1,2})?|\\.\\d{1,2})";
const operationLine = new RegExp("^(SPIES|SOLDIER|TANKS|AIRCRAFT|SHIPS|MISSILE|NUKE) \\((quick|normal|covert)\\) with (-?\\d+) spies \\((" + decimal + ")% for \\$(" + decimal + ")\\s*net damage\\) killing (" + decimal + ") (spies|soldiers|tanks|aircraft|navy|missiles|nukes)$");
const numeric = (value: string) => Number(value.replace(/,/g, ""));
const safeId = (value: string) => Number.isSafeInteger(Number(value)) && Number(value) > 0;
const spyCount = (count: string): number | null | undefined => {
    const n = Number(count);
    return n === -1 ? null : Number.isSafeInteger(n) && n >= 0 ? n : undefined;
};
function identity(line: string): Identity | undefined {
    const match = identityLine.exec(line);
    if (!match) return;
    const [, name, id, alliance, allianceId] = match;
    if (!safeId(id) || (allianceId !== "0" && !safeId(allianceId))) return;
    return { id: Number(id), name, allianceId: Number(allianceId), alliance };
}

// Exact selectors must match the returned enemy. Names/leader selectors are resolved by Locutus.
export function exactSpyEnemy(value: string | undefined): number | undefined {
    const match = /^(?:nation:|https:\/\/politicsandwar\.com\/nation\/id=)?(\d+)$/i.exec(value?.trim() ?? "");
    return match && safeId(match[1]) ? Number(match[1]) : undefined;
}

const envelopeKeys = new Set(["id", "timestamp", "author", "success", "buttons", "embeds", "embed", "content", "users", "roles", "channels"]);
const plain = (message: CommandMessage) => Object.keys(message).every(key => envelopeKeys.has(key)) &&
    message.success !== false && (message.buttons == null || Array.isArray(message.buttons) && message.buttons.length === 0);
const isProgress = (message: CommandMessage) => plain(message) && message.content === "Please wait..." &&
    message.success === undefined && message.embeds == null && message.embed == null;

// WarCommands.Counterspy appends two adjacent DBNation.toMarkdown fences.
// Unexpected suffixes, notes, other messages or embeds stay visible as raw output.
const generalFacts = /^\s*-?\d+ ns \|\s*[^|\x60\n]+ \|\s*-?\d+ 🏙 \|\s*-?\d+ 🏗 \|\s*[^|\x60\n]+ \|\s*-?\d+🗡 \|\s*-?\d+🛡$/u;
const militaryFacts = /^\s*-?\d+ 💂 \|\s*-?\d+ ⚙ \|\s*-?\d+ ✈ \|\s*-?\d+ ⛵ \|\s*-?\d+ 🔎$/u;
const enemyFacts = /^\x60{3}([^\x60]+)\x60{6}([^\x60]+)\x60{3}$/;

/** Source-ranked recommendations, never an allocation. */
export function parseSpyCounterResult(messages: readonly CommandMessage[], expectedEnemy?: number): SpyCounterResult | null {
    const frames = messages.filter(message => !isProgress(message));
    if (frames.length !== 1) return null;
    const frame = frames[0];
    if (!plain(frame) || (frame.content != null && frame.content !== "")) return null;
    const embeds = frame.embeds ?? (frame.embed ? [frame.embed] : null);
    if (!Array.isArray(embeds) || embeds.length !== 1 || (frame.embeds != null && frame.embed != null)) return null;
    const embed = embeds[0];
    if (!embed || typeof embed !== "object" || Object.keys(embed).some(key => key !== "title" && key !== "description") ||
        embed.title !== "Recommended ops" || typeof embed.description !== "string") return null;
    const lines: string[] = embed.description.trim().split(/\r?\n/);
    const enemyIndex = lines.findIndex(line => line.startsWith("**Enemy:** "));
    if (enemyIndex < 0 || enemyIndex % 2 || enemyIndex > 18 || lines.length !== enemyIndex + 3) return null;
    const enemy = identity(lines[enemyIndex].slice("**Enemy:** ".length));
    const enemyCount = /^\*\*Spies: \*\*(-?\d+)$/.exec(lines[enemyIndex + 1]);
    const facts = enemyFacts.exec(lines[enemyIndex + 2]);
    if (!enemy || (expectedEnemy !== undefined && enemy.id !== expectedEnemy) || !enemyCount || !facts ||
        !generalFacts.test(facts[1]) || !militaryFacts.test(facts[2])) return null;
    const spies = spyCount(enemyCount[1]);
    if (spies === undefined) return null;
    const ids = new Set([enemy.id]);
    const candidates: SpyCandidate[] = [];
    for (let i = 0; i < enemyIndex; i += 2) {
        const candidate = identity(lines[i]);
        const op = operationLine.exec(lines[i + 1]);
        if (!candidate || ids.has(candidate.id) || !op) return null;
        const operation = op[1] as SpyOperation, safety = op[2] as SpySafety;
        const ownedSpies = spyCount(op[3]), odds = numeric(op[4]), netDamage = numeric(op[5]), kills = numeric(op[6]);
        const unit = SPY_OPERATION_UNITS[operation].name;
        if (ownedSpies === undefined || ![odds, netDamage, kills].every(Number.isFinite) ||
            odds < 0 || odds > 100 || op[7] !== unit) return null;
        ids.add(candidate.id);
        candidates.push({ ...candidate, operation, safety, ownedSpies, odds, netDamage, kills, unit });
    }
    return { enemy: { ...enemy, spies }, candidates };
}
