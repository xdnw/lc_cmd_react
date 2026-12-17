import { isRendererType, type RendererType } from "@/components/ui/renderers";
import type { ColumnRendererInput } from "./legacyRendererNormalization";

const EXPRESSION_PREFIX = "expression:";

export function exactRendererKey(expression: string): string {
    return EXPRESSION_PREFIX + expression;
}

function normalizeRendererLookupKey(value: string): string {
    const normalized = value.toLowerCase().trim();
    if (normalized.startsWith("{") && normalized.endsWith("}")) {
        return normalized.slice(1, -1).replace(/\(.+\)$/, "");
    }
    return normalized;
}

// Legacy preset/context overrides may use aliases or a short expression. Once
// a definite column is known, pin the override to that exact expression.
// Exact bindings never participate in alias/normalized-expression matching.
export function resolveColumnRendererInput(
    renderers: Record<string, ColumnRendererInput> | undefined,
    expression: string | undefined,
    title: string | undefined,
): ColumnRendererInput | undefined {
    if (!renderers) return undefined;
    if (expression !== undefined) {
        const exact = renderers[exactRendererKey(expression)];
        if (exact !== undefined) return exact;
        const direct = Object.prototype.hasOwnProperty.call(renderers, expression) ? renderers[expression] : undefined;
        if (direct !== undefined) return direct;
    }
    const candidates = [expression, title].filter((value): value is string => !!value).map(normalizeRendererLookupKey);
    return Object.entries(renderers).find(([key]) =>
        !key.startsWith(EXPRESSION_PREFIX) && candidates.includes(normalizeRendererLookupKey(key)))?.[1];
}

export function bindColumnRenderers(
    renderers: Record<string, ColumnRendererInput> | undefined,
    columns: ReadonlyMap<string, string | null>,
): Record<string, ColumnRendererInput> | undefined {
    return retainColumnRenderers(renderers, columns, columns);
}

export function retainColumnRenderers(
    renderers: Record<string, ColumnRendererInput> | undefined,
    previous: ReadonlyMap<string, string | null>,
    next: ReadonlyMap<string, string | null>,
): Record<string, ColumnRendererInput> | undefined {
    if (!renderers) return undefined;
    const retained: Array<[string, ColumnRendererInput]> = [];
    for (const expression of next.keys()) {
        if (!previous.has(expression)) continue;
        const renderer = resolveColumnRendererInput(renderers, expression, previous.get(expression) ?? expression);
        if (renderer !== undefined) retained.push([exactRendererKey(expression), renderer]);
    }
    return retained.length ? Object.fromEntries(retained) : undefined;
}

export function namedRendererBindings(
    renderers: Record<string, ColumnRendererInput> | undefined,
    columns: ReadonlyMap<string, string | null>,
): Array<[number, RendererType]> {
    const bound = bindColumnRenderers(renderers, columns);
    return [...columns.keys()].flatMap((expression, index) => {
        const renderer = bound?.[exactRendererKey(expression)];
        return typeof renderer === "string" && isRendererType(renderer) ? [[index, renderer]] : [];
    });
}

export function restoreNamedRendererBindings(
    entries: readonly string[],
    columns: ReadonlyMap<string, string | null>,
): Record<string, RendererType> | undefined {
    const expressions = [...columns.keys()];
    const result: Array<[string, RendererType]> = [];
    const seen = new Set<number>();
    for (const entry of entries) {
        const match = /^(0|[1-9]\d*);(.+)$/.exec(entry);
        if (!match) continue;
        const index = Number(match[1]);
        const renderer = match[2];
        if (index >= expressions.length || seen.has(index) || !isRendererType(renderer)) continue;
        seen.add(index);
        result.push([exactRendererKey(expressions[index]), renderer]);
    }
    return result.length ? Object.fromEntries(result) : undefined;
}
