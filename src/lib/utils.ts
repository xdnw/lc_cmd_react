import { type ClassValue, clsx } from "clsx"
import { twMerge } from "tailwind-merge"

export const DEBUG = {
  LOADING_WRAPPER: true,
}

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max)
}

export function getQueryParams(search?: string): URLSearchParams {
  const queryString = search === undefined ? window.location.hash.split('?')[1] : search.replace(/^\?/, "");
  if (!queryString) return new URLSearchParams();
  try {
    return new URLSearchParams(decodeURIComponent(queryString));
  } catch (e) {
    return new URLSearchParams(queryString);
  }
}

export function queryParamsToObject(query: URLSearchParams): { [key: string]: string | string[] | undefined } {
  const obj: { [key: string]: string | string[] | undefined } = {};
  query.forEach((value, key) => {
    if (obj[key] === undefined) {
      obj[key] = value;
    } else if (Array.isArray(obj[key])) {
      (obj[key] as string[]).push(value);
    } else {
      obj[key] = [obj[key] as string, value];
    }
  });
  return obj;
}

export function deepEqual<T>(a: T, b: T): boolean {
  if (a === b) return true;

  if (typeof a !== 'object' || a === null || typeof b !== 'object' || b === null) {
    return false;
  }

  if (Array.isArray(a) !== Array.isArray(b)) {
    return false;
  }

  // Handle Map
  if (a instanceof Map && b instanceof Map) {
    if (a.size !== b.size) return false;
    for (const [key, value] of a) {
      if (!b.has(key) || !deepEqual(value, b.get(key))) {
        return false;
      }
    }
    return true;
  }

  // Handle Set
  if (a instanceof Set && b instanceof Set) {
    if (a.size !== b.size) return false;
    for (const value of a) {
      if (!b.has(value)) {
        return false;
      }
    }
    return true;
  }

  const keysA = Object.keys(a) as Array<keyof T>;
  const keysB = Object.keys(b) as Array<keyof T>;

  if (keysA.length !== keysB.length) {
    return false;
  }

  for (const key of keysA) {
    if (!keysB.includes(key) || !deepEqual(a[key], b[key])) {
      return false;
    }
  }

  for (const key of keysA) {
    if (!keysB.includes(key) || !deepEqual(a[key], b[key])) {
      return false;
    }
  }

  return true;
}

// ---------------------------------------------------------------------------
// WebTable cell parsing + numeric/text helpers
//
// WebTable cells can be primitives, arrays of primitives, or objects with a
// preferred-label key (e.g. {value, text, label, html}). Pages that consume
// raw rows from `TABLE` / `WARSINVOLVING` / `WARSBETWEEN` need a consistent
// way to coerce those cells into numbers, ints, or display text.
// ---------------------------------------------------------------------------

const CELL_LABEL_KEYS = ["value", "text", "label", "title", "display", "name", "html"] as const;

/** Coerce a webtable cell (number | string | array | object | null) into text. */
export function parseCellText(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (value == null) return "";
  if (Array.isArray(value)) {
    return value.map(parseCellText).filter(Boolean).join(" ").trim();
  }
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    for (const key of CELL_LABEL_KEYS) {
      if (key in record) {
        const text = parseCellText(record[key]);
        if (text) return text;
      }
    }
    return "";
  }
  return String(value);
}

/** Coerce a webtable cell to a finite number; tolerates thousands separators. */
export function parseFiniteNumber(value: unknown): number {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;

  if (Array.isArray(value)) {
    return parseFiniteNumber(value.map(parseCellText).filter(Boolean).join(" "));
  }

  if (typeof value === "object" && value !== null) {
    const record = value as Record<string, unknown>;
    for (const key of CELL_LABEL_KEYS) {
      if (key in record) {
        const parsed = parseFiniteNumber(record[key]);
        if (parsed !== 0) return parsed;
      }
    }
    return 0;
  }

  if (typeof value === "string") {
    const trimmed = value.trim();
    const direct = Number(trimmed.replace(/,/g, ""));
    if (Number.isFinite(direct)) return direct;

    const numericText = trimmed.match(/-?\d[\d,]*(?:\.\d+)?/)?.[0] ?? "";
    const parsed = Number(numericText.replace(/,/g, ""));
    return Number.isFinite(parsed) ? parsed : 0;
  }

  return 0;
}

/** Truncating int coercion (returns 0 for non-numbers). */
export function parseInt32(value: unknown): number {
  return Math.trunc(parseFiniteNumber(value));
}

/** Returns a positive truncated int, or null when not parseable / non-positive. */
export function parsePositiveInt(value: unknown): number | null {
  const parsed = parseFiniteNumber(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  return Math.trunc(parsed);
}

/** Returns a non-negative truncated int, or null when blank / non-numeric / negative. */
export function parseNonNegativeInt(value: unknown): number | null {
  if (value == null || value === "") return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return Math.trunc(parsed);
}

/**
 * Coerce an activity-style value into basis points (0–10000):
 *  - 0..1   → fraction      → ×10000
 *  - 1..100 → percent       → ×100
 *  - else   → already bp
 */
export function parseActivityBasisPoints(value: unknown): number {
  const numeric = parseFiniteNumber(value);
  if (!Number.isFinite(numeric) || numeric <= 0) return 0;
  if (numeric <= 1) return Math.round(numeric * 10_000);
  if (numeric <= 100) return Math.round(numeric * 100);
  return Math.round(numeric);
}

/** Format a decimal with up to 2 fraction digits, dropping a trailing ".00". */
export function formatDecimal(value: number): string {
  return Number.isFinite(value) ? value.toFixed(2).replace(/\.00$/, "") : "";
}

/** Format inactive minutes as Nm / Nh / Nd, collapsing exact hour/day boundaries. */
export function formatInactiveMinutes(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "0m";
  if (value >= 1440 && value % 1440 === 0) return `${Math.trunc(value / 1440)}d`;
  if (value >= 60 && value % 60 === 0) return `${Math.trunc(value / 60)}h`;
  return `${Math.trunc(value)}m`;
}

/** Format basis points as a percent decimal (e.g. 6100 → "61"). */
export function formatActivityBp(value: number): string {
  if (!Number.isFinite(value)) return "";
  return formatDecimal(value / 100);
}

/** Pick a label by ordinal with a fallback when out-of-range. */
export function labelFromOrdinal(
  labels: readonly string[],
  ordinal: number | null | undefined,
  fallback: string,
): string {
  if (ordinal == null || ordinal < 0 || ordinal >= labels.length) return fallback;
  return labels[ordinal] ?? fallback;
}

/** Format a finite integer/number with locale separators; "0" otherwise. */
export function formatWholeNumber(value: number): string {
  return Number.isFinite(value) ? value.toLocaleString() : "0";
}

/** `value/cap` clamped to [0,100], rounded to int; `null` when cap is non-positive/non-finite. */
export function percentOfCap(value: number, cap: number): number | null {
  if (!Number.isFinite(value) || !Number.isFinite(cap) || cap <= 0) return null;
  return clamp(Math.round((value / cap) * 100), 0, 100);
}

/** Underscore-separated identifier → first letter of each word: "MISSILE_LAUNCH_PAD" → "MLP". */
export function acronymFromIdentifier(name: string): string {
  const compact = name.split("_").filter(Boolean).map((part) => part.charAt(0)).join("");
  return compact || name;
}

/** Underscore-separated identifier → title case: "MISSILE_LAUNCH_PAD" → "Missile Launch Pad". */
export function titleCaseFromIdentifier(name: string): string {
  return name
    .toLowerCase()
    .split("_")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

/**
 * Look up an enum ordinal from a webtable cell. Accepts integer ordinals or
 * label text (case-insensitive, `_` treated as space) drawn from `labels`.
 */
export function ordinalFromCell(
  value: unknown,
  labels: readonly string[],
  fallback: number,
): number {
  if (typeof value === "number" && Number.isInteger(value)) return value;
  const text = parseCellText(value).toLowerCase().replace(/_/g, " ");
  const idx = labels.findIndex((label) => label.toLowerCase().replace(/_/g, " ") === text);
  return idx >= 0 ? idx : fallback;
}
