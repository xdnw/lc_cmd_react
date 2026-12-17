import { useMemo } from "react";

import type { WebTable } from "@/lib/apitypes";
import type { JSONValue } from "@/lib/internaltypes";

import type { ClientColumnOverlay, ConfigColumns, TableRenderModel, TableRowSelection } from "./DataTable";
import { useConfigColumnsState } from "./configColumnsState";
import { createLegacyWebTableAdapter, createWebTableColumnsInfo } from "./legacyTableAdapter";
import type { ColumnRendererInput } from "./legacyRendererNormalization";
import type { ComparisonPeriod } from "./comparisonPeriod";

export function useLoadedWebTableModel(options: {
  webTable: WebTable;
  placeholderType: string;
  columns: Map<string, string | null>;
  generation?: number;
  comparisonPeriod?: ComparisonPeriod;
  clientColumns?: ClientColumnOverlay[];
  columnRenderers?: Record<string, ColumnRendererInput>;
  columnOrder?: string[];
  rowClassName?: (row: JSONValue[], rowIdx: number) => string | undefined;
  getRowId?: TableRowSelection["getRowId"];
  rowSelection?: TableRowSelection;
  transformRows?: (rows: JSONValue[][]) => JSONValue[][];
}) {
  const { webTable, placeholderType, columns, clientColumns, columnRenderers, columnOrder, rowClassName, transformRows, generation, comparisonPeriod } = options;
  const rowIdResolver = options.getRowId ?? options.rowSelection?.getRowId;
  const cells = webTable.cells;
  const rows = useMemo(() => {
    const rawRows = cells.slice(1) as JSONValue[][];
    return transformRows ? transformRows([...rawRows]) : rawRows;
  }, [transformRows, cells]);

  const sourceColumnsInfo = useMemo(() => createWebTableColumnsInfo({
    webTable,
    placeholderType,
    requestedColumns: columns,
    clientColumns,
    columnRenderers,
    columnOrder,
    comparisonPeriod,
  }), [clientColumns, columnOrder, columnRenderers, columns, comparisonPeriod, placeholderType, webTable]);

  const [columnsInfo, setColumnsInfo] = useConfigColumnsState(sourceColumnsInfo, generation);

  const model = useMemo<TableRenderModel>(() => createLegacyWebTableAdapter({
    rows,
    columnsInfo,
    clientColumns,
    rowClassName,
    getRowId: rowIdResolver,
  }), [columnsInfo, clientColumns, rowIdResolver, rowClassName, rows]);

  return {
    sourceColumnsInfo,
    columnsInfo,
    setColumnsInfo,
    model,
    errors: webTable.errors ?? [],
  };
}