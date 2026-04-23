import type { ReactNode } from "react";

import type { JSONValue } from "@/lib/internaltypes";
import type { WebTable } from "@/lib/apitypes";
import { getRenderer } from "@/components/ui/renderers";

import { createInMemoryTableProvider, type InMemoryTableColumn } from "./grid/providers/inMemoryProvider";
import type {
  TableCellModel,
  TableCellScalar,
  TableCellView,
  TableDataProvider,
  TableQueryState,
  TableRowId,
} from "./grid/types";
import type { ClientColumnOverlay, ConfigColumns, ColumnType, ObjectColumnRender } from "./DataTable";

const LEGACY_CONFIG_RENDERER_KEY = "legacy-config-renderer";

type LegacyPreparedRow = {
  raw: JSONValue[];
  rowIdx: number;
  rowId: TableRowId;
  rowClass: string | null;
};

export type LegacyPreparedTableAdapter = {
  provider: TableDataProvider;
  columnsInfo: ConfigColumns[];
  getColumnKey: (column: ConfigColumns) => string;
  getColumnByKey: (columnKey: string) => ConfigColumns | undefined;
  getRawRowById: (rowId: TableRowId) => JSONValue[] | undefined;
  getSourceRowIndex: (rowId: TableRowId) => number | undefined;
  renderCustomCell: (rendererKey: string, props: Record<string, JSONValue>) => ReactNode | null;
};

export function getLegacyConfigRendererKey(): string {
  return LEGACY_CONFIG_RENDERER_KEY;
}

export function getLegacyColumnKey(column: ConfigColumns): string {
  if (column.columnId) {
    return column.columnId;
  }

  if (column.key) {
    const prefix = column.source === "client" ? "client:" : "placeholder:";
    return `${prefix}${column.key}`;
  }

  return `column:${column.index}`;
}

function formatTableCellText(value: JSONValue): string {
  if (value === null) {
    return "-";
  }

  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }

  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function toSortKind(type: ColumnType | undefined, sortable: boolean | undefined): false | "text" | "number" | "date" {
  if (sortable === false) {
    return false;
  }

  if (type === "number") {
    return "number";
  }

  return "text";
}

function toPrimitiveSortValue(value: JSONValue): TableCellScalar | undefined {
  if (value === null) {
    return null;
  }

  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return value;
  }

  return undefined;
}

function toDefaultCellView(value: JSONValue): TableCellView {
  if (value === null) {
    return { kind: "empty" };
  }

  if (typeof value === "string") {
    return { kind: "text", text: value };
  }

  if (typeof value === "number") {
    return { kind: "number", text: String(value), value };
  }

  if (typeof value === "boolean") {
    return { kind: "boolean", value };
  }

  return { kind: "text", text: formatTableCellText(value), monospace: true };
}

function toRenderedCellView(rendered: ReactNode, fallback: JSONValue): TableCellView {
  if (typeof rendered === "string") {
    return { kind: "text", text: rendered };
  }

  if (typeof rendered === "number") {
    return { kind: "number", text: String(rendered), value: rendered };
  }

  if (typeof rendered === "boolean") {
    return { kind: "boolean", value: rendered };
  }

  return {
    kind: "custom",
    rendererKey: LEGACY_CONFIG_RENDERER_KEY,
    props: {
      fallbackValue: fallback,
    },
  };
}

function createLegacyCellModel(options: {
  value: JSONValue;
  row: LegacyPreparedRow;
  column: ConfigColumns;
}): TableCellModel {
  const { value, row, column } = options;
  const renderer = column.render;
  const sortValue = toPrimitiveSortValue(value);
  const fallbackText = formatTableCellText(value);

  if (!renderer) {
    return {
      view: toDefaultCellView(value),
      sortValue,
      exportText: fallbackText,
      inspectText: fallbackText,
      copyText: fallbackText,
    };
  }

  if (renderer.isHtml && typeof value === "string") {
    return {
      view: { kind: "html", html: value },
      sortValue,
      filterText: fallbackText,
      exportText: fallbackText,
      inspectText: fallbackText,
      copyText: fallbackText,
    };
  }

  const rendered = renderer.display(value, {
    row: row.raw,
    rowIdx: row.rowIdx,
    column,
  });
  const renderedView = toRenderedCellView(rendered, value);
  if (renderedView.kind === "custom") {
    renderedView.props = {
      rowId: row.rowId,
      rowIdx: row.rowIdx,
      columnKey: getLegacyColumnKey(column),
      fallbackValue: value,
    };
  }

  return {
    view: renderedView,
    sortValue,
    filterText: fallbackText,
    exportText: fallbackText,
    inspectText: fallbackText,
    copyText: fallbackText,
  };
}

function getExportText(cell: TableCellModel): string {
  if (cell.exportText !== undefined) {
    return cell.exportText;
  }

  switch (cell.view.kind) {
    case "text":
    case "number":
    case "money":
    case "date":
    case "badge":
    case "link":
    case "action":
      return cell.view.text;
    case "boolean":
      return cell.view.value ? (cell.view.trueLabel ?? "True") : (cell.view.falseLabel ?? "False");
    case "html":
      return cell.view.html;
    case "stack":
      return cell.view.items.map((item) => getExportText({ view: item })).join(" ");
    case "custom":
    case "empty":
      return "";
  }
}

export function createLegacyPreparedTableAdapter(options: {
  data: JSONValue[][];
  columnsInfo: ConfigColumns[];
  rowClassName?: (row: JSONValue[], rowIdx: number) => string | undefined;
  getRowId?: (row: JSONValue[], rowIdx: number) => TableRowId | null | undefined;
}): LegacyPreparedTableAdapter {
  const rows: LegacyPreparedRow[] = options.data.map((row, rowIdx) => ({
    raw: row,
    rowIdx,
    rowId: options.getRowId?.(row, rowIdx) ?? rowIdx,
    rowClass: options.rowClassName?.(row, rowIdx) ?? null,
  }));
  const rowById = new Map(rows.map((row) => [row.rowId, row]));
  const columnByKey = new Map(options.columnsInfo.map((column) => [getLegacyColumnKey(column), column]));
  const inMemoryColumns: InMemoryTableColumn<LegacyPreparedRow>[] = options.columnsInfo.map((column) => ({
    key: getLegacyColumnKey(column),
    title: column.title,
    sortable: toSortKind(column.type, column.sortable),
    filterable: true,
    exportLabel: column.title,
    detailsEligible: true,
    getCell: (row) => createLegacyCellModel({ value: row.raw[column.index], row, column }),
    getExportCells: (row) => {
      const cell = createLegacyCellModel({ value: row.raw[column.index], row, column });
      return [getExportText(cell)];
    },
  }));

  const provider = createInMemoryTableProvider({
    rows,
    columns: inMemoryColumns,
    getRowId: (row) => row.rowId,
    getRowClass: (row) => row.rowClass,
    defaultVisibleColumnKeys: inMemoryColumns.map((column) => column.key),
  });

  return {
    provider,
    columnsInfo: options.columnsInfo,
    getColumnKey: getLegacyColumnKey,
    getColumnByKey: (columnKey) => columnByKey.get(columnKey),
    getRawRowById: (rowId) => rowById.get(rowId)?.raw,
    getSourceRowIndex: (rowId) => rowById.get(rowId)?.rowIdx,
    renderCustomCell: (rendererKey, props) => {
      if (rendererKey !== LEGACY_CONFIG_RENDERER_KEY) {
        return null;
      }

      const rowId = props.rowId;
      const columnKey = typeof props.columnKey === "string" ? props.columnKey : null;
      if ((typeof rowId !== "string" && typeof rowId !== "number") || !columnKey) {
        return null;
      }

      const row = rowById.get(rowId);
      const column = columnByKey.get(columnKey);
      if (!row || !column?.render) {
        return null;
      }

      return column.render.display(row.raw[column.index], {
        row: row.raw,
        rowIdx: row.rowIdx,
        column,
      });
    },
  };
}

export async function queryAllRows(provider: TableDataProvider): Promise<Awaited<ReturnType<TableDataProvider["query"]>>> {
  const bootstrap = await provider.bootstrap();
  const queryState: TableQueryState = {
    sort: null,
    filters: {},
    pageIndex: 0,
    pageSize: "all",
    visibleColumnKeys: bootstrap.defaultVisibleColumnKeys,
    columnOrderKeys: bootstrap.columns.map((column) => column.key),
    expandedRowIds: [],
    selectedRowIds: [],
    viewport: { start: 0, end: bootstrap.rowCount },
  };
  return provider.query(queryState);
}

export function getLegacyRendererForColumn(column: ConfigColumns): ObjectColumnRender | undefined {
  return column.render;
}

export function toLegacyPlaceholderColumnId(key: string): string {
  return `placeholder:${key}`;
}

export function toLegacyClientColumnId(id: string): string {
  return `client:${id}`;
}

function formatColName(value: string): string {
  if (!value.includes("{")) {
    return value;
  }

  return value.split("{").join("").split("}").join("");
}

function normalizeRendererLookupKey(value: string): string {
  const normalized = value.toLowerCase().trim();
  if (normalized.startsWith("{") && normalized.endsWith("}")) {
    const mention = normalized.slice(1, -1);
    return mention.replace(/\(.+\)$/, "");
  }
  return normalized;
}

function resolveColumnRendererOverride(
  columnRenderers: Record<string, string | ObjectColumnRender> | undefined,
  columnKey: string | undefined,
  columnTitle: string | undefined,
): ObjectColumnRender | undefined {
  if (!columnRenderers) {
    return undefined;
  }

  const candidateKeys = [columnKey, columnTitle]
    .filter((value): value is string => Boolean(value))
    .map((value) => normalizeRendererLookupKey(value));
  if (candidateKeys.length === 0) {
    return undefined;
  }

  const match = Object.entries(columnRenderers).find(([rendererKey]) => {
    const normalizedRendererKey = normalizeRendererLookupKey(rendererKey);
    return candidateKeys.includes(normalizedRendererKey);
  });
  if (!match) {
    return undefined;
  }

  const override = match[1];
  return typeof override === "string" ? getRenderer(override) : override;
}

function applyColumnOrder(columnsInfo: ConfigColumns[], columnOrder?: readonly string[]): ConfigColumns[] {
  if (!columnOrder || columnOrder.length === 0) {
    return columnsInfo;
  }

  const columnsById = new Map(columnsInfo.map((column) => [getLegacyColumnKey(column), column]));
  const ordered: ConfigColumns[] = [];
  const usedIds = new Set<string>();

  for (const columnId of columnOrder) {
    const column = columnsById.get(columnId);
    if (!column) {
      continue;
    }

    ordered.push(column);
    usedIds.add(columnId);
  }

  for (const column of columnsInfo) {
    const columnId = getLegacyColumnKey(column);
    if (usedIds.has(columnId)) {
      continue;
    }

    ordered.push(column);
  }

  return ordered;
}

function mergeWebTableClientColumns(
  placeholderColumns: ConfigColumns[],
  clientColumns: ClientColumnOverlay[],
): ConfigColumns[] {
  if (clientColumns.length === 0) {
    return placeholderColumns;
  }

  const baseIndex = placeholderColumns.length > 0
    ? Math.max(...placeholderColumns.map((column) => column.index)) + 1
    : 0;
  const overlayColumns: ConfigColumns[] = clientColumns.map((overlay, index) => ({
    title: overlay.title,
    index: baseIndex + index,
    key: overlay.id,
    columnId: toLegacyClientColumnId(overlay.id),
    source: "client",
    render: overlay.render,
    sortable: overlay.sortable ?? false,
    exportable: overlay.exportable ?? false,
    editable: overlay.editable ?? false,
    draggable: overlay.draggable ?? false,
    width: overlay.width,
    hideOnMobile: overlay.hideOnMobile,
    cellClassName: overlay.cellClassName,
    headerCellClassName: overlay.headerCellClassName,
  }));

  const startColumns: ConfigColumns[] = [];
  const endColumns: ConfigColumns[] = [];
  const positionedColumns: Array<{ at: number; column: ConfigColumns }> = [];
  overlayColumns.forEach((column, index) => {
    const position = clientColumns[index]?.position;
    if (position === "start") {
      startColumns.push(column);
      return;
    }

    if (typeof position === "number" && Number.isFinite(position)) {
      positionedColumns.push({
        at: Math.max(0, Math.floor(position)),
        column,
      });
      return;
    }

    endColumns.push(column);
  });

  let merged = [...startColumns, ...placeholderColumns, ...endColumns];
  if (positionedColumns.length === 0) {
    return merged;
  }

  positionedColumns.sort((left, right) => left.at - right.at);
  let offset = 0;
  for (const { at, column } of positionedColumns) {
    const insertAt = Math.min(merged.length, at + offset);
    merged = [...merged.slice(0, insertAt), column, ...merged.slice(insertAt)];
    offset += 1;
  }

  return merged;
}

export function createWebTableColumnsInfo(options: {
  webTable: WebTable;
  requestedColumns: Map<string, string | null>;
  clientColumns?: ClientColumnOverlay[];
  columnRenderers?: Record<string, string | ObjectColumnRender>;
  columnOrder?: readonly string[];
}): ConfigColumns[] {
  const requestedKeys = Array.from(options.requestedColumns.keys());
  const header = options.requestedColumns.size > 0
    ? Array.from(options.requestedColumns, ([key, value]) => value ?? key)
    : ((options.webTable.cells[0] as string[] | undefined) ?? []);
  const renderFuncNames = options.webTable.renderers ?? [];
  const placeholderColumns = header.map<ConfigColumns>((columnTitle, index) => {
    const columnKey = requestedKeys[index];
    const overrideRenderer = resolveColumnRendererOverride(options.columnRenderers, columnKey, columnTitle);
    const backendRenderer = renderFuncNames[index] ? getRenderer(renderFuncNames[index]) : undefined;
    return {
      title: formatColName(columnTitle),
      index,
      key: columnKey,
      columnId: columnKey ? toLegacyPlaceholderColumnId(columnKey) : undefined,
      source: "placeholder",
      render: overrideRenderer ?? backendRenderer,
      sortable: true,
      exportable: true,
      editable: false,
      draggable: true,
    };
  });

  const withClientColumns = mergeWebTableClientColumns(placeholderColumns, options.clientColumns ?? []);
  return applyColumnOrder(withClientColumns, options.columnOrder);
}

export function createLegacyWebTableAdapter(options: {
  rows: JSONValue[][];
  columnsInfo: ConfigColumns[];
  clientColumns?: ClientColumnOverlay[];
  rowClassName?: (row: JSONValue[], rowIdx: number) => string | undefined;
  getRowId?: (row: JSONValue[], rowIdx: number) => TableRowId | null | undefined;
}): LegacyPreparedTableAdapter {
  const clientColumnsById = new Map((options.clientColumns ?? []).map((column) => [column.id, column]));
  const rows: LegacyPreparedRow[] = options.rows.map((row, rowIdx) => ({
    raw: row,
    rowIdx,
    rowId: options.getRowId?.(row, rowIdx) ?? rowIdx,
    rowClass: options.rowClassName?.(row, rowIdx) ?? null,
  }));
  const rowById = new Map(rows.map((row) => [row.rowId, row]));
  const columnByKey = new Map(options.columnsInfo.map((column) => [getLegacyColumnKey(column), column]));

  function getValue(row: LegacyPreparedRow, column: ConfigColumns): JSONValue {
    if (column.source === "client") {
      const clientColumn = column.key ? clientColumnsById.get(column.key) : undefined;
      return clientColumn?.value?.(row.raw, row.rowIdx) ?? null;
    }

    return row.raw[column.index];
  }

  const inMemoryColumns: InMemoryTableColumn<LegacyPreparedRow>[] = options.columnsInfo.map((column) => ({
    key: getLegacyColumnKey(column),
    title: column.title,
    sortable: toSortKind(column.type, column.sortable),
    filterable: true,
    exportLabel: column.title,
    detailsEligible: true,
    getCell: (row) => createLegacyCellModel({ value: getValue(row, column), row, column }),
    getExportCells: (row) => {
      const cell = createLegacyCellModel({ value: getValue(row, column), row, column });
      return [getExportText(cell)];
    },
  }));

  const provider = createInMemoryTableProvider({
    rows,
    columns: inMemoryColumns,
    getRowId: (row) => row.rowId,
    getRowClass: (row) => row.rowClass,
    defaultVisibleColumnKeys: inMemoryColumns.map((column) => column.key),
  });

  return {
    provider,
    columnsInfo: options.columnsInfo,
    getColumnKey: getLegacyColumnKey,
    getColumnByKey: (columnKey) => columnByKey.get(columnKey),
    getRawRowById: (rowId) => rowById.get(rowId)?.raw,
    getSourceRowIndex: (rowId) => rowById.get(rowId)?.rowIdx,
    renderCustomCell: (rendererKey, props) => {
      if (rendererKey !== LEGACY_CONFIG_RENDERER_KEY) {
        return null;
      }

      const rowId = props.rowId;
      const columnKey = typeof props.columnKey === "string" ? props.columnKey : null;
      if ((typeof rowId !== "string" && typeof rowId !== "number") || !columnKey) {
        return null;
      }

      const row = rowById.get(rowId);
      const column = columnByKey.get(columnKey);
      if (!row || !column?.render) {
        return null;
      }

      return column.render.display(getValue(row, column), {
        row: row.raw,
        rowIdx: row.rowIdx,
        column,
      });
    },
  };
}