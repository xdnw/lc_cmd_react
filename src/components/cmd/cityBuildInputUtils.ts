import { parseMapStringDetailed } from "@/utils/MapParser";

import { normalizeKeyValueEntries, summarizeCollectionNotices, type CollectionNotice } from "./collectionInputNormalization";
import { validateNumberInput } from "./field/argValidation";

export type CityBuildModifier = {
    key: string;
    value: string;
};

export type CityBuildParseResult = {
    cityId: string;
    modifiers: CityBuildModifier[];
    notices?: CollectionNotice[];
    error?: string;
    note?: string;
};

const BASE_MODIFIER_KEYS = ["infra_needed", "land", "age"] as const;
const IGNORED_MODIFIER_KEY = "imp_total";
const CITY_ID_PATTERN = /^(?:(?:https?:\/\/)?politicsandwar\.com\/)?city\/id=(\d+)$/i;
const BARE_CITY_ID_PATTERN = /^\d+$/;

function normalizeCityBuildText(value: string | null | undefined): string {
    return typeof value === "string" ? value : "";
}

function compactModifierKey(value: string): string {
    return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "");
}

// CityBuild.java's export fields, arranged in P&W city-page categories.
export const CITY_BUILD_GROUPS = [
    { label: "Power", fields: [["imp_coalpower", "Coal plant"], ["imp_oilpower", "Oil plant"], ["imp_windpower", "Wind farm"], ["imp_nuclearpower", "Nuclear plant"]] },
    { label: "Raw resources", fields: [["imp_coalmine", "Coal mine"], ["imp_oilwell", "Oil well"], ["imp_uramine", "Uranium mine"], ["imp_leadmine", "Lead mine"], ["imp_ironmine", "Iron mine"], ["imp_bauxitemine", "Bauxite mine"], ["imp_farm", "Farm"]] },
    { label: "Manufacturing", fields: [["imp_gasrefinery", "Gas refinery"], ["imp_aluminumrefinery", "Aluminum refinery"], ["imp_munitionsfactory", "Munitions factory"], ["imp_steelmill", "Steel mill"]] },
    { label: "Civil", fields: [["imp_policestation", "Police station"], ["imp_hospital", "Hospital"], ["imp_recyclingcenter", "Recycling center"], ["imp_subway", "Subway"]] },
    { label: "Commerce", fields: [["imp_supermarket", "Supermarket"], ["imp_bank", "Bank"], ["imp_mall", "Shopping mall"], ["imp_stadium", "Stadium"]] },
    { label: "Military", fields: [["imp_barracks", "Barracks"], ["imp_factory", "Factory"], ["imp_hangars", "Hangars"], ["imp_drydock", "Drydock"]] },
] as const;
const IMPROVEMENT_KEYS = CITY_BUILD_GROUPS.flatMap(group => group.fields.map(([key]) => key));
export const CITY_BUILD_ALLOWED_KEYS = [...BASE_MODIFIER_KEYS, ...IMPROVEMENT_KEYS];
const ALLOWED_KEY_LOOKUP = new Map<string, string>(
    CITY_BUILD_ALLOWED_KEYS.map(key => [compactModifierKey(key), key]),
);
ALLOWED_KEY_LOOKUP.set("infra", "infra_needed");
for (const key of IMPROVEMENT_KEYS) ALLOWED_KEY_LOOKUP.set(key.slice(4), key);
for (const suffix of ["refinery", "mine", "well", "mill", "power"]) {
    for (const key of IMPROVEMENT_KEYS) {
        if (key.endsWith(suffix)) {
            const shorthand = key.slice(4, -suffix.length);
            if (!ALLOWED_KEY_LOOKUP.has(shorthand)) ALLOWED_KEY_LOOKUP.set(shorthand, key);
        }
    }
}
export function cityBuildImprovementCount(modifiers: readonly CityBuildModifier[]): number {
    return modifiers.reduce((total, { key, value }) => total + (key.startsWith("imp_") ? Number(value) : 0), 0);
}

// Missing counts mean zero in CityBuild's constructor. Keep optional land/age absent.
export function exportCityBuildJson(modifiers: readonly CityBuildModifier[]): string {
    const values = new Map(modifiers.map(({ key, value }) => [key, Number(value)]));
    const total = cityBuildImprovementCount(modifiers);
    const result: Record<string, number> = {
        infra_needed: values.get("infra_needed") ?? total * 50,
        imp_total: total,
    };
    for (const key of IMPROVEMENT_KEYS) result[key] = values.get(key) ?? 0;
    for (const key of ["land", "age"]) if (values.has(key)) result[key] = values.get(key)!;
    return JSON.stringify(result);
}

/** GetBuild groups by improvement counts and required infra, not land or age.
 * Its export can contain one representative city's values; they must not
 * become draft assumptions or an all-city land purchase by accident. */
export function groupedImprovementJson(raw: string): string {
    return exportCityBuildJson(parseCityBuildInput(raw).modifiers.filter(({ key }) => key !== "age" && key !== "land"));
}

export function isFullCityBuildJson(raw: string): boolean {
    try {
        const value = JSON.parse(raw);
        return value && typeof value === "object" && !Array.isArray(value) &&
            typeof value.infra_needed === "number" &&
            IMPROVEMENT_KEYS.every(key => Number.isInteger(value[key]) && value[key] >= 0) &&
            !parseCityBuildInput(raw).error;
    } catch {
        return false;
    }
}

function sortModifiers(modifiers: CityBuildModifier[]): CityBuildModifier[] {
    return [...modifiers].sort((left, right) => {
        const leftBaseIndex = BASE_MODIFIER_KEYS.indexOf(left.key as (typeof BASE_MODIFIER_KEYS)[number]);
        const rightBaseIndex = BASE_MODIFIER_KEYS.indexOf(right.key as (typeof BASE_MODIFIER_KEYS)[number]);

        if (leftBaseIndex !== -1 || rightBaseIndex !== -1) {
            if (leftBaseIndex === -1) return 1;
            if (rightBaseIndex === -1) return -1;
            return leftBaseIndex - rightBaseIndex;
        }

        return left.key.localeCompare(right.key);
    });
}

export function normalizeCityBuildModifiers(modifiers: CityBuildModifier[]): { modifiers: CityBuildModifier[]; notices: CollectionNotice[] } {
    const normalized = normalizeKeyValueEntries(modifiers, {
        normalizeKey: (rawKey) => {
            const normalizedKey = normalizeCityBuildModifierKey(rawKey);
            if (normalizedKey.ignored) {
                return {
                    value: "",
                    notices: [{ severity: "note", message: `Ignored ${IGNORED_MODIFIER_KEY}.` }],
                };
            }
            if (normalizedKey.error || !normalizedKey.key) {
                return {
                    value: "",
                    notices: [{ severity: "warning", message: normalizedKey.error || `Unknown modifier key "${rawKey}".` }],
                };
            }

            return {
                value: normalizedKey.key,
                notices: [],
            };
        },
        normalizeValue: (rawValue, normalizedKey) => {
            const normalizedValue = normalizeModifierValue(rawValue, normalizedKey);
            if (normalizedValue.error) {
                return {
                    value: "",
                    notices: [{ severity: "warning", message: `${normalizedKey}: ${normalizedValue.error}` }],
                };
            }

            return {
                value: normalizedValue.value,
                notices: [],
            };
        },
        duplicateMessage: (key) => `Modifier "${key}" replaced an earlier value.`,
        sortEntries: sortModifiers,
    });

    return {
        modifiers: normalized.entries,
        notices: normalized.notices,
    };
}

export function formatCityBuildCityId(cityId: string): string {
    return cityId ? `city/id=${cityId}` : "";
}

function serializeNormalizedCityBuildValue(cityId: string, modifiers: CityBuildModifier[]): string {
    const cityPart = formatCityBuildCityId(cityId);
    const modifierPart = modifiers.length > 0
        ? `{${modifiers.map((modifier) => `${modifier.key}:${modifier.value}`).join(",")}}`
        : "";

    return `${cityPart}${modifierPart}`;
}

export function parseCityBuildCityInput(rawValue: string | null | undefined): { cityId: string; error?: string } {
    const trimmed = normalizeCityBuildText(rawValue).trim();
    if (!trimmed) {
        return { cityId: "" };
    }

    if (BARE_CITY_ID_PATTERN.test(trimmed)) {
        return { cityId: trimmed };
    }

    const matched = trimmed.match(CITY_ID_PATTERN);
    if (matched) {
        return { cityId: matched[1] };
    }

    return {
        cityId: "",
        error: "Expected a city id, city/id=123, or https://politicsandwar.com/city/id=123.",
    };
}

export function normalizeCityBuildModifierKey(rawKey: string): { key?: string; ignored?: boolean; error?: string } {
    const compactKey = compactModifierKey(rawKey);
    if (!compactKey) {
        return { error: "Modifier key cannot be empty." };
    }

    if (compactKey === compactModifierKey(IGNORED_MODIFIER_KEY)) {
        return { ignored: true };
    }

    const canonicalKey = ALLOWED_KEY_LOOKUP.get(compactKey);
    if (!canonicalKey) {
        return {
            error: `Unknown city build modifier "${rawKey}". Allowed keys are infra_needed, land, age, and imp_<buildingname>.`,
        };
    }

    return { key: canonicalKey };
}

function normalizeModifierValue(rawValue: string | null | undefined, key: string): { value: string; error?: string } {
    const normalizedRawValue = normalizeCityBuildText(rawValue);
    const validation = validateNumberInput(normalizedRawValue, { isFloat: true });
    if (!validation.isValid) {
        return {
            value: "",
            error: validation.error || `Invalid numeric value "${normalizedRawValue}".`,
        };
    }

    const number = Number(validation.normalizedValue);
    if (!normalizedRawValue.trim() || !Number.isFinite(number) || number < 0 || (key !== "land" && !Number.isInteger(number))) {
        return { value: "", error: key === "land" ? "Enter a non-negative number." : "Enter a non-negative whole number." };
    }
    return { value: validation.normalizedValue };
}

function splitCityBuildInput(rawValue: string | null | undefined): { cityPart: string; modifierPart: string } {
    const trimmed = normalizeCityBuildText(rawValue).trim();
    if (!trimmed) {
        return { cityPart: "", modifierPart: "" };
    }

    const braceIndex = trimmed.indexOf("{");
    if (braceIndex === -1) {
        return { cityPart: trimmed, modifierPart: "" };
    }

    return {
        cityPart: trimmed.slice(0, braceIndex).trim(),
        modifierPart: trimmed.slice(braceIndex).trim(),
    };
}

function parseModifierPart(rawValue: string | null | undefined): { modifiers: CityBuildModifier[]; notices: CollectionNotice[]; parseError?: string } {
    const normalizedRawValue = normalizeCityBuildText(rawValue);
    if (!normalizedRawValue.trim()) {
        return { modifiers: [], notices: [] };
    }

    const parsed = parseMapStringDetailed(normalizedRawValue.replace(/\r\n/g, "\n"));
    if (!parsed.entries) {
        return {
            modifiers: [],
            notices: [],
            parseError: parsed.error || "Unable to parse city build modifiers.",
        };
    }

    const entries = parsed.entries.flatMap((entry) => {
        const rawKey = Object.keys(entry)[0] ?? "";
        const value = rawKey ? entry[rawKey] ?? "" : "";
        if (compactModifierKey(rawKey) === "mmr" && /^\d{4}$/.test(value)) {
            return ["imp_barracks", "imp_factory", "imp_hangars", "imp_drydock"].map((key, index) => ({ key, value: value[index] }));
        }
        return [{ key: rawKey, value }];
    });
    return normalizeCityBuildModifiers(entries);
}

export function parseCityBuildInput(rawValue: string | null | undefined): CityBuildParseResult {
    const trimmed = normalizeCityBuildText(rawValue).trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, "$1");
    if (!trimmed) {
        return {
            cityId: "",
            modifiers: [],
            notices: [],
        };
    }

    const { cityPart, modifierPart } = splitCityBuildInput(trimmed);
    const parsedCity = parseCityBuildCityInput(cityPart);
    const parsedModifiers = parseModifierPart(modifierPart);
    const notices: CollectionNotice[] = [];

    if (parsedCity.error) {
        notices.push({ severity: "warning", message: parsedCity.error });
    }
    if (parsedModifiers.parseError) {
        notices.push({ severity: "warning", message: parsedModifiers.parseError });
    }
    notices.push(...parsedModifiers.notices);

    const summary = summarizeCollectionNotices(notices);

    return {
        cityId: parsedCity.cityId,
        modifiers: parsedModifiers.modifiers,
        notices,
        error: summary.warningText || undefined,
        note: summary.noteText || undefined,
    };
}

export function serializeCityBuildValue(cityId: string, modifiers: CityBuildModifier[]): string {
    const normalized = normalizeCityBuildModifiers(modifiers);
    return serializeNormalizedCityBuildValue(cityId, normalized.modifiers);
}

export function serializeParsedCityBuildValue(parsed: Pick<CityBuildParseResult, "cityId" | "modifiers">): string {
    return serializeNormalizedCityBuildValue(parsed.cityId, parsed.modifiers);
}
