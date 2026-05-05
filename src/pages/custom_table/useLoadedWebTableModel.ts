import { useEffect, useMemo, useRef, useState } from "react";

import type { WebTable } from "@/lib/apitypes";
import type { JSONValue } from "@/lib/internaltypes";

import type { ClientColumnOverlay, ConfigColumns, TableRenderModel, TableRowSelection } from "./DataTable";
import { areConfigColumnsEquivalent, mergeConfigColumnsState } from "./configColumnsState";
import { createLegacyWebTableAdapter, createWebTableColumnsInfo } from "./legacyTableAdapter";
import { getConfigColumnId } from "./tableCore";
import type { ColumnRendererInput } from "./legacyRendererNormalization";

export function useLoadedWebTableModel(options: {
  webTable: WebTable;
  columns: Map<string, string | null>;
  clientColumns?: ClientColumnOverlay[];
  columnRenderers?: Record<string, ColumnRendererInput>;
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
    setColumnsInfo((current) => mergeConfigColumnsState(current, sourceColumnsInfo, previousSourceColumnIds, nextSourceColumnIds));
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