import type { WebTable } from "@/lib/apitypes";
import { COMMANDS } from "@/lib/commands";

export const PROJECT_QUOTE_COLUMNS = [
    "nationId", "project", "owned", "requiredCities", "maxCities", "missingProjects", "freeSlots", "projectTurns",
    "cost", "value", "blockers", "technologicalAdvancement", "governmentSupportAgency", "domesticAffairs",
    "baseCost", "baseValue", "requiredProjects", "additionalRequirementsMet", "hasRoi",
] as const;
export const projectFlags = [
    { key: "technologicalAdvancement", label: "Technological Advancement" },
    { key: "governmentSupportAgency", label: "Government Support Agency" },
    { key: "domesticAffairs", label: "Bureau of Domestic Affairs" },
] as const;
export type ProjectFlag = typeof projectFlags[number]["key"];
export type ProjectAssumptions = Partial<Record<ProjectFlag, boolean>>;
export type ProjectInitialValues = Record<string, string | string[]>;
export const projectName = (id: string) => id.toLowerCase().replace(/_/g, " ").replace(/\b\w/g, c => c.toUpperCase());
const options = COMMANDS.options.Project.options;
const knownProject = (id: unknown): id is string => typeof id === "string" && (options as readonly string[]).includes(id);
const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;
const int = (v: unknown): v is number => num(v) && Number.isSafeInteger(v);
const bool = (v: unknown): v is boolean => typeof v === "boolean";
const strings = (v: unknown): v is string[] => Array.isArray(v) && v.every(s => typeof s === "string");
const resourceMap = (v: unknown): v is Record<string, number> => !!v && typeof v === "object" && !Array.isArray(v) &&
    Object.entries(v).every(([key, value]) => (COMMANDS.options.ResourceType.options as readonly string[]).includes(key) && num(value));

export function projectQuoteArgs(nationId: number, assumptions: ProjectAssumptions) {
    return {
        nation: `https://politicsandwar.com/nation/id=${nationId}`,
        ...Object.fromEntries(projectFlags.map(({ key }) => [key, String(!!assumptions[key])])),
    };
}

export function projectDraft(values?: ProjectInitialValues) {
    const raw = values?.projects;
    const tokens = (Array.isArray(raw) ? raw : (raw ?? "").split(",")).map(v => v.trim().toUpperCase()).filter(Boolean);
    const unsupported = tokens.some(token => !knownProject(token));
    return {
        selected: new Set(unsupported ? [] : tokens.filter(knownProject)),
        unsupported, raw,
        assumptions: Object.fromEntries(projectFlags.map(({ key }) => [key, values?.[key] === "true"])) as ProjectAssumptions,
    };
}

export function readProjectQuotes(table: WebTable | null | undefined, nationId: number) {
    if (!table || table.errors?.length || !Array.isArray(table.cells) || !Array.isArray(table.cells[0]) ||
        table.cells[0].length !== PROJECT_QUOTE_COLUMNS.length ||
        !PROJECT_QUOTE_COLUMNS.every((name, i) => table.cells[0][i] === name)) throw new Error("Project prices unavailable");
    const seen = new Set<string>();
    return table.cells.slice(1).map(row => {
        if (!Array.isArray(row) || row.length !== PROJECT_QUOTE_COLUMNS.length) throw new Error("Incomplete project quote");
        const [id, project, owned, requiredCities, maxCities, missingProjects, freeSlots, projectTurns,
            cost, value, blockers, technologicalAdvancement, governmentSupportAgency, domesticAffairs, baseCost, baseValue,
            requiredProjects, additionalRequirementsMet, hasRoi] = row;
        if (id !== nationId || !knownProject(project) || seen.has(project) || !bool(owned) || !int(requiredCities) ||
            !int(maxCities) || !strings(missingProjects) || typeof freeSlots !== "number" || !Number.isSafeInteger(freeSlots) ||
            !int(projectTurns) || !resourceMap(cost) || !num(value) || !strings(blockers) || !bool(technologicalAdvancement) ||
            !bool(governmentSupportAgency) || !bool(domesticAffairs) || !resourceMap(baseCost) || !num(baseValue) ||
            !strings(requiredProjects) || !bool(additionalRequirementsMet) || !bool(hasRoi)) throw new Error("Invalid project quote");
        seen.add(project);
        return { project, owned, requiredCities, maxCities, missingProjects, freeSlots, projectTurns, cost, value, blockers,
            technologicalAdvancement, governmentSupportAgency, domesticAffairs, baseCost, baseValue, requiredProjects,
            additionalRequirementsMet, hasRoi };
    });
}
export type ProjectQuote = ReturnType<typeof readProjectQuotes>[number];

export function projectRequirement(project: ProjectQuote, cities: number) {
    if (project.owned) return "Owned";
    if (project.blockers.includes("Project ownership unavailable")) return "Ownership unknown";
    if (project.blockers.some(blocker => /^Project unavailable:/i.test(blocker))) return "Unavailable";
    if (cities < project.requiredCities) return `${project.requiredCities} cities`;
    if (cities > project.maxCities) return `Max ${project.maxCities} cities`;
    if (project.missingProjects.length === 1) return `Needs ${projectName(project.missingProjects[0])}`;
    if (project.missingProjects.length > 1) return `${project.missingProjects.length} missing projects`;
    if (!project.additionalRequirementsMet) return "Other requirements";
    if (project.blockers.some(blocker => !/^No free project slots/i.test(blocker))) return "Requirements";
    return "—";
}
