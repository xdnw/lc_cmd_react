import type { JSONValue } from "@/lib/internaltypes";
import { toSelAndModifierString } from "@/lib/selection";

import type { ConfigColumns, OrderIdx } from "./DataTable";
import type { TableColumnCustomizationItem } from "./TableToolbar";
import type { ColumnRendererInput } from "./legacyRendererNormalization";
import { namedRendererBindings, restoreNamedRendererBindings } from "./columnRendererBindings";
import { TABLE_SEARCH_FILTER } from "./grid/state";

const PLACEHOLDER_COLUMN_ID_PREFIX = "placeholder:";
const CLIENT_COLUMN_ID_PREFIX = "client:";
const STRIP_PREFIXES = ["get", "is", "can", "has"] as const;

export function toPlaceholderColumnId(key: string): string {
  return `${PLACEHOLDER_COLUMN_ID_PREFIX}${key}`;
}

export function toClientColumnId(id: string): string {
  return `${CLIENT_COLUMN_ID_PREFIX}${id}`;
}

export function getConfigColumnId(column: ConfigColumns): string | undefined {
  if (column.columnId) {
    return column.columnId;
  }

  if (column.key) {
    return toPlaceholderColumnId(column.key);
  }

  return undefined;
}

export function getStableConfigColumnId(column: ConfigColumns): string {
  return getConfigColumnId(column) ?? `column:${column.index}`;
}

export function activeTableFilters(filters: Record<string, string>, columns: readonly {key: string}[]): Record<string, string> {
    const keys = new Set(columns.map(column => column.key));
    return Object.fromEntries(Object.entries(filters)
        .filter(([key, value]) => value.trim() && (key === TABLE_SEARCH_FILTER || keys.has(key)))
        .map(([key, value]) => [key, value.trim()]));
}

export function ensureConfigColumnIds(columnsInfo: ConfigColumns[]): ConfigColumns[] {
  return columnsInfo.map((column) => {
    const columnId = getStableConfigColumnId(column);
    if (column.columnId === columnId) {
      return column;
    }

    return {
      ...column,
      columnId,
    };
  });
}

export function createGenericColumnCustomizationItems(columnsInfo: readonly ConfigColumns[]): TableColumnCustomizationItem[] {
  return columnsInfo.map<TableColumnCustomizationItem>((column) => ({
    id: getStableConfigColumnId(column),
    source: column.source ?? "column",
    title: column.title,
    rawTitle: column.title,
    value: column.key,
    titleEditable: false,
    removable: true,
  }));
}

export function applyGenericColumnCustomization(
  columnsInfo: readonly ConfigColumns[],
  items: readonly TableColumnCustomizationItem[],
  availableColumnsInfo: readonly ConfigColumns[] = columnsInfo,
): ConfigColumns[] {
  const currentColumnsById = new Map(availableColumnsInfo.map((column) => [getStableConfigColumnId(column), column]));
  const nextColumns = items
    .map((item) => {
      const column = currentColumnsById.get(item.id);
      if (!column) {
        return null;
      }

      const nextTitle = (item.rawTitle ?? item.title).trim();
      return {
        ...column,
        title: nextTitle || column.title,
      } satisfies ConfigColumns;
    })
    .filter((column): column is ConfigColumns => Boolean(column));

  return ensureConfigColumnIds(nextColumns);
}

export function normalizePlaceholderColumnExpression(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) {
    return "";
  }

  if (trimmed.includes("{") || trimmed.includes("}")) {
    return trimmed;
  }

  return `{${trimmed}}`;
}

export function formatColName(str: string): string {
  if (!str.includes("{")) {
    return str;
  }

  let next = str;
  for (const prefix of STRIP_PREFIXES) {
    if (next.includes(`{${prefix}`)) {
      next = next.replace(`{${prefix}`, "{");
    }
  }
  return next.replace("{", "").replace("}", "");
}

export function remapSortByColumnIds(
  sort: OrderIdx | OrderIdx[] | undefined,
  previousColumnIds: readonly string[],
  nextColumnIds: readonly string[],
): OrderIdx | OrderIdx[] | undefined {
  if (!sort) {
    return undefined;
  }

  const previousIdByIndex = new Map<number, string>();
  previousColumnIds.forEach((columnId, index) => {
    previousIdByIndex.set(index, columnId);
  });

  const nextIndexById = new Map<string, number>();
  nextColumnIds.forEach((columnId, index) => {
    nextIndexById.set(columnId, index);
  });

  const sortItems = Array.isArray(sort) ? sort : [sort];
  const nextSortItems = sortItems
    .map((sortItem) => {
      const columnId = previousIdByIndex.get(sortItem.idx);
      if (!columnId) {
        return null;
      }

      const nextIndex = nextIndexById.get(columnId);
      if (nextIndex === undefined) {
        return null;
      }

      return {
        idx: nextIndex,
        dir: sortItem.dir,
      } satisfies OrderIdx;
    })
    .filter((sortItem): sortItem is OrderIdx => Boolean(sortItem));

  if (nextSortItems.length === 0) {
    return undefined;
  }

  if (Array.isArray(sort)) {
    return nextSortItems;
  }

  return nextSortItems[0];
}

export function getQueryString(options: {
  type: string;
  sel?: string;
  selAndModifiers?: { [key: string]: string };
  columns: Map<string, string | null>;
  sort: OrderIdx | OrderIdx[] | undefined;
  columnRenderers?: Record<string, ColumnRendererInput>;
}): string {
  const params = new URLSearchParams();
  params.set("type", options.type);
  if (options.sel !== undefined) {
    params.set("sel", options.sel);
  } else if (options.selAndModifiers) {
    for (const [key, value] of Object.entries(options.selAndModifiers)) {
      params.append(key === "" ? "sel" : key, value);
    }
  }

  options.columns.forEach((value, key) => {
    params.append("col", value ? `${key};${value}` : key);
  });

  if (options.sort) {
    const sortItems = Array.isArray(options.sort) ? options.sort : [options.sort];
    for (const sortItem of sortItems) {
      params.append("sort", `${sortItem.idx};${sortItem.dir}`);
    }
  }

  for (const [index, renderer] of namedRendererBindings(options.columnRenderers, options.columns)) {
    params.append("renderer", `${index};${renderer}`);
  }

  return params.toString();
}

export function toLegacySelection(type: string, selection: { [key: string]: string }): string {
  const baseSelection = selection[""] ?? "";
  const modifiers = Object.entries(selection)
    .filter(([key]) => key !== "")
    .map(([key, value]) => `${key}:${value}`)
    .join(",");

  return modifiers ? `${type}(${modifiers}):${baseSelection}` : `${type}:${baseSelection}`;
}

export { toSelAndModifierString };

// Share URLs encode the whole query; ordinary route links encode each value.
// Parse exactly one layer of the former without double-decoding the latter.
export function getTableQueryParams(search: string): URLSearchParams {
  const query = search.replace(/^\?/, "");
  if (query.includes("=")) return new URLSearchParams(query);
  try { return new URLSearchParams(decodeURIComponent(query)); }
  catch { return new URLSearchParams(query); }
}

export function getTableTypeFromParams(params: URLSearchParams): string | undefined {
  const rawType = params.get("type")?.trim();
  return rawType ? rawType : undefined;
}

export function getTableSelectionFromParams(
  params: URLSearchParams,
  fallbackSelection = "*",
): { [key: string]: string } {
  const result: { [key: string]: string } = {
    "": params.get("sel") ?? fallbackSelection,
  };
  const ignore = new Set(["type", "sel", "col", "sort", "renderer"]);
  if (params.get("type") === "ResourceType" && params.get("market") === "1") ignore.add("market");
  for (const [key, value] of params.entries()) {
    if (!ignore.has(key) && key) {
      result[key] = value;
    }
  }
  return result;
}

export function getTableColumnsFromParams(params: URLSearchParams): Map<string, string | null> | undefined {
  const urlColumns = params.getAll("col").map((columnParam) => {
    const separatorIndex = columnParam.indexOf(";");
    if (separatorIndex < 0) {
      return [columnParam, null] as const;
    }

    const key = columnParam.slice(0, separatorIndex);
    const value = columnParam.slice(separatorIndex + 1);
    return [key, value || null] as const;
  });

  return urlColumns.length > 0 ? new Map(urlColumns) : undefined;
}

export function getTableColumnRenderersFromParams(params: URLSearchParams, columns = getTableColumnsFromParams(params)) {
  return columns ? restoreNamedRendererBindings(params.getAll("renderer"), columns) : undefined;
}

export function getTableSortFromParams(params: URLSearchParams): OrderIdx | OrderIdx[] | undefined {
  const urlSort = params.getAll("sort").map((sortParam) => {
    const [idx, dir] = sortParam.split(";");
    return { idx: parseInt(idx, 10), dir: dir as OrderIdx["dir"] };
  });

  return urlSort.length > 0 ? urlSort : undefined;
}

export function downloadTableData(data: JSONValue[][], columns: ConfigColumns[]): JSONValue[][] {
  const exportableColumns = columns.filter((col) => col.exportable !== false);
  const columnsToExport = exportableColumns.length > 0 ? exportableColumns : columns;
  const header = columnsToExport.map((col) => col.title);
  const rows = data.map((row) => columnsToExport.map((col) => row[col.index]));
  return [header, ...rows];
}