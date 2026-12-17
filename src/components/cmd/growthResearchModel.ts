import type { WebTable } from "@/lib/apitypes";
import { COMMANDS } from "@/lib/commands";
import { placeholder } from "@/lib/placeholders";
import { parseMapStringDetailed } from "@/utils/MapParser";
import { serializeMapEntries } from "./collectionInputNormalization";
import { formatResourceMapText, parseResourceMap } from "@/components/ui/resourceMap";

export const researchKinds = COMMANDS.options.Research.options;
export type ResearchKind = typeof researchKinds[number];
export const researchName = (kind: string) => kind.toLowerCase().replace(/_/g, " ").replace(/^./, c => c.toUpperCase());
export type ResearchLevels = Record<ResearchKind, number>;
export type ResearchDraft = Partial<Record<ResearchKind, string>>;

const hasKind = (key: string): key is ResearchKind => researchKinds.some(kind => key === kind);
const validLevel = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= 20;
export const researchNationSelection = (nationId: number) => `https://politicsandwar.com/nation/id=${nationId}`;

export const RESEARCH_NATION_COLUMNS = [
    placeholder("DBNation", "getnation_id"),
    placeholder("DBNation", "hasproject", { project: "MILITARY_DOCTRINE" }),
    ...researchKinds.map(research => placeholder("DBNation", "getresearch", { research })),
];

export function researchNationArgs(nationId: number) {
    return { type: "DBNation", selection_str: researchNationSelection(nationId), columns: RESEARCH_NATION_COLUMNS };
}

export function readResearchNation(table: WebTable | undefined | null, nationId: number): { levels: ResearchLevels; doctrine: boolean } {
    const [header, row, ...extra] = table?.cells ?? [];
    if (!Array.isArray(header) || !Array.isArray(row) || extra.length || table?.errors?.length ||
        header.length !== RESEARCH_NATION_COLUMNS.length || !RESEARCH_NATION_COLUMNS.every((col, i) => header[i] === col) ||
        row.length !== header.length || row[0] !== nationId || typeof row[1] !== "boolean" ||
        !row.slice(2).every(validLevel)) throw new Error("Research unavailable.");
    const levels = Object.fromEntries(researchKinds.map((kind, i) => [kind, row[i + 2]])) as ResearchLevels;
    return { levels, doctrine: row[1] };
}

// Transfer ordinary map arguments without adopting another nation's starting levels.
// Keep unsupported expert expressions intact in the manual calculator, rather than guessing.
export function researchDraftFromCommand(values?: Record<string, string | string[]>) {
    const raw = typeof values?.end_level === "string" ? values.end_level.trim() : "";
    const doctrine = typeof values?.military_doctrine === "string"
        ? values.military_doctrine.toLowerCase() === "true" ? true
            : values.military_doctrine.toLowerCase() === "false" ? false : undefined : undefined;
    if (!raw) return { targets: {} as ResearchDraft, doctrine, unsupported: false, raw };
    const parsed = parseMapStringDetailed(raw);
    const targets: ResearchDraft = {};
    if (!parsed.entries || parsed.error) return { targets, doctrine, unsupported: true, raw };
    for (const entry of parsed.entries) {
        const [original, level] = Object.entries(entry)[0];
        const key = original.trim().toUpperCase();
        if (!hasKind(key) || Object.prototype.hasOwnProperty.call(targets, key) || !/^\d+$/.test(level) || !validLevel(Number(level)))
            return { targets: {}, doctrine, unsupported: true, raw };
        targets[key] = String(Number(level));
    }
    return { targets, doctrine, unsupported: false, raw };
}

export function researchChoice(levels: ResearchLevels, draft: ResearchDraft) {
    const entries: { kind: ResearchKind; from: number; to: number }[] = [];
    const invalid: ResearchKind[] = [];
    // Preserve the incoming map's order, then appending newly edited categories naturally.
    // The server uses that order for per-category attribution; the total is invariant.
    for (const [key, value] of Object.entries(draft)) {
        if (!hasKind(key)) continue;
        const target = value !== undefined && /^\d+$/.test(value) ? Number(value) : NaN;
        if (!validLevel(target) || target < levels[key]) invalid.push(key);
        else if (target > levels[key]) entries.push({ kind: key, from: levels[key], to: target });
    }
    return { entries, invalid, upgrades: entries.reduce((sum, row) => sum + row.to - row.from, 0) };
}

export type ResearchChoice = ReturnType<typeof researchChoice>;

/** Resetting a category removes it from the plan. Re-adding it appends;
 * changing a planned target keeps its place. */
export function editResearchTarget(draft: ResearchDraft, levels: ResearchLevels, kind: ResearchKind, target: string): ResearchDraft {
    const next = { ...draft };
    if (target === String(levels[kind])) delete next[kind];
    else next[kind] = target;
    return next;
}

export function moveResearchTargetEarlier(draft: ResearchDraft, levels: ResearchLevels, kind: ResearchKind): ResearchDraft {
    const active = researchChoice(levels, draft).entries.map(entry => entry.kind);
    const index = active.indexOf(kind);
    if (index <= 0) return draft;
    const entries = Object.entries(draft);
    const before = entries.findIndex(([key]) => key === active[index - 1]);
    const after = entries.findIndex(([key]) => key === kind);
    [entries[before], entries[after]] = [entries[after], entries[before]];
    return Object.fromEntries(entries);
}

export function researchCostArgs(nationId: number, choice: ResearchChoice, doctrine: boolean) {
    return {
        nation: researchNationSelection(nationId),
        end_level: serializeMapEntries(choice.entries.map(({ kind, to }) => ({ [kind]: String(to) }))),
        military_doctrine: String(doctrine),
    };
}

// Resource prices and quantities remain the command's output. The recognizable
// current output format gets a compact summary; unfamiliar outputs keep all text.
export function researchTotal(content: string) {
    const matches = [...content.matchAll(/\*\*Total Cost:\*\*\s+worth\s*~\$(\d[\d,.]*)\s*\r?\n- cost:\s*`(\{[^\n`]*\})`/g)];
    if (matches.length !== 1) return undefined;
    const [, worth, map] = matches[0];
    if (!Number.isFinite(Number(worth.replace(/,/g, ""))) || formatResourceMapText(map) === "—") return undefined;
    const resources = parseResourceMap(map);
    if (!Object.keys(resources).length || Object.entries(resources).some(([key, amount]) =>
        !COMMANDS.options.ResourceType.options.some(resource => resource.toLowerCase() === key) || amount < 0)) return undefined;
    return { worth: `$${worth}`, resources, map };
}

/** The literal calculation re-reads the nation. Detect a changed starting
 * snapshot without reconstructing prices or trusting inferred levels. */
export function researchResultMatch(content: string, choice: ResearchChoice): boolean | undefined {
    const results = [...content.matchAll(/\*\*([A-Z_]+):\*\*\s+(\d+)\s*->\s*(\d+):/g)];
    if (!results.length) return undefined;
    return results.length === choice.entries.length && choice.entries.every((expected, index) => {
        const [, kind, from, to] = results[index];
        return kind === expected.kind && Number(from) === expected.from && Number(to) === expected.to;
    });
}
