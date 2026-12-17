import { placeholder } from "@/lib/placeholders";

export const DBNATION_MMR_CAPS = {
    SOLDIER: placeholder("DBNation", "getunitcap", { unit: "SOLDIER", checkBuildingsAndPop: "true" }),
    TANK: placeholder("DBNation", "getunitcap", { unit: "TANK", checkBuildingsAndPop: "true" }),
    AIRCRAFT: placeholder("DBNation", "getunitcap", { unit: "AIRCRAFT", checkBuildingsAndPop: "true" }),
    SHIP: placeholder("DBNation", "getunitcap", { unit: "SHIP", checkBuildingsAndPop: "true" }),
};
const builtCapacityKeys = new Set(Object.values(DBNATION_MMR_CAPS));
export const isBuiltMmrCapacity = (key: string) => builtCapacityKeys.has(key);

// Source-specific missing values must not participate as numeric zero or a
// gigantic age in grid sorting, filtering, copying, or export.
export function normalizeReadinessValue<T>(expression: string, value: T): T | null {
    if (expression === "{lastactivems}" && (typeof value !== "number" || !Number.isFinite(value) || value <= 0)) return null;
    const spy = expression === "{getspies}";
    const cap = expression === "{getspycap}";
    const age = /^\{dayssincelast(?:spy|soldier|tank|aircraft|ship)buy\}$/.test(expression);
    if (spy || cap || age) {
        if (typeof value !== "number" || !Number.isFinite(value) || value < 0
            || value >= Number.MAX_SAFE_INTEGER || (cap && value === 0)) return null;
    }
    if (expression === "{getmmrbuildingdecimal}" || expression === "{getmmrunitdecimal}") {
        if (typeof value !== "string" || value.split("/").length !== 4 ||
            value.split("/").some(part => !part.trim() || !Number.isFinite(Number(part)) || Number(part) < 0)) return null;
    }
    return value;
}
