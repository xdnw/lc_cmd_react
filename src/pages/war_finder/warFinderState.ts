import { parseSearchParamStringRecord, writeSearchParamStringRecord, type SearchParamStringSpec } from "@/lib/searchParams";
import { split } from "@/utils/StringUtil";

export const WAR_FINDER_ROUTE_SEARCH_PARAMS = ["nation", "selector"] as const;
export const WAR_FINDER_SELECTOR_PRESETS = ["*", "~enemies"] as const;

const WAR_FINDER_SELECTOR_PRESET_SET = new Set<string>(WAR_FINDER_SELECTOR_PRESETS);

export type WarFinderSearchParamState = {
  nation?: string;
  selector?: string;
};

const WAR_FINDER_SEARCH_PARAM_SPEC: SearchParamStringSpec<WarFinderSearchParamState> = {
  nation: {},
  selector: {},
};

export function isWarFinderSelectorPreset(value: string): value is (typeof WAR_FINDER_SELECTOR_PRESETS)[number] {
  return WAR_FINDER_SELECTOR_PRESET_SET.has(value.trim());
}

export function normalizeWarFinderSelector(value: string | undefined, fallback: string): string {
  const trimmed = value?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : fallback.trim();
}

export function parseWarFinderSearchParamState(searchParams: URLSearchParams): WarFinderSearchParamState {
  return parseSearchParamStringRecord(searchParams, WAR_FINDER_SEARCH_PARAM_SPEC);
}

export function writeWarFinderSearchParamState(
  searchParams: URLSearchParams,
  values: WarFinderSearchParamState,
  defaultSelector: string,
): URLSearchParams {
  const next = writeSearchParamStringRecord(searchParams, values, WAR_FINDER_SEARCH_PARAM_SPEC);
  const normalizedSelector = normalizeWarFinderSelector(values.selector, defaultSelector);

  if (normalizedSelector === defaultSelector.trim()) {
    next.delete("selector");
  } else {
    next.set("selector", normalizedSelector);
  }

  return next;
}

function isWrappedSelectorExpression(selector: string): boolean {
  const trimmed = selector.trim();
  return trimmed.startsWith("(") && trimmed.endsWith(")");
}

function shouldWrapSelectorExpression(selector: string, templateTokens: readonly string[]): boolean {
  return templateTokens.length > 1
    && split(selector, ",").length > 1
    && !isWrappedSelectorExpression(selector);
}

export function applyWarFinderSelector(template: string, selector: string): string {
  const templateTokens = split(template, ",").map((token) => token.trim()).filter(Boolean);
  if (templateTokens.length === 0) {
    return selector.trim();
  }

  const selectorIndex = templateTokens.findIndex((token) => isWarFinderSelectorPreset(token));
  if (selectorIndex === -1) {
    return template;
  }

  const normalizedSelector = selector.trim() || (templateTokens[selectorIndex] ?? "");
  const nextTokens = [...templateTokens];
  nextTokens[selectorIndex] = shouldWrapSelectorExpression(normalizedSelector, templateTokens)
    ? `(${normalizedSelector})`
    : normalizedSelector;

  return nextTokens.join(",");
}