import { commafy, formatSi, formatTimeRelative } from "@/utils/StringUtil";
import { normalizeReadinessValue } from "@/lib/layouts/tabs/dbNationReadiness";

function readinessRenderer<I extends string>(id: I, expression: string, format: (value: unknown) => string = String) {
    const normalizeValue = <T>(value: T): T | null => normalizeReadinessValue(expression, value);
    return { id, normalizeValue, display: (value: unknown) => {
        const normalized = normalizeValue(value);
        return normalized == null ? "—" : format(normalized);
    } };
}

const LAYOUT_RENDERER_DEFINITIONS = {
    knownSpies: readinessRenderer("layout:known_spies", "{getspies}"),
    lastSpyBuy: readinessRenderer("layout:last_spy_buy", "{dayssincelastspybuy}"),
    buildingMmr: readinessRenderer("layout:building_mmr", "{getmmrbuildingdecimal}"),
    unitMmr: readinessRenderer("layout:unit_mmr", "{getmmrunitdecimal}"),
    lastActive: readinessRenderer("layout:last_active", "{lastactivems}", value =>
        typeof value === "number" ? formatTimeRelative(value, 1) : "—"),
    signedQuantity: {
        id: "layout:signed_quantity",
        display: (value: unknown) => formatSignedLayoutNumber(value, false),
        normalizeValue: finiteLayoutNumber,
        cellKind: "number" as const,
    },
    signedMoney: {
        id: "layout:signed_money",
        display: (value: unknown) => formatSignedLayoutNumber(value, true),
        normalizeValue: finiteLayoutNumber,
        cellKind: "money" as const,
    },
    numberWithDeltaFromBaseline: {
        id: "layout:number_with_delta_from_baseline",
        display: renderNumberWithDeltaFromBaseline,
        sortValue: (value: unknown): number | null => {
            const packed = parsePackedLayoutValue(value);
            return packed ? parseFinitePackedNumber(packed[0]) : null;
        },
        cellKind: "number" as const,
    },
} as const;

// Boilerplate below

export const LAYOUT_PACK_SEPARATOR = "|~|";

export function packLayoutValues(...parts: Array<string | number>): string {
    return parts.map((part) => String(part)).join(LAYOUT_PACK_SEPARATOR);
}

function parsePackedLayoutValue(value: unknown): string[] | undefined {
    if (typeof value !== "string") return undefined;
    const parts = value.split(LAYOUT_PACK_SEPARATOR);
    return parts.length === 2 ? parts : undefined;
}

function parseFinitePackedNumber(raw: string): number | null {
    if (!raw.trim()) return null;
    const value = Number(raw);
    return Number.isFinite(value) ? value : null;
}

function finiteLayoutNumber<T>(value: T): T | null {
    return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function formatSignedLayoutNumber(value: unknown, money: boolean): string {
    if (typeof value !== "number" || !Number.isFinite(value)) return "—";
    const sign = value > 0 ? "+" : value < 0 ? "-" : "";
    return sign + (money ? "$" : "") + formatSi(Math.abs(value));
}

export function inspectNumberWithDeltaFromBaseline(value: unknown): string | undefined {
    const packed = parsePackedLayoutValue(value);
    if (!packed) return undefined;
    const current = parseFinitePackedNumber(packed[0]);
    const baseline = parseFinitePackedNumber(packed[1]);
    const delta = current == null || baseline == null ? null : current - baseline;
    return [
        "Current: " + (current ?? "—"),
        "Baseline: " + (baseline ?? "—"),
        "Change: " + (delta == null ? "—" : (delta > 0 ? "+" : "") + delta),
    ].join("\n");
}

export function renderNumberWithDeltaFromBaseline(value: unknown): string {
    const packed = parsePackedLayoutValue(value);
    if (!packed) return String(value ?? "");

    const [currentRaw, baselineRaw] = packed;
    const current = parseFinitePackedNumber(currentRaw);
    const baseline = parseFinitePackedNumber(baselineRaw);

    if (current == null) return "—";
    if (baseline == null) return `${commafy(current)} (—)`;

    const delta = current - baseline;
    const deltaText = `${delta > 0 ? "+" : ""}${commafy(delta)}`;
    return `${commafy(current)} (${deltaText})`;
}

type LayoutRendererName = keyof typeof LAYOUT_RENDERER_DEFINITIONS;
export type LayoutRendererId = (typeof LAYOUT_RENDERER_DEFINITIONS)[LayoutRendererName]["id"];

export const LAYOUT_RENDERERS = Object.freeze(
    Object.fromEntries(
        Object.entries(LAYOUT_RENDERER_DEFINITIONS).map(([name, definition]) => [name, definition.id]),
    ),
) as { readonly [K in LayoutRendererName]: (typeof LAYOUT_RENDERER_DEFINITIONS)[K]["id"] };

export const LAYOUT_RENDERER_CONFIGS = Object.freeze(
    Object.fromEntries(
        Object.values(LAYOUT_RENDERER_DEFINITIONS).map(({ id, ...definition }) => [id, definition]),
    ),
) as { readonly [K in LayoutRendererId]: {
    display: (value: unknown) => string;
    normalizeValue?: <T>(value: T) => T | null;
    sortValue?: (value: unknown) => number | null;
    cellKind?: "number" | "money";
} };

export const LAYOUT_RENDERER_DISPLAYS = Object.freeze(
    Object.fromEntries(
        Object.values(LAYOUT_RENDERER_DEFINITIONS).map((definition) => [definition.id, definition.display]),
    ),
) as { readonly [K in LayoutRendererId]: (value: unknown) => string };
