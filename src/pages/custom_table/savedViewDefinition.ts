import { getQueryString, getTableColumnRenderersFromParams, getTableColumnsFromParams, getTableSelectionFromParams, getTableSortFromParams } from "./tableCore";
import { COMMANDS } from "@/lib/commands";
import { namedRendererBindings } from "./columnRendererBindings";
import { recoverComparisonRenderers } from "./comparisonPeriod";
import type { PlaceholderTabsState } from "./PlaceholderTabs";

export type SavedTableView = { name: string; query: string };

// Reuse the same definition as Share. Never serialize table rows, checked IDs,
// filters, session objects, tokens or renderer functions.
export function encodeSavedTableView(definition: PlaceholderTabsState): string {
    const columnRenderers = recoverComparisonRenderers(definition.type, definition.columns, definition.columnRenderers);
    const query = getQueryString({ type: definition.type, selAndModifiers: definition.selection, columns: definition.columns, sort: definition.sort, columnRenderers });
    const decoded = decodeSavedTableView(query);
    if (!decoded || decoded.type !== definition.type
        || JSON.stringify([...decoded.columns]) !== JSON.stringify([...definition.columns])
        || JSON.stringify(namedRendererBindings(decoded.columnRenderers, decoded.columns)) !== JSON.stringify(namedRendererBindings(columnRenderers, definition.columns))
        || JSON.stringify(Object.entries(decoded.selection).sort()) !== JSON.stringify(Object.entries(definition.selection).sort())) {
        throw new Error("This view cannot be saved as a reusable link.");
    }
    return query;
}

export function decodeSavedTableView(query: string): PlaceholderTabsState | undefined {
    const params = new URLSearchParams(query);
    const rawType = params.get("type");
    const type = rawType && Object.prototype.hasOwnProperty.call(COMMANDS.placeholders, rawType) ? rawType as PlaceholderTabsState["type"] : undefined;
    const selection = getTableSelectionFromParams(params, "");
    const columns = getTableColumnsFromParams(params);
    const sort = getTableSortFromParams(params);
    if (!type || !selection[""].trim() || !columns?.size || [...columns.keys()].some(key => !key.trim())
        || (Array.isArray(sort) && sort.some(item => !Number.isInteger(item.idx) || item.idx < 0 || item.idx >= columns.size || !["asc", "desc"].includes(item.dir)))) return undefined;
    return { type, selection, columns, sort: sort ?? [], columnRenderers: recoverComparisonRenderers(type, columns, getTableColumnRenderersFromParams(params, columns)) };
}

export function readSavedTableViews(storage: Pick<Storage, "getItem">, key: string): SavedTableView[] {
    const parsed: unknown = JSON.parse(storage.getItem(key) ?? "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((entry): entry is SavedTableView =>
        !!entry && typeof entry.name === "string" && entry.name.trim().length > 0
        && typeof entry.query === "string" && !!decodeSavedTableView(entry.query));
}

export function saveTableView(storage: Pick<Storage, "getItem" | "setItem">, key: string, entry: SavedTableView): SavedTableView[] {
    const previous = readSavedTableViews(storage, key);
    const index = previous.findIndex(view => view.name === entry.name);
    const next = index < 0 ? [...previous, entry] : previous.map((view, i) => i === index ? entry : view);
    storage.setItem(key, JSON.stringify(next));
    return next;
}

export function removeTableView(storage: Pick<Storage, "getItem" | "setItem">, key: string, name: string): SavedTableView[] {
    const next = readSavedTableViews(storage, key).filter(view => view.name !== name);
    storage.setItem(key, JSON.stringify(next));
    return next;
}
