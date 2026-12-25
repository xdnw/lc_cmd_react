import type { JSONValue } from "@/lib/internaltypes";
import type { TableCellModel } from "./grid/types";

const high = "{gethigh}", low = "{getlow}", margin = "{getmargin}";
const format = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
export function readResourceQuote(value: JSONValue | undefined): number | null {
    const n = typeof value === "number" ? value :
        typeof value === "string" && /^\d+$/.test(value.trim()) ? Number(value) : NaN;
    return Number.isSafeInteger(n) && n > 0 && n < 2147483647 ? n : null;
}
const key = (expression: string) => expression.trim().toLowerCase();
export function resourceQuoteDependencies(type: string, expressions: readonly string[]): string[] {
    if (type !== "ResourceType" || !expressions.some(expression => key(expression) === margin)) return [];
    return [high, low].filter(dependency => !expressions.some(expression => key(expression) === dependency));
}
export function isResourceQuote(type: string | undefined, expression: string | undefined) {
    return type === "ResourceType" && expression != null && [high, low, margin].includes(key(expression));
}
export function normalizeResourceQuoteRows(type: string, expressions: readonly string[], rows: JSONValue[][]): JSONValue[][] {
    if (type !== "ResourceType" || !expressions.some(expression => isResourceQuote(type, expression))) return rows;
    const buyIndex = expressions.findIndex(expression => key(expression) === high);
    const sellIndex = expressions.findIndex(expression => key(expression) === low);
    return rows.map(row => {
        const buy = readResourceQuote(row[buyIndex]), sell = readResourceQuote(row[sellIndex]);
        return row.map((value, index) => {
            const expression = key(expressions[index] ?? "");
            if (expression === high || expression === low) return readResourceQuote(value);
            if (expression === margin) return buy === null || sell === null ? null : buy - sell;
            return value;
        });
    });
}
export function resourceQuoteCell(value: JSONValue): TableCellModel {
    return typeof value === "number" && Number.isFinite(value)
        ? { view: { kind: "number", value, text: format.format(value) }, sortValue: value, exportText: String(value), align: "end" }
        : { view: { kind: "empty" }, sortValue: null, exportText: "", align: "end" };
}
