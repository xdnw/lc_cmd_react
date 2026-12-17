import type { WebTable } from "@/lib/apitypes";
import { COMMANDS } from "@/lib/commands";
import { placeholder, placeholderColumns } from "@/lib/placeholders";

export type GrowthKind = "city" | "infra" | "land";
export type PerCityKind = Exclude<GrowthKind, "city">;

const projects = [
    "GOVERNMENT_SUPPORT_AGENCY", "BUREAU_OF_DOMESTIC_AFFAIRS",
    "ADVANCED_ENGINEERING_CORPS", "CENTER_FOR_CIVIL_ENGINEERING", "ARABLE_LAND_AGENCY",
] as const;

export const GROWTH_NATION_COLUMNS = [
    ...placeholderColumns("DBNation", ["getnation_id", "getnation", "getcities", "getdomesticpolicy"]),
    ...projects.map(project => placeholder("DBNation", "hasproject", { project })),
];
export const GROWTH_CITY_COLUMNS = placeholderColumns("DBCity", ["getid", "getnationid", "getinfra", "getland"]);

const nationSelection = (id: number) => `https://politicsandwar.com/nation/id=${id}`;
export const growthNationArgs = (id: number) => ({ type: "DBNation", selection_str: nationSelection(id), columns: GROWTH_NATION_COLUMNS });
export const growthCityArgs = (id: number) => ({ type: "DBCity", selection_str: `nation:${id}`, columns: GROWTH_CITY_COLUMNS });

function rowsFor(table: WebTable | null | undefined, columns: string[]) {
    if (!table || table.errors?.length || !Array.isArray(table.cells) ||
        !Array.isArray(table.cells[0]) || table.cells[0]?.length !== columns.length || !columns.every((col, i) => table.cells[0][i] === col) ||
        table.cells.slice(1).some(row => !Array.isArray(row) || row.length !== columns.length))
        throw new Error("Growth information unavailable.");
    return table.cells.slice(1);
}

const isNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;
export function readGrowthNation(table: WebTable | null | undefined, id: number) {
    const rows = rowsFor(table, GROWTH_NATION_COLUMNS);
    const r = rows[0];
    if (rows.length !== 1 || r[0] !== id || typeof r[1] !== "string" || !r[1] ||
        !Number.isSafeInteger(r[2]) || r[2] < 1 || !Number.isInteger(r[3]) || !COMMANDS.options.DomesticPolicy.options[r[3]] ||
        r.slice(4).some(v => typeof v !== "boolean")) throw new Error("Nation growth information unavailable.");
    return { id, name: r[1] as string, count: r[2] as number, policy: COMMANDS.options.DomesticPolicy.options[r[3]],
        gsa: r[4] as boolean, bda: r[5] as boolean, aec: r[6] as boolean, cfce: r[7] as boolean, ala: r[8] as boolean };
}
export type GrowthNation = ReturnType<typeof readGrowthNation>;
export type GrowthCity = { id: number; infra: number; land: number };

export function readGrowthCities(table: WebTable | null | undefined, id: number): GrowthCity[] {
    const seen = new Set<number>();
    return rowsFor(table, GROWTH_CITY_COLUMNS).map(row => {
        if (!Number.isSafeInteger(row[0]) || row[0] <= 0 || row[1] !== id || seen.has(row[0]) ||
            !isNumber(row[2]) || !isNumber(row[3])) throw new Error("City information unavailable.");
        seen.add(row[0]);
        return { id: row[0], infra: row[2], land: row[3] };
    }).sort((a, b) => a.id - b.id);
}
export const growthNames = { city: "Cities", infra: "Infrastructure", land: "Land" } as const;
export type DiscountKey = "policy" | "gsa" | "bda" | "aec" | "cfce" | "ala";
export const discountLabels: Record<DiscountKey, string> = {
    policy: "", gsa: "Government Support Agency", bda: "Bureau of Domestic Affairs",
    aec: "Advanced Engineering Corps", cfce: "Center for Civil Engineering", ala: "Arable Land Agency",
};
export function growthDiscounts(kind: GrowthKind, nation: GrowthNation) {
    const policyName = kind === "city" ? "MANIFEST_DESTINY" : kind === "infra" ? "URBANIZATION" : "RAPID_EXPANSION";
    const keys: DiscountKey[] = kind === "city" ? ["policy", "gsa", "bda"] :
        ["policy", kind === "infra" ? "cfce" : "ala", "aec", "gsa", "bda"];
    return keys.map(key => ({ key, label: key === "policy" ? policyName.toLowerCase().replace(/_/g, " ").replace(/\b\w/g, c => c.toUpperCase()) : discountLabels[key],
        owned: key === "policy" ? nation.policy.toUpperCase() === policyName : nation[key] }));
}
export type DiscountValues = Partial<Record<DiscountKey, boolean>>;
const costCommands = {
    "city cost": { kind: "city", target: "maxCity", flags: { policy: "manifestDestiny", gsa: "governmentSupportAgency", bda: "domestic_affairs" } },
    "infra cost": { kind: "infra", target: "maxInfra", flags: { policy: "urbanization", cfce: "center_for_civil_engineering", aec: "advanced_engineering_corps", gsa: "government_support_agency" } },
    "land cost": { kind: "land", target: "maxLand", flags: { policy: "rapidExpansion", ala: "arable_land_agency", aec: "advanced_engineering_corps", gsa: "government_support_agency" } },
} satisfies Record<string, { kind: GrowthKind; target: string; flags: Partial<Record<DiscountKey, string>> }>;
type GrowthCostCommand = keyof typeof costCommands;
export function isGrowthCostCommand(command: string): command is GrowthCostCommand {
    return Object.prototype.hasOwnProperty.call(costCommands, command);
}
export function isGrowthCompanionCommand(command: string) {
    return isGrowthCostCommand(command) || command === "project cost" || command === "research cost";
}
export function growthCommandDraft(command: GrowthCostCommand, values: Record<string, string | string[]>) {
    const schema = costCommands[command];
    const raw = values[schema.target];
    const target = typeof raw === "string" && /^\d+(?:\.\d{1,2})?$/.test(raw.trim()) ? raw.trim() : undefined;
    const discounts: DiscountValues = {};
    // Only explicit additions transfer. Literal false or omitted flags never erase actual ownership.
    for (const [key, arg] of Object.entries(schema.flags) as [DiscountKey, string][]) {
        const value = values[arg];
        if (typeof value === "string" && value.toLowerCase() === "true") discounts[key] = true;
    }
    return { startKind: schema.kind, startTarget: target, startDiscounts: discounts };
}

export function quoteDiscounts(kind: GrowthKind, nation: GrowthNation, overrides: DiscountValues) {
    return Object.fromEntries(growthDiscounts(kind, nation).map(({ key, owned }) =>
        [key, kind === "city" ? overrides[key] ?? owned : owned || !!overrides[key]])) as DiscountValues;
}

export function targetValue(kind: GrowthKind, raw: string, count: number) {
    if (!/^\d+(?:\.\d{1,2})?$/.test(raw)) return null;
    const n = Number(raw);
    if (!Number.isFinite(n)) return null;
    if (kind === "city") return Number.isInteger(n) && n > count && n <= 100 ? n : null;
    return n > 0 && n <= 20000 ? n : null;
}
const bool = (value: boolean | undefined) => value ? "true" : "false";
export function cityCostArgs(count: number | null, target: number | null, flags: DiscountValues) {
    return { currentCity: count === null ? "" : String(count), maxCity: target === null ? "" : String(target), manifestDestiny: bool(flags.policy),
        governmentSupportAgency: bool(flags.gsa), domestic_affairs: bool(flags.bda) };
}
function purchaseCostColumn(type: "DBNation" | "DBCity", kind: PerCityKind, target: number, flags: DiscountValues) {
    // Both backend placeholders OR assumption flags with the owning nation's actual discounts.
    const common = { forceAEC: bool(flags.aec), forceGSA: bool(flags.gsa), forceBDA: bool(flags.bda) };
    return kind === "infra" ? placeholder(type, "getbuyinfracost", {
        toInfra: String(target), forceUrbanization: bool(flags.policy), forceCFCE: bool(flags.cfce), ...common,
    }) : placeholder(type, "getbuylandcost", {
        toLand: String(target), forceRAPolicy: bool(flags.policy), forceALA: bool(flags.ala), ...common,
    });
}
export function aggregateCostArgs(id: number, kind: PerCityKind, target: number, flags: DiscountValues) {
    return { type: "DBNation", selection_str: nationSelection(id),
        columns: [placeholder("DBNation", "getnation_id"), purchaseCostColumn("DBNation", kind, target, flags)] };
}
export function selectedCityCostArgs(nationId: number, cityId: number, kind: PerCityKind, target: number, flags: DiscountValues) {
    // Scope the filter to owned cities; a direct city URL triggers Locutus\'s global cached-city lookup.
    return { type: "DBCity", selection_str: `nation:${nationId},#getid=${cityId}`,
        columns: [...placeholderColumns("DBCity", ["getid", "getnationid", kind === "infra" ? "getinfra" : "getland"]),
            purchaseCostColumn("DBCity", kind, target, flags)] };
}
export function readAggregateCost(table: WebTable | null | undefined, id: number, columns: string[]) {
    const rows = rowsFor(table, columns);
    if (rows.length !== 1 || rows[0][0] !== id || !isNumber(rows[0][1])) throw new Error("Cost unavailable.");
    return rows[0][1];
}
export function readSelectedCityCost(table: WebTable | null | undefined, nationId: number, cityId: number, columns: string[]) {
    const rows = rowsFor(table, columns);
    if (rows.length !== 1 || rows[0][0] !== cityId || rows[0][1] !== nationId ||
        !isNumber(rows[0][2]) || !isNumber(rows[0][3])) throw new Error("City cost unavailable.");
    return { from: rows[0][2], cost: rows[0][3] };
}

export function roiArgs(kind: PerCityKind, city: GrowthCity | undefined, target: number | null): Record<string, string> | null {
    if (!city || target === null || target < 600 || (kind === "infra" ? !Number.isInteger(target) || target > 3500 : target > 10000)) return null;
    return { city: `city/id=${city.id}`, [kind === "infra" ? "infraLevel" : "landLevel"]: String(target) };
}

export function manualCostArgs(kind: PerCityKind, city: GrowthCity | undefined, target: number | null, flags: DiscountValues) {
    const current = city?.[kind];
    const from = current !== undefined && Number.isInteger(current) ? String(current) : "";
    const to = target !== null && Number.isInteger(target) ? String(target) : "";
    return kind === "infra" ? { currentInfra: from, maxInfra: to, cities: "1", urbanization: bool(flags.policy),
        center_for_civil_engineering: bool(flags.cfce), advanced_engineering_corps: bool(flags.aec), government_support_agency: bool(flags.gsa) } :
        { currentLand: from, maxLand: to, cities: "1", rapidExpansion: bool(flags.policy),
        arable_land_agency: bool(flags.ala), advanced_engineering_corps: bool(flags.aec), government_support_agency: bool(flags.gsa) };
}
export function initialTarget(kind: GrowthKind, count: number, cities: GrowthCity[]) {
    if (kind === "city") return count < 100 ? String(count + 1) : "";
    if (!cities.length) return "";
    const max = Math.max(...cities.map(city => city[kind]));
    const min = Math.min(...cities.map(city => city[kind]));
    const step = kind === "infra" ? 50 : 100;
    const next = Math.ceil((max === min ? max + 1 : max) / step) * step;
    return next <= 20000 ? String(next) : "";
}
export const cash = (value: number) => value.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2 });
