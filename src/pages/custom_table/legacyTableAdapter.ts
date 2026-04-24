import type { ReactNode } from "react";

import type { JSONValue } from "@/lib/internaltypes";
import type { WebTable } from "@/lib/apitypes";
import { getRenderer } from "@/components/ui/renderers";

import type { TableDataProvider, TableQueryState, TableRowId } from "./grid/types";
import type { ClientColumnOverlay, ConfigColumns, ObjectColumnRender } from "./DataTable";
import { buildInMemoryTableRenderModel, getTableRenderModelColumnKey } from "./tableRenderModelFactory";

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

  const columnsById = new Map(columnsInfo.map((column) => [getTableRenderModelColumnKey(column), column]));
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
    const columnId = getTableRenderModelColumnKey(column);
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
    cell: overlay.cell,
    customCellRenderers: overlay.customCellRenderers,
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
  function getValue(row: LegacyPreparedRow, column: ConfigColumns): JSONValue {
    if (column.source === "client") {
      const clientColumn = column.key ? clientColumnsById.get(column.key) : undefined;
      return clientColumn?.value?.(row.raw, row.rowIdx) ?? null;
    }

    return row.raw[column.index];
  }

  return buildInMemoryTableRenderModel({
    rows,
    columnsInfo: options.columnsInfo,
    getValue,
  });
}