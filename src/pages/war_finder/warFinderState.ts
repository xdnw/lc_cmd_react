import { parseSearchParamStringRecord, writeSearchParamStringRecord, type SearchParamStringSpec } from "@/lib/searchParams";
import { split } from "@/utils/StringUtil";

export const WAR_FINDER_ROUTE_SEARCH_PARAMS = ["nation", "selector", "allies"] as const;
export const WAR_FINDER_SELECTOR_PRESETS = ["*", "~enemies"] as const;
export const WAR_FINDER_ALLIES_PRESETS = ["*", "~allies"] as const;

const WAR_FINDER_SELECTOR_PRESET_SET = new Set<string>(WAR_FINDER_SELECTOR_PRESETS);
const WAR_FINDER_ALLIES_PRESET_SET = new Set<string>(WAR_FINDER_ALLIES_PRESETS);

export type WarFinderSearchParamState = {
  nation?: string;
  selector?: string;
  allies?: string;
};

const WAR_FINDER_SEARCH_PARAM_SPEC: SearchParamStringSpec<WarFinderSearchParamState> = {
  nation: {},
  selector: {},
  allies: {},
};

export function isWarFinderSelectorPreset(value: string): value is (typeof WAR_FINDER_SELECTOR_PRESETS)[number] {
  return WAR_FINDER_SELECTOR_PRESET_SET.has(value.trim());
}

export function isWarFinderAlliesPreset(value: string): value is (typeof WAR_FINDER_ALLIES_PRESETS)[number] {
  return WAR_FINDER_ALLIES_PRESET_SET.has(value.trim());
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
  defaults: {
    selector: string;
    allies?: string;
  },
): URLSearchParams {
  const next = writeSearchParamStringRecord(searchParams, values, WAR_FINDER_SEARCH_PARAM_SPEC);
  const normalizedSelector = normalizeWarFinderSelector(values.selector, defaults.selector);

  if (normalizedSelector === defaults.selector.trim()) {
    next.delete("selector");
  } else {
    next.set("selector", normalizedSelector);
  }

  if (typeof defaults.allies === "string") {
    const normalizedAllies = normalizeWarFinderSelector(values.allies, defaults.allies);
    if (normalizedAllies === defaults.allies.trim()) {
      next.delete("allies");
    } else {
      next.set("allies", normalizedAllies);
    }
  } else {
    next.delete("allies");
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
  return applyWarFinderPresetToken(template, selector, isWarFinderSelectorPreset);
}

export function applyWarFinderAllies(template: string, allies: string): string {
  if (!template.includes("~allies")) {
    return template;
  }

  const normalizedAllies = allies.trim() || "~allies";
  const replacement = split(normalizedAllies, ",").length > 1 && !isWrappedSelectorExpression(normalizedAllies)
    ? `(${normalizedAllies})`
    : normalizedAllies;

  return template.split("~allies").join(replacement);
}

function applyWarFinderPresetToken(
  template: string,
  selectedValue: string,
  isPresetToken: (value: string) => boolean,
): string {
  const templateTokens = split(template, ",").map((token) => token.trim()).filter(Boolean);
  if (templateTokens.length === 0) {
    return selectedValue.trim();
  }

  const tokenIndex = templateTokens.findIndex((token) => isPresetToken(token));
  if (tokenIndex === -1) {
    return template;
  }

  const normalizedValue = selectedValue.trim() || (templateTokens[tokenIndex] ?? "");
  const nextTokens = [...templateTokens];
  nextTokens[tokenIndex] = shouldWrapSelectorExpression(normalizedValue, templateTokens)
    ? `(${normalizedValue})`
    : normalizedValue;

  return nextTokens.join(",");
}