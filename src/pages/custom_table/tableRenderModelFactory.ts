import type { JSONValue } from "@/lib/internaltypes";

import { createInMemoryTableProvider, type InMemoryTableColumn } from "./grid/providers/inMemoryProvider";
import type { TableCellModel, TableCellView, TableRowId } from "./grid/types";
import type { TableRenderModel } from "./DataTable";
import type { ConfigColumns, ColumnType, TableCustomCellRenderers } from "./DataTable";
import { createConfigColumnCellModel } from "./legacyRendererNormalization";

type InMemoryTableRenderRow = {
  raw: JSONValue[];
  rowIdx: number;
  rowId: TableRowId;
  rowClass: string | null;
};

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

function toSortKind(type: ColumnType | undefined, sortable: boolean | undefined): false | "text" | "number" | "date" {
  if (sortable === false) {
    return false;
  }

  if (type === "number") {
    return "number";
  }

  return "text";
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
    getCell: (row) => createConfigColumnCellModel(options.getValue(row, column), {
      row: row.raw,
      rowIdx: row.rowIdx,
      rowId: row.rowId,
      column,
      columnKey: getTableRenderModelColumnKey(column),
    }),
    getExportCells: (row) => {
      const cell = createConfigColumnCellModel(options.getValue(row, column), {
        row: row.raw,
        rowIdx: row.rowIdx,
        rowId: row.rowId,
        column,
        columnKey: getTableRenderModelColumnKey(column),
      });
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
    renderCustomCell: (rendererKey, props) => customCellRenderers[rendererKey]?.(props) ?? null,
  };
}