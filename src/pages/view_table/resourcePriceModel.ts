import { COMMANDS } from "@/lib/commands";
import { resourceTypeTab } from "@/lib/layouts/tabs/resourceType";
import type { JSONValue } from "@/lib/internaltypes";
import type { WebTable } from "@/lib/apitypes";
import { getQueryString, normalizePlaceholderColumnExpression } from "@/pages/custom_table/tableCore";

export const TRADE_PRICES_LABEL = "Trade prices";
export const pricePreset = resourceTypeTab.columns.Price;
export const priceColumns = new Map<string, string | null>(pricePreset.value.map(col => Array.isArray(col) ? col : [col, null]));
export const priceExpressions = Array.from(priceColumns.keys());

export function resourcePriceHref(selection = "*", edit = false): string {
    return `/${edit ? "custom_table" : "view_table"}?${getQueryString({
        type: "ResourceType", sel: selection, columns: priceColumns, sort: pricePreset.sort,
    })}`;
}

// Only recognize the actual preset, leaving custom projections in the table tool.
export function isPricePreset(columns: Map<string, string | null> | undefined): boolean {
    if (!columns) return true;
    const entries = [...columns];
    return columns.size === priceColumns.size && [...priceColumns].every(([expression, label], i) =>
        entries[i][0] === expression && entries[i][1] === label);
}

const resources = new Set<string>(COMMANDS.options.ResourceType.options);
export function resourceName(value: unknown): string | null {
    if (typeof value !== "string") return null;
    const resource = value.trim().toUpperCase();
    return resources.has(resource) ? resource : null;
}
export function resourceLabel(resource: string): string {
    return resource.charAt(0) + resource.slice(1).toLowerCase();
}

function readQuote(value: JSONValue): number | null {
    // TradeManager: no buy offer = 0, no sell offer = MAX_INT.
    const n = typeof value === "number" ? value :
        typeof value === "string" && /^\d+$/.test(value.trim()) ? Number(value) : NaN;
    return Number.isSafeInteger(n) && n > 0 && n < 2147483647 ? n : null;
}

/** Fixed projection; never infer a resource/price from an arbitrary customized column. */
export function adaptPrices(table: WebTable): { rows: JSONValue[][]; incomplete: boolean } {
    const [header, ...source] = table.cells;
    if (!Array.isArray(header) || header.length !== priceExpressions.length ||
        header.some((cell, i) => typeof cell !== "string" ||
            normalizePlaceholderColumnExpression(cell).toLowerCase() !== priceExpressions[i].toLowerCase())) {
        throw new Error("Unexpected price table columns.");
    }
    const rows: JSONValue[][] = [];
    const seen = new Set<string>();
    let incomplete = (table.errors?.length ?? 0) > 0;
    for (const row of source) {
        const resource = resourceName(row[0]);
        if (!resource || seen.has(resource) || row.length !== priceExpressions.length) {
            incomplete = true;
            continue;
        }
        seen.add(resource);
        if (resource === "MONEY") continue;
        // Player buy = cheapest SELL offer; player sell = highest BUY offer.
        const buy = readQuote(row[1]);
        const sell = readQuote(row[2]);
        rows.push([resource, buy, sell, buy === null || sell === null ? null : buy - sell]);
    }
    return { rows, incomplete };
}

export function tradeHref(resource: string, playerSide: "buy" | "sell"): string {
    const params = new URLSearchParams({
        id: "90", display: "world", resource1: resource.toLowerCase(),
        buysell: playerSide === "buy" ? "sell" : "buy", ob: "price", od: "DEF",
    });
    return `https://politicsandwar.com/index.php?${params}`;
}
export const priceAlertPath: ["alerts", "trade", "price"] = ["alerts", "trade", "price"];
export function priceAlertArgs(resource: string, playerSide: "buy" | "sell", quote: number | null): Record<string, string> {
    return { resource, buyOrSell: playerSide === "buy" ? "SELL" : "BUY",
        aboveOrBelow: playerSide === "buy" ? "<" : ">", ...(quote !== null ? { ppu: String(quote) } : {}), duration: "7d" };
}
