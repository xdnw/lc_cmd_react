import { useEffect, useMemo, useRef, useState } from "react";

import type { WebTable } from "@/lib/apitypes";
import type { JSONValue } from "@/lib/internaltypes";

import type { ClientColumnOverlay, ConfigColumns, ObjectColumnRender, TableRenderModel, TableRowSelection } from "./DataTable";
import { createLegacyWebTableAdapter, createWebTableColumnsInfo } from "./legacyTableAdapter";
import { getConfigColumnId } from "./tableCore";

function areColumnsEquivalent(left: ConfigColumns[], right: ConfigColumns[]): boolean {
  if (left === right) {
    return true;
  }

  if (left.length !== right.length) {
    return false;
  }

  return left.every((column, index) => {
    const other = right[index];
    return getConfigColumnId(column) === getConfigColumnId(other)
      && column.title === other.title
      && column.index === other.index
      && column.key === other.key
      && column.source === other.source
      && column.width === other.width
      && column.sortable === other.sortable
      && column.editable === other.editable
      && column.draggable === other.draggable
      && column.exportable === other.exportable
      && column.hideOnMobile === other.hideOnMobile
      && column.cellClassName === other.cellClassName
      && column.headerCellClassName === other.headerCellClassName
      && column.render === other.render;
  });
}

function areColumnIdListsEqual(left: readonly string[], right: readonly string[]): boolean {
  if (left.length !== right.length) {
    return false;
  }

  return left.every((columnId, index) => columnId === right[index]);
}

function mergeColumnsState(
  current: ConfigColumns[],
  next: ConfigColumns[],
  previousSourceColumnIds: readonly string[],
  nextSourceColumnIds: readonly string[],
): ConfigColumns[] {
  if (current.length === 0) {
    return next;
  }

  const sourceStructureChanged = !areColumnIdListsEqual(previousSourceColumnIds, nextSourceColumnIds);
  const nextById = new Map(next.map((column) => [getConfigColumnId(column) ?? `column:${column.index}`, column]));
  const mergedColumns: ConfigColumns[] = [];

  for (const currentColumn of current) {
    const columnId = getConfigColumnId(currentColumn) ?? `column:${currentColumn.index}`;
    const nextColumn = nextById.get(columnId);
    if (!nextColumn) {
      continue;
    }

    mergedColumns.push({
      ...nextColumn,
      title: currentColumn.title,
    });
    nextById.delete(columnId);
  }

  if (sourceStructureChanged && nextById.size > 0) {
    for (const nextColumn of next) {
      const columnId = getConfigColumnId(nextColumn) ?? `column:${nextColumn.index}`;
      if (!nextById.has(columnId)) {
        continue;
      }

      mergedColumns.push(nextColumn);
      nextById.delete(columnId);
    }
  }

  return areColumnsEquivalent(current, mergedColumns) ? current : mergedColumns;
}

export function useLoadedWebTableModel(options: {
  webTable: WebTable;
  columns: Map<string, string | null>;
  clientColumns?: ClientColumnOverlay[];
  columnRenderers?: Record<string, string | ObjectColumnRender>;
  columnOrder?: string[];
  rowClassName?: (row: JSONValue[], rowIdx: number) => string | undefined;
  getRowId?: TableRowSelection["getRowId"];
  rowSelection?: TableRowSelection;
  transformRows?: (rows: JSONValue[][]) => JSONValue[][];
}) {
  const rows = useMemo(() => {
    const rawRows = options.webTable.cells.slice(1) as JSONValue[][];
    return options.transformRows ? options.transformRows([...rawRows]) : rawRows;
  }, [options.transformRows, options.webTable.cells]);

  const sourceColumnsInfo = useMemo(() => createWebTableColumnsInfo({
    webTable: options.webTable,
    requestedColumns: options.columns,
    clientColumns: options.clientColumns,
    columnRenderers: options.columnRenderers,
    columnOrder: options.columnOrder,
  }), [options.clientColumns, options.columnOrder, options.columnRenderers, options.columns, options.webTable]);

  const [columnsInfo, setColumnsInfo] = useState<ConfigColumns[]>(sourceColumnsInfo);
  const sourceColumnIdsRef = useRef(sourceColumnsInfo.map((column) => getConfigColumnId(column) ?? `column:${column.index}`));

  useEffect(() => {
    const nextSourceColumnIds = sourceColumnsInfo.map((column) => getConfigColumnId(column) ?? `column:${column.index}`);
    const previousSourceColumnIds = sourceColumnIdsRef.current;
    sourceColumnIdsRef.current = nextSourceColumnIds;
    setColumnsInfo((current) => mergeColumnsState(current, sourceColumnsInfo, previousSourceColumnIds, nextSourceColumnIds));
  }, [sourceColumnsInfo]);

  const model = useMemo<TableRenderModel>(() => createLegacyWebTableAdapter({
    rows,
    columnsInfo,
    clientColumns: options.clientColumns,
    rowClassName: options.rowClassName,
    getRowId: options.getRowId ?? options.rowSelection?.getRowId,
  }), [columnsInfo, options.clientColumns, options.getRowId, options.rowClassName, options.rowSelection?.getRowId, rows]);

  return {
    sourceColumnsInfo,
    columnsInfo,
    setColumnsInfo,
    model,
    errors: options.webTable.errors ?? [],
  };
}