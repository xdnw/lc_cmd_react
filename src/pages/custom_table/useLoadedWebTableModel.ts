import { useEffect, useMemo } from "react";

import type { WebTable } from "@/lib/apitypes";
import type { JSONValue } from "@/lib/internaltypes";

import type { ClientColumnOverlay, ConfigColumns, TableRenderModel, TableRowSelection } from "./DataTable";
import { useConfigColumnsState } from "./configColumnsState";
import { createLegacyWebTableAdapter, createWebTableColumnsInfo } from "./legacyTableAdapter";
import type { ColumnRendererInput } from "./legacyRendererNormalization";
import type { ComparisonPeriod } from "./comparisonPeriod";
import { normalizeResourceQuoteRows } from "./resourceQuoteSemantics";

export type WebTablePresentation = {
  requiredColumns?: readonly string[];
  filterRows?: (rows: JSONValue[][], sourceExpressions: readonly string[]) => JSONValue[][];
  configureColumns?: (columns: ConfigColumns[], sourceExpressions: readonly string[]) => ConfigColumns[];
  getRowIdentity?: (sourceExpressions: readonly string[]) => NonNullable<TableRowSelection["getRowId"]>;
  onRowsLoaded?: (rows: JSONValue[][], sourceExpressions: readonly string[], sourceCount: number) => void;
  fixedVisibleColumns?: readonly string[];
  fixedSelection?: boolean;
  showIndexColumn?: boolean;
  editSelection?: boolean;
  shareParams?: string;
};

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
  presentation?: WebTablePresentation;
}) {
  const { webTable, placeholderType, columns, clientColumns, columnRenderers, columnOrder, rowClassName, transformRows, generation, comparisonPeriod, presentation } = options;
  const cells = webTable.cells;
  const rowIdResolver = useMemo(() => presentation?.getRowIdentity?.(cells[0] as string[]) ?? options.getRowId ?? options.rowSelection?.getRowId,
    [presentation?.getRowIdentity, cells, options.getRowId, options.rowSelection?.getRowId]);
  const rows = useMemo(() => {
    const expressions = cells[0] as string[];
    const rawRows = normalizeResourceQuoteRows(placeholderType, expressions, cells.slice(1) as JSONValue[][]);
    const visibleRows = presentation?.filterRows ? presentation.filterRows(rawRows, expressions) : rawRows;
    return transformRows ? transformRows([...visibleRows]) : visibleRows;
  }, [transformRows, cells, placeholderType, presentation?.filterRows]);

  useEffect(() => { presentation?.onRowsLoaded?.(rows, cells[0] as string[], cells.length - 1); }, [rows, cells, presentation?.onRowsLoaded]);
  const sourceColumnsInfo = useMemo(() => {
    const source = createWebTableColumnsInfo({
    webTable,
    placeholderType,
    requestedColumns: columns,
    clientColumns,
    columnRenderers,
    columnOrder,
    comparisonPeriod,
    });
    return presentation?.configureColumns ? presentation.configureColumns(source, cells[0] as string[]) : source;
  }, [clientColumns, columnOrder, columnRenderers, columns, comparisonPeriod, placeholderType, webTable, presentation?.configureColumns]);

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
    rowIdResolver,
    errors: webTable.errors ?? [],
  };
}