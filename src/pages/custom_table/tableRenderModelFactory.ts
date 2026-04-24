import type { ReactNode } from "react";

import type { JSONValue } from "@/lib/internaltypes";

import { createInMemoryTableProvider, type InMemoryTableColumn } from "./grid/providers/inMemoryProvider";
import type {
  TableCellModel,
  TableCellScalar,
  TableCellView,
  TableRowId,
} from "./grid/types";
import { createTableCellModel } from "./grid/types";
import type { TableRenderModel } from "./DataTable";
import type { ConfigColumns, ColumnType, TableCustomCellRenderers } from "./DataTable";

const LEGACY_CONFIG_RENDERER_KEY = "legacy-config-renderer";

type InMemoryTableRenderRow = {
  raw: JSONValue[];
  rowIdx: number;
  rowId: TableRowId;
  rowClass: string | null;
};

export function getLegacyConfigRendererKey(): string {
  return LEGACY_CONFIG_RENDERER_KEY;
}

export function getTableRenderModelColumnKey(column: ConfigColumns): string {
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

function createConfigCellModel<RowT extends InMemoryTableRenderRow>(options: {
  value: JSONValue;
  row: RowT;
  column: ConfigColumns;
}): TableCellModel {
  const { value, row, column } = options;
  const renderer = column.render;
  const columnKey = getTableRenderModelColumnKey(column);
  const sortValue = toPrimitiveSortValue(value);
  const fallbackText = formatTableCellText(value);

  if (column.cell) {
    return createTableCellModel(column.cell(value, {
      row: row.raw,
      rowIdx: row.rowIdx,
      rowId: row.rowId,
      column,
      columnKey,
    }));
  }

  if (!renderer) {
    return createTableCellModel({
      view: toDefaultCellView(value),
      sortValue,
      exportText: fallbackText,
      inspectText: fallbackText,
      copyText: fallbackText,
    });
  }

  if (renderer.isHtml && typeof value === "string") {
    return createTableCellModel({
      view: { kind: "html", html: value },
      sortValue,
      filterText: fallbackText,
      exportText: fallbackText,
      inspectText: fallbackText,
      copyText: fallbackText,
    });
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
      columnKey,
      fallbackValue: value,
    };
  }

  return createTableCellModel({
    view: renderedView,
    sortValue,
    filterText: fallbackText,
    exportText: fallbackText,
    inspectText: fallbackText,
    copyText: fallbackText,
  });
}

function mergeCustomCellRenderers(columnsInfo: readonly ConfigColumns[]): TableCustomCellRenderers {
  const entries = columnsInfo.flatMap((column) => Object.entries(column.customCellRenderers ?? {}));
  if (entries.length === 0) {
    return {};
  }

  return Object.fromEntries(entries);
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
      return cell.view.items.map((item: TableCellView) => getExportText({ view: item })).join(" ");
    case "custom":
    case "empty":
      return "";
  }

  return "";
}

export function buildInMemoryTableRenderModel<RowT extends InMemoryTableRenderRow>(options: {
  rows: RowT[];
  columnsInfo: ConfigColumns[];
  getValue: (row: RowT, column: ConfigColumns) => JSONValue;
}): TableRenderModel {
  const rowById = new Map(options.rows.map((row) => [row.rowId, row]));
  const columnByKey = new Map(options.columnsInfo.map((column) => [getTableRenderModelColumnKey(column), column]));
  const customCellRenderers = mergeCustomCellRenderers(options.columnsInfo);
  const inMemoryColumns: InMemoryTableColumn<RowT>[] = options.columnsInfo.map((column) => ({
    key: getTableRenderModelColumnKey(column),
    title: column.title,
    sortable: toSortKind(column.type, column.sortable),
    filterable: true,
    exportLabel: column.title,
    detailsEligible: true,
    getCell: (row) => createConfigCellModel({ value: options.getValue(row, column), row, column }),
    getExportCells: (row) => {
      const cell = createConfigCellModel({ value: options.getValue(row, column), row, column });
      return [getExportText(cell)];
    },
  }));

  const provider = createInMemoryTableProvider({
    rows: options.rows,
    columns: inMemoryColumns,
    getRowId: (row) => row.rowId,
    getRowClass: (row) => row.rowClass,
    defaultVisibleColumnKeys: inMemoryColumns.map((column) => column.key),
  });

  return {
    provider,
    columnsInfo: options.columnsInfo,
    getColumnKey: getTableRenderModelColumnKey,
    getColumnByKey: (columnKey) => columnByKey.get(columnKey),
    getRawRowById: (rowId) => rowById.get(rowId)?.raw,
    getSourceRowIndex: (rowId) => rowById.get(rowId)?.rowIdx,
    renderCustomCell: (rendererKey, props) => {
      const customRenderer = customCellRenderers[rendererKey];
      if (customRenderer) {
        return customRenderer(props);
      }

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

      return column.render.display(options.getValue(row, column), {
        row: row.raw,
        rowIdx: row.rowIdx,
        column,
      });
    },
  };
}