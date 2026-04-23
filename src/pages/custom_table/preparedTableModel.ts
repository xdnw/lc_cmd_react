import type { JSONValue } from "@/lib/internaltypes";

import type { ConfigColumns } from "./DataTable";
import type { TableRowId } from "./grid/types";
import { buildInMemoryTableRenderModel, getConfigRendererKey, getTableRenderModelColumnKey } from "./tableRenderModelFactory";

type PreparedTableRow = {
  raw: JSONValue[];
  rowIdx: number;
  rowId: TableRowId;
  rowClass: string | null;
};

export { getConfigRendererKey as getPreparedConfigRendererKey, getTableRenderModelColumnKey as getPreparedColumnKey };

export function createPreparedTableModel(options: {
  data: JSONValue[][];
  columnsInfo: ConfigColumns[];
  getRowId?: (row: JSONValue[], rowIdx: number) => TableRowId | null | undefined;
}) {
  const rows: PreparedTableRow[] = options.data.map((row, rowIdx) => ({
    raw: row,
    rowIdx,
    rowId: options.getRowId?.(row, rowIdx) ?? rowIdx,
    rowClass: null,
  }));

  return buildInMemoryTableRenderModel({
    rows,
    columnsInfo: options.columnsInfo,
    getValue: (row, column) => row.raw[column.index],
  });
}