import { DEFAULT_TABS, resolveLayoutColumnTemplate } from "@/lib/layouts";
import type { PlaceholderTabsState } from "./PlaceholderTabs";
import { bindColumnRenderers, exactRendererKey, resolveColumnRendererInput } from "./columnRendererBindings";
import type { ColumnRendererInput } from "./legacyRendererNormalization";
import { formatHumanDatetime, formatTimediff, parseTemporalInput } from "@/lib/temporal";

type Definition = Pick<PlaceholderTabsState, "type" | "columns">;
export type ComparisonDefinition = Definition & Pick<PlaceholderTabsState, "columnRenderers">;
export type ComparisonPeriod = {
    preset: string;
    name: string;
    values: Record<string, string>;
    startKey: string;
    endKey: string;
};

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const expression = (column: string | [string, string]) => typeof column === "string" ? column : column[0];

// Recognize the existing, source-backed period presets from their exact
// expression set. Neither display aliases nor the previous editor selection
// establish the meaning of an applied or reused definition.
export function getComparisonPeriod({ type, columns }: Definition): ComparisonPeriod | undefined {
    if (type !== "DBAlliance" || !columns.size) return undefined;
    for (const [preset, layout] of Object.entries(DEFAULT_TABS.DBAlliance?.columns ?? {})) {
        const variables = layout.config?.variables;
        if (!variables) continue;
        const startKey = "start" in variables && "end" in variables ? "start" : "baseline" in variables && "current" in variables ? "baseline" : undefined;
        if (!startKey || Object.keys(variables).length !== 2) continue;
        const endKey = startKey === "start" ? "end" : "current";
        const markerStart = "1234567890123";
        const markerEnd = "1234567890456";
        const sample = resolveLayoutColumnTemplate(type, preset, { [startKey]: markerStart, [endKey]: markerEnd });
        // Prefer a simple column which references each variable exactly once.
        const anchor = sample?.value.map(expression).find(key => key.split(markerStart).length === 2 && key.split(markerEnd).length === 2);
        if (!anchor) continue;
        const pattern = new RegExp("^" + escapeRegExp(anchor).replace(markerStart, "(?<start>.+?)").replace(markerEnd, "(?<end>.+?)") + "$");
        for (const key of columns.keys()) {
            const match = pattern.exec(key)?.groups;
            if (!match) continue;
            const values = { [startKey]: match.start, [endKey]: match.end };
            if (Object.values(values).some(value => {
                const parsed = parseTemporalInput(value);
                return parsed.kind === "invalid" || parsed.kind === "empty";
            })) continue;
            const resolved = resolveLayoutColumnTemplate(type, preset, values);
            if (resolved && resolved.value.every(column => columns.has(expression(column)))) {
                return { preset, name: preset.replace(/\s*\(30d\)$/, ""), values, startKey, endKey };
            }
        }
    }
    return undefined;
}

function periodPoint(value: string): string {
    const parsed = parseTemporalInput(value);
    if (parsed.kind === "timestamp") {
        return new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric" }).format(new Date(parsed.timestampMs));
    }
    if (parsed.kind === "timediff") return parsed.diffMs === 0 ? "Now" : (/^\d+d$/i.test(value) ? value : formatTimediff(parsed.diffMs)) + (parsed.diffMs > 0 ? " ago" : "");
    return value;
}

export function comparisonPeriodLabel(period: ComparisonPeriod): string {
    const start = period.values[period.startKey];
    const end = period.values[period.endKey];
    const a = periodPoint(start), b = periodPoint(end);
    if (a === b && start !== end) return comparisonPeriodExactLabel(period);
    return a + " – " + b;
}

export function comparisonPeriodExactLabel(period: ComparisonPeriod): string {
    const exact = (value: string) => {
        const parsed = parseTemporalInput(value);
        return parsed.kind === "timestamp" ? formatHumanDatetime(new Date(parsed.timestampMs)) : periodPoint(value);
    };
    return exact(period.values[period.startKey]) + " – " + exact(period.values[period.endKey]);
}

// Refine just the matched preset expressions in their existing slots. Preserve
// expert aliases, added measures, ordering, sort and population.
export function refineComparisonColumns(definition: Definition, period: ComparisonPeriod, values: Record<string, string>): Map<string, string | null> | undefined {
    const oldLayout = resolveLayoutColumnTemplate(definition.type, period.preset, period.values);
    const nextLayout = resolveLayoutColumnTemplate(definition.type, period.preset, values);
    if (!oldLayout || !nextLayout || oldLayout.value.length !== nextLayout.value.length) return undefined;
    const replacements = new Map(oldLayout.value.map((column, index) => [expression(column), expression(nextLayout.value[index])]));
    const next = new Map([...definition.columns].map(([key, alias]) => [replacements.get(key) ?? key, alias]));
    return next.size === definition.columns.size ? next : undefined;
}

export function refineComparisonDefinition<T extends ComparisonDefinition>(definition: T, period: ComparisonPeriod, values: Record<string, string>): T | undefined {
    const columns = refineComparisonColumns(definition, period, values);
    if (!columns) return undefined;
    const oldKeys = [...definition.columns.keys()];
    const renderers: Array<[string, ColumnRendererInput]> = [];
    [...columns.keys()].forEach((key, index) => {
        const oldKey = oldKeys[index];
        const renderer = resolveColumnRendererInput(definition.columnRenderers, oldKey, definition.columns.get(oldKey) ?? oldKey);
        if (renderer !== undefined) renderers.push([exactRendererKey(key), renderer]);
    });
    return { ...definition, columns, columnRenderers: renderers.length ? Object.fromEntries(renderers) : undefined };
}

// Older definitions with no explicit presentation can recover a renderer only
// from the verified preset's original expression/alias binding.
export function recoverComparisonRenderers(type: string, columns: Map<string, string | null>, existing?: Record<string, ColumnRendererInput>): Record<string, ColumnRendererInput> | undefined {
    if (type !== "DBAlliance") return existing;
    const period = getComparisonPeriod({ type, columns });
    if (!period) return existing;
    const preset = resolveLayoutColumnTemplate(type, period.preset, period.values);
    if (!preset?.columnRenderers) return existing;
    const presetColumns = new Map(preset.value.map(column => typeof column === "string" ? [column, null] : column));
    return { ...bindColumnRenderers(preset.columnRenderers, presetColumns), ...existing };
}
