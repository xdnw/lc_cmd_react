import type { ReactNode } from "react";

import type { JSONValue } from "@/lib/internaltypes";
import type { WebTable } from "@/lib/apitypes";
import { getRendererFromUnknown } from "@/components/ui/renderers";
import { resolveLayoutColumnTemplate } from "@/lib/layouts";

import type { TableDataProvider, TableQueryState, TableRowId } from "./grid/types";
import type { ClientColumnOverlay, ConfigColumns } from "./DataTable";
import { createLegacyRendererColumnBridge, resolveColumnRendererOverride, type ColumnRendererInput } from "./legacyRendererNormalization";
import { buildInMemoryTableRenderModel, getTableRenderModelColumnKey } from "./tableRenderModelFactory";
import { createPlaceholderSemanticCell, getPlaceholderValueSemantic } from "./placeholderValueSemantics";
import { isResourceQuote, resourceQuoteCell } from "./resourceQuoteSemantics";
import type { ComparisonPeriod } from "./comparisonPeriod";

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
    ...createLegacyRendererColumnBridge({
      columnKey: toLegacyClientColumnId(overlay.id),
      cell: overlay.cell,
      customCellRenderers: overlay.customCellRenderers,
    }),
    sortable: overlay.sortable ?? false,
    exportable: overlay.exportable ?? false,
    editable: overlay.editable ?? false,
    draggable: overlay.draggable ?? false,
    width: overlay.width,
    align: overlay.align,
    pinIdentity: overlay.pinIdentity,
    onCellAction: overlay.onCellAction,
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

// Comparison columns opt in to the shared narrow-grid geometry. Match the
// source preset first, then its exact expressions. Shorten only its default
// aliases; older saved and custom titles retain their own words and may fit the
// same width budget when short enough.
const narrowComparisonHeadings: Record<string, string> = {
  "Members (+change)": "Members ±",
  "Members Δ": "Mbrs Δ",
  "Members now": "Mbrs now",
  "Net members": "Net mbrs",
  "City buys/member": "City buys/mbr",
  "Retained $/member": "Retained $/mbr",
  "Retained/revenue": "Ret. / revenue",
  "Revenue value $": "Revenue $",
  "Join city value $": "Join cities $",
  "City buy value $": "City buys $",
  "Project buy value $": "Project buys $",
  "Retained city buys": "Retained buys",
  "Retained city value $": "Retained cities $",
  "Net city value $": "Net cities $",
};

type ColumnGeometry = Pick<ConfigColumns, "narrowTitle" | "narrowWidth">;

function comparisonColumnGeometry(period: ComparisonPeriod | undefined, columns: ReadonlyMap<string, string | null>): Map<string, ColumnGeometry> {
  const geometry = new Map<string, ColumnGeometry>();
  if (!period) return geometry;
  const preset = resolveLayoutColumnTemplate("DBAlliance", period.preset, period.values);
  for (const entry of preset?.value ?? []) {
    if (typeof entry === "string") continue;
    const [key, alias] = entry;
    const title = columns.get(key);
    if (!title) continue;
    if (key === "{getmarkdownurl}") {
      if (title.length <= 12) geometry.set(key, { narrowWidth: 114 });
      continue;
    }
    const canonical = title === alias;
    if (!canonical && title.length > 18) continue;
    const narrowTitle = canonical ? narrowComparisonHeadings[alias] ?? alias : title;
    geometry.set(key, {
      narrowWidth: Math.max(78, narrowTitle.length * 6 + 30),
      ...(narrowTitle !== title ? { narrowTitle } : {}),
    });
  }
  return geometry;
}

export function createWebTableColumnsInfo(options: {
  webTable: WebTable;
  placeholderType?: string;
  requestedColumns: Map<string, string | null>;
  clientColumns?: ClientColumnOverlay[];
  columnRenderers?: Record<string, ColumnRendererInput>;
  columnOrder?: readonly string[];
  comparisonPeriod?: ComparisonPeriod;
}): ConfigColumns[] {
  const requestedKeys = Array.from(options.requestedColumns.keys());
  const header = options.requestedColumns.size > 0
    ? Array.from(options.requestedColumns, ([key, value]) => value ?? key)
    : ((options.webTable.cells[0] as string[] | undefined) ?? []);
  const renderFuncNames = options.webTable.renderers ?? [];
  const geometry = comparisonColumnGeometry(options.comparisonPeriod, options.requestedColumns);
  const placeholderColumns = header.map<ConfigColumns>((columnTitle, index) => {
    const columnKey = requestedKeys[index];
    const bridgeColumnKey = columnKey ? toLegacyPlaceholderColumnId(columnKey) : `column:${index}`;
    const overrideRenderer = resolveColumnRendererOverride(options.columnRenderers, columnKey, columnTitle);
    const backendRenderer = getRendererFromUnknown(renderFuncNames[index]);
    const renderer = overrideRenderer ?? backendRenderer;
    // Respect explicit renderers and real backend-specific formats. Recover
    // semantics only when the transport has supplied a generic numeric format.
    const semantic = !overrideRenderer && (renderFuncNames[index] == null || renderFuncNames[index] === "comma")
      ? getPlaceholderValueSemantic(options.placeholderType, columnKey)
      : undefined;
    const quote = isResourceQuote(options.placeholderType, columnKey);
    const narrowQuoteTitle = quote ? ({"Buy $/unit":"Buy $","Sell $/unit":"Sell $","Spread $/unit":"Spread $"} as Record<string,string>)[columnTitle] : undefined;
    const identityExpression = columnKey?.trim().toLowerCase().replace(/^\{|\}$/g, "");
    return {
      title: formatColName(columnTitle),
      index,
      key: columnKey,
      columnId: columnKey ? toLegacyPlaceholderColumnId(columnKey) : undefined,
      source: "placeholder",
      ...(columnKey ? geometry.get(columnKey) : undefined),
      ...(narrowQuoteTitle ? {narrowTitle: narrowQuoteTitle} : {}),
      ...createLegacyRendererColumnBridge({
        columnKey: bridgeColumnKey,
        renderer,
        cell: quote ? resourceQuoteCell : semantic ? value => createPlaceholderSemanticCell(semantic, value) : undefined,
      }),
      align: quote ? "end" : semantic === "alliance-position" ? "start" : semantic === "identifier" ? "end" : renderer?.cellKind === "badge" ? "start" : renderer?.cellKind === "money" || renderer?.cellKind === "number" || renderer?.cellKind === "date-ms" || renderer?.cellKind === "date-sec" ? "end" : undefined,
      pinIdentity: index === 0 && (identityExpression === "getnation" || identityExpression === "getalliancename" || identityExpression === "getmarkdownurl"),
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