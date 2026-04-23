import type { ReactNode } from "react";

import type { JSONValue } from "@/lib/internaltypes";

import { createInMemoryGridProvider, type InMemoryGridColumn } from "./grid/providers/inMemoryProvider";
import type {
  TableCellModel,
  TableCellScalar,
  TableCellView,
  TableDataProvider,
  TableQueryState,
  TableRowId,
} from "./grid/types";
import type { ConfigColumns, ColumnType, ObjectColumnRender } from "./DataTable";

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
  const inMemoryColumns: InMemoryGridColumn<LegacyPreparedRow>[] = options.columnsInfo.map((column) => ({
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

  const provider = createInMemoryGridProvider({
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
    viewport: { start: 0, end: bootstrap.rowCount === 0 ? 0 : bootstrap.rowCount - 1 },
  };
  return provider.query(queryState);
}

export function getLegacyRendererForColumn(column: ConfigColumns): ObjectColumnRender | undefined {
  return column.render;
}