import { buildArgsQueryString } from "@/lib/routeArgs";
import { resolveLayoutColumnTemplate } from "@/lib/layouts";
import { getViewTableUrl } from "@/pages/custom_table/table_util";

export const ALLIANCE_COMPARISONS = [
    { label: "Cities over time", metric: "CITY" },
    { label: "Score over time", metric: "SCORE" },
    { label: "Aircraft capacity %", metric: "AIRCRAFT_PCT" },
] as const;

export function allianceComparisonIds(ids: Iterable<unknown>): number[] {
    return [...new Set([...ids].filter((id): id is number =>
        typeof id === "number" && Number.isSafeInteger(id) && id > 0))].sort((a, b) => a - b);
}

// A history entry, not a chart parameter. Shared chart URLs continue to describe
// the actual chart, independently of the directory that launched it.
export function readAllianceDirectorySelection(state: unknown): number[] | undefined {
    if (!state || typeof state !== "object" || !("allianceDirectorySelection" in state)) return undefined;
    const ids = state.allianceDirectorySelection;
    if (!Array.isArray(ids) || !ids.length) return undefined;
    const valid = allianceComparisonIds(ids);
    return valid.length === ids.length ? valid : undefined;
}

export function allianceComparisonHref(ids: readonly number[], metric?: typeof ALLIANCE_COMPARISONS[number]["metric"]) {
    const selected = allianceComparisonIds(ids);
    if (selected.length === 0 || selected.length !== ids.length) return undefined;
    const args = buildArgsQueryString({
        alliances: selected.map(id => `AA:${id}`).join(","),
        metric: metric ?? "CITY",
        start: "30d",
    });
    return `/${metric ? "view_graph" : "edit_graph"}/metric_compare_by_turn?${args}`;
}


// These are entry choices for existing table presets, not independent table
// definitions. Their configured expressions, date defaults and renderers are
// resolved by the same preset registry used by the Tables composer.
export const ALLIANCE_PERIOD_PRESETS = [
    "Asset Change (30d)",
    "Retained Investment (30d)",
    "City Tier Change (30d)",
    "City Growth (30d)",
    "Membership Changes (30d)",
] as const;

export function alliancePeriodComparisons(ids: readonly number[]) {
    const selected = allianceComparisonIds(ids);
    const sel = selected.length && selected.length === ids.length && selected.every(id => id <= 2147483647)
        ? selected.map(id => `AA:${id}`).join(",")
        : undefined;
    return ALLIANCE_PERIOD_PRESETS.flatMap(preset => {
        const layout = resolveLayoutColumnTemplate("DBAlliance", preset);
        if (!layout?.config) return [];
        return [{
            preset,
            label: preset.replace(/\s*\(30d\)$/, ""),
            href: sel ? getViewTableUrl({
                type: "DBAlliance", sel, columns: layout.value, sort: layout.sort,
                columnRenderers: layout.columnRenderers,
            }) : undefined,
        }];
    });
}
