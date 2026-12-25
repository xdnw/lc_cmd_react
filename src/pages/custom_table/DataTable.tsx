import React, { type CSSProperties, type ReactNode, lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Check, Minus, Pencil, Filter, X } from "lucide-react";
import { TableVirtuoso } from "react-virtuoso";

import { GridCell, alignmentClass, cellAlignment, gridColumnWidth } from "./GridCell";
import { WINDOW_DYNAMIC_VIRTUOSO_OVERSCAN, WINDOW_DYNAMIC_VIRTUOSO_VIEWPORT } from "@/components/ui/virtuosoTuning";
import type { JSONValue } from "@/lib/internaltypes";
import { cn } from "@/lib/utils";
import { AnchoredInspection } from "@/components/ui/anchored-inspection";
import { Input } from "@/components/ui/input";

import SelectionCellButton from "./actions/SelectionCellButton";
import {
  initializeTableController,
  reconcileTableController,
  setTableViewport,
  setTableFilter,
  toggleTableRowExpanded,
  toggleTableSort,
} from "./grid/controller";
import { serializeTableDataQueryState } from "./grid/queryState";
import { getSortItems, toSortOrder } from "./grid/types";
import type {
  TableBootstrapResult,
  TableCellModel,
  TableCellView,
  TableControllerState,
  TableDataProvider,
  TablePageRow,
  TableQueryState,
  TableRowId,
  TableSortOrder,
} from "./grid/types";

import type { TableColumnCustomization } from "./TableToolbar";
const LazyTableColumnEditDialog = lazy(() => import("./TableColumnCustomizationDialog").then(module => ({ default: module.TableColumnEditDialog })));

export type OrderIdx = {
  idx: number;
  dir: "asc" | "desc";
};

export type ColumnType = "string" | "number" | "boolean" | "mixed";

export type ConfigColumnSource = "placeholder" | "client";

export type TableCustomCellRenderer = (props: Readonly<Record<string, JSONValue>>) => ReactNode | null;
export type TableCustomCellRenderers = Readonly<Record<string, TableCustomCellRenderer | undefined>>;

export type TableSelectionCopyConfig<IdT extends TableRowSelectionId = TableRowSelectionId> = {
  label?: string;
  serialize: (selectedIds: ReadonlySet<IdT>) => string;
};

export type ConfigColumns = {
  title: string;
  headerTitle?: string;
  index: number;
  key?: string;
  columnId?: string;
  source?: ConfigColumnSource;
  cell?: TableCellModelFactory;
  customCellRenderers?: TableCustomCellRenderers;
  sorted?: ["asc" | "desc", number];
  type?: ColumnType;
  sortable?: boolean;
  exportable?: boolean;
  editable?: boolean;
  draggable?: boolean;
  width?: number;
  /** Optional narrower useful presentation for a known comparison measure. */
  narrowWidth?: number;
  /** Short heading for narrowWidth; the full semantic title remains accessible. */
  narrowTitle?: string;
  align?: TableCellModel["align"];
  /** Identity remains visible during horizontal comparison. */
  pinIdentity?: boolean;
  /** Owner binds real, reviewed actions; an unbound action cell is disabled. */
  onCellAction?: (action: Extract<TableCellView, { kind: "action" }>, rowId: TableRowId) => void;
  cellClassName?: string;
  headerCellClassName?: string;
};

export interface RenderContext {
  row: JSONValue[];
  rowIdx: number;
  column: ConfigColumns;
}

export interface TableCellContext extends RenderContext {
  rowId: TableRowId;
  columnKey: string;
}

export type TableCellModelFactory = (value: JSONValue, context: TableCellContext) => TableCellModel;

export interface ObjectColumnRender<T = JSONValue> {
  display(value: T, context?: RenderContext): React.ReactNode;
  /** Normalize source-specific unavailable values before cell semantics are derived. */
  normalizeValue?(value: T): T | null;
  /** Separate the meaningful sort value from a compound display value. */
  sortValue?(value: T): string | number | boolean | null;
  isHtml?: boolean;
  isEnum?: boolean;
  options?: string[];
  cellKind?: "number" | "money" | "date-ms" | "date-sec" | "badge" | "markdown";
}

export type ClientColumnOverlay = {
  id: string;
  title: string;
  headerTitle?: string;
  value?: (row: JSONValue[], rowIdx: number) => JSONValue;
  cell?: TableCellModelFactory;
  customCellRenderers?: TableCustomCellRenderers;
  sortable?: boolean;
  exportable?: boolean;
  editable?: boolean;
  draggable?: boolean;
  width?: number;
  position?: "start" | "end" | number;
  align?: TableCellModel["align"];
  pinIdentity?: boolean;
  onCellAction?: ConfigColumns["onCellAction"];
  cellClassName?: string;
  headerCellClassName?: string;
};

export type TableRowSelectionId = TableRowId;

export type TableRowSelection<IdT extends TableRowSelectionId = TableRowSelectionId> = {
  getRowId?: (row: JSONValue[], rowIdx: number) => IdT | null | undefined;
  selectedIds: ReadonlySet<IdT>;
  onSelectedIdsChange: (selectedIds: Set<IdT>) => void;
  onVisibleIdsChange?: (ids: IdT[]) => void;
  getLabel?: (id: IdT, rowIdx: number) => string;
  copySelection?: TableSelectionCopyConfig<IdT>;
  selectedRowClassName?: string;
  showRowNumber?: boolean;
  debugTagPrefix?: string;
};

export type DataTableHandle = {
  element: HTMLElement | null;
};

export type TableRenderModel = {
  provider: TableDataProvider;
  columnsInfo: ConfigColumns[];
  getColumnKey: (column: ConfigColumns) => string;
  getColumnByKey: (columnKey: string) => ConfigColumns | undefined;
  getRawRowById: (rowId: TableRowId) => JSONValue[] | undefined;
  getSourceRowIndex: (rowId: TableRowId) => number | undefined;
  renderCustomCell: (rendererKey: string, props: Record<string, JSONValue>) => ReactNode | null;
};

export type DataTableStateSnapshot = {
  provider: TableDataProvider;
  queryState: TableQueryState;
  filteredRowIds: TableRowId[];
};

export type DataTableRowDetailsStatus = "loading" | "ready" | "empty" | "error";

export type DataTableRowDetailsState = {
  status: DataTableRowDetailsStatus;
  detailsRow: TablePageRow | null;
};

export type DataTableRowDetailsMode = "provider" | "client";

export type DataTableRowDetailsRenderContext = {
  row: TablePageRow;
  rowIndex: number;
  rawRow: JSONValue[];
  sourceRowIndex: number;
  details: DataTableRowDetailsState;
  visibleColumnsInfo: ConfigColumns[];
  model: TableRenderModel;
};

export type DataTableDensity = "default" | "compact";

export type DataTableVirtualizationTuning = {
  overscan?: number;
  increaseViewportBy?: number | { top: number; bottom: number };
  defaultItemHeight?: number;
  expandedDefaultItemHeight?: number;
  useFixedRowHeightWhenCollapsed?: boolean;
};

const INITIAL_VIEWPORT = { start: 0, end: 41 } as const;
const SHORT_TABLE_ROW_THRESHOLD = INITIAL_VIEWPORT.end;
const DEFAULT_TABLE_MAX_HEIGHT = "70vh";
const DEFAULT_ROW_HEIGHT = 28;
const COMPACT_ROW_HEIGHT = 24;
const DEFAULT_ROW_DETAILS_TOGGLE_WIDTH = 34;
const COMPACT_ROW_DETAILS_TOGGLE_WIDTH = 28;
const VIRTUAL_QUERY_LEADING_ROWS = 48;
const VIRTUAL_QUERY_TRAILING_ROWS = 96;
const VIRTUAL_QUERY_EDGE_MARGIN_ROWS = 16;
const EMPTY_EXPANDED_ROW_IDS: readonly TableRowId[] = [];
const EMPTY_FILTERED_ROW_IDS: TableRowId[] = [];
const EMPTY_LOADED_ROWS = new Map<number, TablePageRow>();

type LoadedRowDetailsEntry = DataTableRowDetailsState & {
  scopeKey: string;
};

type VirtualRowRuntime = {
  loadedRowsByIndex: Map<number, TablePageRow>;
  getRowContainerClass: (absoluteIndex: number, providedRow?: TablePageRow) => string | undefined;
  getRowContainerStyle: (absoluteIndex: number, providedRow?: TablePageRow) => CSSProperties | undefined;
  getRowContainerProps: (absoluteIndex: number, providedRow?: TablePageRow) => Omit<React.HTMLAttributes<HTMLTableRowElement>, "className" | "style"> | undefined;
  renderExpandedRow: ((row: TablePageRow, absoluteIndex: number) => ReactNode) | undefined;
  isCompact: boolean;
  rowHeight: number;
};

const VirtuosoTable = ({ className, ...props }: React.TableHTMLAttributes<HTMLTableElement>) => (
  <table {...props} className={cn("w-[var(--grid-min-width)] min-w-[var(--grid-min-width)] table-fixed border-separate border-spacing-0", className)} />
);

const VirtuosoScroller = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(function VirtuosoScroller(
  { className, ...props },
  ref,
) {
  return <div {...props} ref={ref} tabIndex={0} aria-label="Table scroll area" className={cn("h-full overflow-auto", className)} />;
});

const VirtuosoTableRow = ({ className, style, ...props }: React.HTMLAttributes<HTMLTableRowElement>) => (
  <tr {...props} className={cn("h-7", className)} style={{ ...style, height: DEFAULT_ROW_HEIGHT }} />
);

const VIRTUOSO_COMPONENTS = {
  Table: VirtuosoTable,
  Scroller: VirtuosoScroller,
  TableRow: VirtuosoTableRow,
} as const;

type AsyncStatus = "idle" | "loading" | "ready" | "error";

function areSelectionIdsEqual(left: readonly TableRowSelectionId[], right: readonly TableRowSelectionId[]): boolean {
  if (left === right) {
    return true;
  }

  if (left.length !== right.length) {
    return false;
  }

  return left.every((value, index) => value === right[index]);
}

function areRenderedRowsEquivalent(left: readonly JSONValue[][], right: readonly JSONValue[][]): boolean {
  if (left === right) {
    return true;
  }

  if (left.length !== right.length) {
    return false;
  }

  return left.every((row, index) => row === right[index]);
}

function createTableQueryState(options: {
  bootstrap: TableBootstrapResult | null;
  controllerState: TableControllerState | null;
  selectedRowIds?: TableRowId[];
  matchingRowIds?: readonly TableRowId[];
}): TableQueryState | null {
  const { bootstrap, controllerState, selectedRowIds, matchingRowIds } = options;
  if (!bootstrap || !controllerState) {
    return null;
  }

  return {
    sort: controllerState.sort,
    filters: controllerState.filters,
    matchingRowIds,
    pageIndex: controllerState.pageIndex,
    pageSize: controllerState.pageSize,
    visibleColumnKeys: bootstrap.columns.map((column) => column.key),
    columnOrderKeys: bootstrap.columns.map((column) => column.key),
    expandedRowIds: controllerState.expandedRowIds,
    selectedRowIds: selectedRowIds ?? controllerState.selectedRowIds,
    viewport: controllerState.viewport,
  };
}

function createTableRowCacheScopeKey(queryState: TableQueryState | null): string {
  if (!queryState) {
    return "";
  }

  return serializeTableDataQueryState({
    ...queryState,
    expandedRowIds: [],
    viewport: undefined,
  }) ?? "";
}

function createTablePageQueryKey(queryState: TableQueryState | null): string {
  if (!queryState) {
    return "";
  }

  return serializeTableDataQueryState({
    ...queryState,
    expandedRowIds: [],
  }) ?? "";
}

function SelectionIndexCell({
  rowId,
  rowIdx,
  rowNumber,
  rowSelection,
  onToggleRowSelection,
}: {
  rowId: TableRowSelectionId;
  rowIdx: number;
  rowNumber: number;
  rowSelection: TableRowSelection;
  onToggleRowSelection: (id: TableRowSelectionId, rowIdx: number, shiftKey: boolean) => void;
}) {
  const handleToggle = useCallback((toggledId: number | string, shiftKey: boolean) => {
    onToggleRowSelection(toggledId, rowIdx, shiftKey);
  }, [onToggleRowSelection, rowIdx]);

  return (
    <SelectionCellButton
      id={rowId}
      isSelected={rowSelection.selectedIds.has(rowId)}
      onToggle={handleToggle}
      label={rowSelection.getLabel?.(rowId, rowIdx) ?? `Toggle selection for ${rowId}`}
      debugTag={rowSelection.debugTagPrefix ? `${rowSelection.debugTagPrefix}-${rowId}` : undefined}
      rowNumber={rowSelection.showRowNumber === false ? undefined : rowNumber}
    />
  );
}

function TableHeaderColumnCell({
  column,
  columnKey,
  isCompact,
  isDragged,
  width,
  align,
  stickyLeft,
  sortIndicator,
  narrow,
  onHeaderDragStart,
  onHeaderDragEnd,
  onHeaderDrop,
  onSortToggle,
  onEditColumn,
  onMoveColumn,
  allowColumnReorder,
  filterValue,
  onColumnFilter,
}: {
  column: ConfigColumns;
  columnKey: string;
  isCompact: boolean;
  isDragged: boolean;
  width: number;
  align: "start" | "center" | "end";
  stickyLeft?: number;
  sortIndicator: string;
  narrow: boolean;
  onHeaderDragStart: (columnKey: string) => void;
  onHeaderDragEnd: () => void;
  onHeaderDrop: (targetColumnKey: string) => void;
  onSortToggle: (columnKey: string) => void;
  onEditColumn?: (columnKey: string) => void;
  onMoveColumn?: (columnKey: string, direction: number) => void;
  allowColumnReorder: boolean;
  filterValue?: string;
  onColumnFilter?: (key: string, value: string) => void;
}) {
  const filterInput = useRef<HTMLInputElement>(null);
  const handleDragStart = useCallback(() => {
    onHeaderDragStart(columnKey);
  }, [columnKey, onHeaderDragStart]);
  const handleDragOver = useCallback((event: React.DragEvent<HTMLTableCellElement>) => {
    event.preventDefault();
  }, []);
  const handleDrop = useCallback((event: React.DragEvent<HTMLTableCellElement>) => {
    event.preventDefault();
    onHeaderDrop(columnKey);
  }, [columnKey, onHeaderDrop]);
  const handleEditClick = useCallback(() => onEditColumn?.(columnKey), [onEditColumn, columnKey]);
  const handleSortClick = useCallback(() => {
    onSortToggle(columnKey);
  }, [columnKey, onSortToggle]);

  return (
    <th
      scope="col"
      aria-label={column.title}
      aria-sort={sortIndicator === "↑" || sortIndicator === "↑1" ? "ascending" : sortIndicator === "↓" || sortIndicator === "↓1" ? "descending" : undefined}
      draggable={allowColumnReorder && column.draggable !== false}
      onDragStart={handleDragStart}
      onDragEnd={onHeaderDragEnd}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
      className={cn(
        "border-b border-border bg-muted font-medium text-foreground",
        stickyLeft != null && "sticky z-20 shadow-[1px_0_var(--color-border)]",
        alignmentClass(align),
        isCompact ? "px-1 py-0.5 text-[11px]" : "px-2 py-1 text-xs",
        column.headerCellClassName,
        isDragged ? "opacity-60" : undefined,
      )}
      style={{ width, ...(stickyLeft != null ? { left: stickyLeft } : {}) }}
    >
      <div className="flex min-w-0 items-center gap-0.5">
      <button
        type="button"
        title={column.headerTitle ?? column.title}
        onKeyDown={event => { if (event.altKey && (event.key === "ArrowLeft" || event.key === "ArrowRight") && onMoveColumn) { event.preventDefault(); onMoveColumn(columnKey, event.key === "ArrowLeft" ? -1 : 1); } }}
        aria-label={narrow && column.narrowTitle ? column.title : undefined}
        className={cn("flex min-w-0 flex-1 items-center rounded-sm focus-visible:outline-2 focus-visible:outline-ring [@media(pointer:coarse)]:min-h-8", align === "end" ? "justify-end" : align === "center" ? "justify-center" : "justify-start", isCompact ? "gap-1" : "gap-1.5")}
        onClick={handleSortClick}
        disabled={column.sortable === false}
      >
        <span className="truncate" aria-label={column.title}>{narrow && column.narrowTitle ? column.narrowTitle : column.title}</span>
        {sortIndicator && <span className={cn("shrink-0 text-primary", isCompact ? "text-[9px]" : "text-[10px]")}>{sortIndicator}</span>}
      </button>
      {onEditColumn && <button type="button" className="shrink-0 rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-2 pointer-coarse:p-1.5"
        aria-label={`Edit column ${column.title}`} title={`Edit ${column.title}`} onClick={handleEditClick}><Pencil size={12} aria-hidden /></button>}
      {onColumnFilter && <AnchoredInspection subjectKey={columnKey} label={`Filter ${column.title}`} initialFocusRef={filterInput} trigger={
        <button type="button" className={cn("shrink-0 rounded p-0.5 hover:bg-accent focus-visible:outline-2 pointer-coarse:p-1.5",
          filterValue ? "text-primary bg-primary/10" : "text-muted-foreground")} aria-label={`Filter ${column.title}`} title={`Filter ${column.title}`}>
          <Filter size={12} aria-hidden />
        </button>}>
        <div className="flex items-center gap-1">
          <Input ref={filterInput} aria-label={`Filter value for ${column.title}`} placeholder="Contains or > value" className="w-40"
            value={filterValue ?? ""} onChange={event => onColumnFilter(columnKey, event.target.value)} />
          <button type="button" aria-label={`Clear ${column.title} filter`} className="rounded p-1 hover:bg-accent" onClick={() => onColumnFilter(columnKey, "")}><X size={14} /></button>
        </div>
      </AnchoredInspection>}
      </div>
    </th>
  );
}

function RowDetailsToggleButton({
  rowId,
  expanded,
  compact,
  onToggle,
}: {
  rowId: TableRowId;
  expanded: boolean;
  compact: boolean;
  onToggle: (rowId: TableRowId) => void;
}) {
  const handleClick = useCallback(() => {
    onToggle(rowId);
  }, [onToggle, rowId]);

  return (
    <button
      type="button"
      className={cn("flex items-center justify-center rounded border border-border bg-background font-semibold text-muted-foreground transition hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring", compact ? "h-4 w-4 text-[9px]" : "h-5 w-5 text-[10px]", "[@media(pointer:coarse)]:size-8")}
      aria-expanded={expanded}
      aria-label={`${expanded ? "Hide" : "Show"} details for ${rowId}`}
      onClick={handleClick}
    >
      {expanded ? "-" : "+"}
    </button>
  );
}

function toRequestedSort(sort: OrderIdx | OrderIdx[] | undefined, model: TableRenderModel): TableSortOrder {
  const entries = sort == null ? [] : Array.isArray(sort) ? sort : [sort];
  return toSortOrder(entries.flatMap(item => {
    // OrderIdx refers to the source position, not the visible column order.
    const column = model.columnsInfo.find(entry => entry.index === item.idx);
    return column ? [{ key: model.getColumnKey(column), dir: item.dir }] : [];
  }));
}

function toSortState(sort: TableSortOrder, model: TableRenderModel): OrderIdx | OrderIdx[] | undefined {
  const entries = getSortItems(sort).flatMap(item => {
    const column = model.getColumnByKey(item.key);
    return column ? [{ idx: column.index, dir: item.dir }] : [];
  });
  return entries.length === 0 ? undefined : entries.length === 1 ? entries[0] : entries;
}

type ColumnLayout = { column: ConfigColumns; width: number; align: "start" | "center" | "end"; stickyLeft?: number };

type TableDataRowCellsProps = {
  absoluteIndex: number;
  row: TablePageRow;
  model: TableRenderModel;
  searchSet: Set<number>;
  rowSelection?: TableRowSelection;
  rowClassName?: (row: JSONValue[], rowIdx: number) => string | undefined;
  rowDetailsEnabled: boolean;
  rowDetailsToggleWidth: number;
  expanded: boolean;
  isCompact: boolean;
  showIndexColumn: boolean;
  isCheckboxOnlyIndexColumn: boolean;
  indexCellRenderer?: (context: { row: JSONValue[]; rowIdx: number; rowNumber: number }) => ReactNode;
  indexColumnWidth?: number;
  defaultIndexColumnWidth: number;
  columnLayout: ColumnLayout[];
  pinPrefix: boolean;
  onRowDetailsToggle: (rowId: TableRowId) => void;
  onSelectionToggle: (id: TableRowSelectionId, rowIdx: number, shiftKey: boolean) => void;
};

const TableDataRowCells = React.memo(function TableDataRowCells({
  absoluteIndex,
  row,
  model,
  searchSet,
  rowSelection,
  rowClassName,
  rowDetailsEnabled,
  rowDetailsToggleWidth,
  expanded,
  isCompact,
  showIndexColumn,
  isCheckboxOnlyIndexColumn,
  indexCellRenderer,
  indexColumnWidth,
  defaultIndexColumnWidth,
  columnLayout,
  pinPrefix,
  onRowDetailsToggle,
  onSelectionToggle,
}: TableDataRowCellsProps) {
  const rawRow = model.getRawRowById(row.id) ?? [];
  const sourceRowIndex = model.getSourceRowIndex(row.id) ?? absoluteIndex;
  const rowNumber = absoluteIndex + 1;
  const isHighlighted = searchSet.has(sourceRowIndex);
  const isSelected = rowSelection?.selectedIds.has(row.id) ?? false;
  const currentRowClassName = cn(
    absoluteIndex % 2 === 0 ? "bg-muted/30" : "bg-transparent",
    "text-foreground hover:bg-muted/60",
    row.rowClass ?? undefined,
    isHighlighted ? "bg-blue-100 dark:bg-blue-700" : undefined,
    isSelected ? (rowSelection?.selectedRowClassName ?? "bg-blue-100/80 dark:bg-blue-900/30") : undefined,
    rowClassName?.(rawRow, absoluteIndex),
  );

  const pinnedBackground = isSelected ? "bg-blue-100 dark:bg-blue-950" : isHighlighted ? "bg-blue-100 dark:bg-blue-700" : expanded ? "bg-[color-mix(in_oklab,var(--color-primary)_15%,var(--color-background))]" : absoluteIndex % 2 === 0 ? "bg-muted" : "bg-background";
  const pinClass = cn("sticky z-[2] shadow-[1px_0_var(--color-border)]", pinnedBackground);
  return (
    <>
      {rowDetailsEnabled ? (
        <td className={cn("border-b border-border align-middle", isCompact ? "px-0.5 py-0.5 text-[11px]" : "px-1 py-1 text-xs", currentRowClassName, pinPrefix && pinClass)} style={{ width: rowDetailsToggleWidth, ...(pinPrefix ? {left: 0} : {}) }}>
          <RowDetailsToggleButton rowId={row.id} expanded={expanded} compact={isCompact} onToggle={onRowDetailsToggle} />
        </td>
      ) : null}
      {showIndexColumn ? (
        <td
          className={cn("border-b border-border align-middle tabular-nums", isCompact ? "px-1 py-0.5 text-[11px]" : "px-2 py-1 text-xs", currentRowClassName, isCheckboxOnlyIndexColumn ? "px-0" : undefined, pinPrefix && pinClass)}
          style={{ width: indexColumnWidth ?? defaultIndexColumnWidth, ...(pinPrefix ? {left: rowDetailsEnabled ? rowDetailsToggleWidth : 0} : {}) }}
        >
          {indexCellRenderer ? indexCellRenderer({ row: rawRow, rowIdx: absoluteIndex, rowNumber }) : rowSelection ? (
            <SelectionIndexCell
              rowId={row.id}
              rowIdx={absoluteIndex}
              rowNumber={rowNumber}
              rowSelection={rowSelection}
              onToggleRowSelection={onSelectionToggle}
            />
          ) : rowNumber}
        </td>
      ) : null}
      {columnLayout.map(({column, width, stickyLeft}) => {
        const columnKey = model.getColumnKey(column);
        const cell = row.cells[columnKey];
        return (
          <td
            key={`${row.id}-${columnKey}`}
            className={cn("border-b border-border align-middle", isCompact ? "px-1 py-0.5 text-[11px]" : "px-2 py-0.5 text-xs", currentRowClassName, alignmentClass(cellAlignment(cell, column)), column.cellClassName, stickyLeft != null && pinClass)}
            style={{ width, ...(stickyLeft != null ? {left: stickyLeft} : {}) }}
          >
            {cell ? <GridCell cell={cell} column={column} model={model} rowId={row.id} subjectKey={typeof row.id + ":" + row.id + ":" + columnKey} rowExpanded={expanded} displayWidth={width} /> : <span className="text-muted-foreground">—</span>}
          </td>
        );
      })}
    </>
  );
}, areTableDataRowCellsPropsEqual);

function areTableDataRowCellsPropsEqual(previous: TableDataRowCellsProps, next: TableDataRowCellsProps): boolean {
  return previous.absoluteIndex === next.absoluteIndex
    && previous.row === next.row
    && previous.searchSet === next.searchSet
    && previous.rowSelection === next.rowSelection
    && previous.rowClassName === next.rowClassName
    && previous.rowDetailsEnabled === next.rowDetailsEnabled
    && previous.rowDetailsToggleWidth === next.rowDetailsToggleWidth
    && previous.expanded === next.expanded
    && previous.isCompact === next.isCompact
    && previous.showIndexColumn === next.showIndexColumn
    && previous.isCheckboxOnlyIndexColumn === next.isCheckboxOnlyIndexColumn
    && previous.indexCellRenderer === next.indexCellRenderer
    && previous.indexColumnWidth === next.indexColumnWidth
    && previous.defaultIndexColumnWidth === next.defaultIndexColumnWidth
    && previous.model === next.model
    && previous.columnLayout === next.columnLayout
    && previous.pinPrefix === next.pinPrefix
    && previous.onRowDetailsToggle === next.onRowDetailsToggle
    && previous.onSelectionToggle === next.onSelectionToggle;
}

export function DataTable({
  table,
  model: incomingModel,
  sort,
  tableHeight,
  density = "default",
  preferVirtualized = false,
  shortTableRowThreshold,
  searchSet,
  rowClassName,
  rowContainerClassName,
  rowContainerStyle,
  rowContainerProps,
  showIndexColumn = true,
  indexCellRenderer,
  indexColumnWidth,
  onRowsRendered,
  rowSelection,
  renderRowDetails,
  rowDetailsMode = "provider",
  expandedRowIds: controlledExpandedRowIds,
  onExpandedRowIdsChange,
  virtualizationTuning,
  preserveRowsDuringModelUpdates = false,
  setColumns,
  setSort,
  onColumnsReorderCommitted,
  columnCustomization,
  allowColumnReorder = true,
  onSnapshotChange,
  filters,
  filterValues,
  onFiltersChange,
  matchingRowIds,
  matchingSelectionIds,
}: {
  table: React.RefObject<DataTableHandle | null>;
  model: TableRenderModel;
  sort?: OrderIdx | OrderIdx[];
  tableHeight?: string;
  density?: DataTableDensity;
  preferVirtualized?: boolean;
  shortTableRowThreshold?: number;
  searchSet: Set<number>;
  rowClassName?: (row: JSONValue[], rowIdx: number) => string | undefined;
  rowContainerClassName?: (row: JSONValue[], rowIdx: number) => string | undefined;
  rowContainerStyle?: (row: JSONValue[], rowIdx: number) => CSSProperties | undefined;
  rowContainerProps?: (row: JSONValue[], rowIdx: number) => Omit<React.HTMLAttributes<HTMLTableRowElement>, "className" | "style"> | undefined;
  showIndexColumn?: boolean;
  indexCellRenderer?: (context: { row: JSONValue[]; rowIdx: number; rowNumber: number }) => ReactNode;
  indexColumnWidth?: number;
  onRowsRendered?: (rows: JSONValue[][]) => void;
  rowSelection?: TableRowSelection;
  renderRowDetails?: (context: DataTableRowDetailsRenderContext) => ReactNode;
  rowDetailsMode?: DataTableRowDetailsMode;
  expandedRowIds?: readonly TableRowId[];
  onExpandedRowIdsChange?: (expandedRowIds: TableRowId[]) => void;
  virtualizationTuning?: DataTableVirtualizationTuning;
  preserveRowsDuringModelUpdates?: boolean;
  setColumns: (columns: ConfigColumns[]) => void;
  setSort: (sort: OrderIdx | OrderIdx[] | undefined) => void;
  onColumnsReorderCommitted?: (sourceColumnId: string, targetColumnId: string, nextColumns: ConfigColumns[]) => void;
  columnCustomization?: TableColumnCustomization;
  allowColumnReorder?: boolean;
  onSnapshotChange?: (snapshot: DataTableStateSnapshot) => void;
  filters?: Record<string, string>;
  filterValues?: Record<string, string>;
  onFiltersChange?: (filters: Record<string, string>) => void;
  matchingRowIds?: readonly TableRowId[];
  /** Present only when selection of the complete applied match is available. */
  matchingSelectionIds?: readonly TableRowId[];
}) {
  const [coarsePointer, setCoarsePointer] = useState(() => typeof matchMedia !== "undefined" && matchMedia("(pointer: coarse)").matches);
  const [bootstrapEntry, setBootstrapEntry] = useState<{ provider: TableDataProvider; value: TableBootstrapResult } | null>(null);
  const bootstrap = bootstrapEntry?.provider === incomingModel.provider ? bootstrapEntry.value : null;
  const [resolvedFrame, setResolvedFrame] = useState<{
    model: TableRenderModel;
    scopeKey: string;
    sort: TableSortOrder;
    windowStart: number;
    rowsByIndex: Map<number, TablePageRow>;
    filteredRowCount: number;
    filteredRowIds: TableRowId[];
  } | null>(null);
  // While replacing a provider, the previous page may remain only as a whole
  // frame, including its raw row lookup and schema (never under new headings).
  const canPreserveProviderFrame = preserveRowsDuringModelUpdates && resolvedFrame != null
    && resolvedFrame.model.columnsInfo.length === incomingModel.columnsInfo.length
    && resolvedFrame.model.columnsInfo.every((column, i) => {
      const next = incomingModel.columnsInfo[i];
      return resolvedFrame.model.getColumnKey(column) === incomingModel.getColumnKey(next)
        && column.index === next.index && column.title === next.title;
    });
  const model = canPreserveProviderFrame && resolvedFrame && resolvedFrame.model.provider !== incomingModel.provider ? resolvedFrame.model : incomingModel;
  const [controllerState, setControllerState] = useState<TableControllerState | null>(null);
  const loadedRowsByIndex = resolvedFrame?.rowsByIndex ?? EMPTY_LOADED_ROWS;
  const filteredRowCount = resolvedFrame?.filteredRowCount ?? 0;
  const filteredRowIds = resolvedFrame?.filteredRowIds ?? EMPTY_FILTERED_ROW_IDS;
  const [bootstrapStatus, setBootstrapStatus] = useState<AsyncStatus>("idle");
  const [queryStatus, setQueryStatus] = useState<AsyncStatus>("idle");
  const [editedColumnId, setEditedColumnId] = useState<string | null>(null);
  const editableColumnIds = useMemo(() => new Set(columnCustomization?.composer && !columnCustomization.disabled ? columnCustomization.items.filter(item => item.valueEditable).map(item => item.id) : []), [columnCustomization]);
  const [draggedColumnKey, setDraggedColumnKey] = useState<string | null>(null);
  const [lastSelectedRowId, setLastSelectedRowId] = useState<TableRowSelectionId | null>(null);
  const [rowDetailsById, setRowDetailsById] = useState<Map<TableRowId, LoadedRowDetailsEntry>>(() => new Map());
  const requestedSort = useMemo(() => toRequestedSort(sort, incomingModel), [incomingModel, sort]);
  const selectedRowIds = useMemo(() => rowSelection ? Array.from(rowSelection.selectedIds) as TableRowId[] : undefined, [rowSelection]);
  const isCompact = density === "compact";
  const rowHeight = coarsePointer ? 40 : isCompact ? COMPACT_ROW_HEIGHT : DEFAULT_ROW_HEIGHT;
  const rowDetailsToggleWidth = coarsePointer ? 38 : isCompact ? COMPACT_ROW_DETAILS_TOGGLE_WIDTH : DEFAULT_ROW_DETAILS_TOGGLE_WIDTH;
  const shortTableRowThresholdValue = shortTableRowThreshold ?? SHORT_TABLE_ROW_THRESHOLD;
  const effectiveShortTableRowThreshold = Number.isFinite(shortTableRowThresholdValue)
    ? Math.max(0, Math.trunc(shortTableRowThresholdValue))
    : SHORT_TABLE_ROW_THRESHOLD;
  const rowDetailsEnabled = Boolean(renderRowDetails);
  const rowDetailsLoadEnabled = rowDetailsEnabled && rowDetailsMode === "provider";
  const virtualizationOverscan = virtualizationTuning?.overscan ?? WINDOW_DYNAMIC_VIRTUOSO_OVERSCAN;
  const virtualizationIncreaseViewportBy = virtualizationTuning?.increaseViewportBy ?? WINDOW_DYNAMIC_VIRTUOSO_VIEWPORT;
  const visibleColumnsInfo = model.columnsInfo;
  const rootRef = useRef<HTMLDivElement | null>(null);
  const virtualScrollerRef = useRef<HTMLElement | Window | null>(null);
  const setVirtualScroller = useCallback((node: HTMLElement | Window | null) => { virtualScrollerRef.current = node; }, []);
  const [containerWidth, setContainerWidth] = useState<number | null>(null);
  const incomingModelRef = useRef(incomingModel);
  const bootstrapRef = useRef<TableBootstrapResult | null>(null);
  const controllerStateRef = useRef<TableControllerState | null>(null);
  const pageQueryStateRef = useRef<TableQueryState | null>(null);
  const filteredRowCountRef = useRef(0);
  const rowDetailsByIdRef = useRef<Map<TableRowId, LoadedRowDetailsEntry>>(new Map());
  const lastRenderedRowsRef = useRef<readonly JSONValue[][]>([]);
  const lastVisibleSelectableRowIdsRef = useRef<readonly TableRowSelectionId[]>([]);
  const expandedRowIdsRef = useRef<readonly TableRowId[]>(EMPTY_EXPANDED_ROW_IDS);
  const onExpandedRowIdsChangeRef = useRef(onExpandedRowIdsChange);
  const virtualRowRuntimeRef = useRef<VirtualRowRuntime | null>(null);

  useEffect(() => {
    if (typeof matchMedia === "undefined") return;
    const media = matchMedia("(pointer: coarse)");
    const update = () => setCoarsePointer(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    bootstrapRef.current = bootstrap;
  }, [bootstrap]);

  useEffect(() => {
    controllerStateRef.current = controllerState;
  }, [controllerState]);

  useEffect(() => {
    filteredRowCountRef.current = filteredRowCount;
  }, [filteredRowCount]);

  useEffect(() => {
    rowDetailsByIdRef.current = rowDetailsById;
  }, [rowDetailsById]);

  useEffect(() => {
    onExpandedRowIdsChangeRef.current = onExpandedRowIdsChange;
  }, [onExpandedRowIdsChange]);

  React.useImperativeHandle(table, () => ({
    get element() {
      return rootRef.current;
    },
  }), []);


  useEffect(() => {
    let cancelled = false;
    setBootstrapStatus("loading");
    void incomingModel.provider.bootstrap().then((nextBootstrap) => {
      if (cancelled) {
        return;
      }

      setBootstrapEntry({ provider: incomingModel.provider, value: nextBootstrap });
      setBootstrapStatus("ready");
      setControllerState((current) => current
        ? reconcileTableController(nextBootstrap, { ...current, sort: requestedSort })
        : initializeTableController(nextBootstrap, {
          sort: requestedSort,
          pageSize: "all",
          expandedRowIds: [],
          viewport: INITIAL_VIEWPORT,
        }));
    }).catch(() => {
      if (cancelled) {
        return;
      }

      setBootstrapStatus("error");
    });

    return () => {
      cancelled = true;
    };
  }, [incomingModel.provider, requestedSort]);

  useEffect(() => {
    if (!bootstrap) {
      return;
    }

    setControllerState((current) => current
      ? reconcileTableController(bootstrap, {
        ...current,
        sort: requestedSort,
        viewport: current.viewport ?? INITIAL_VIEWPORT,
      })
      : initializeTableController(bootstrap, {
        sort: requestedSort,
        pageSize: "all",
        expandedRowIds: [],
        viewport: INITIAL_VIEWPORT,
      }));
  }, [bootstrap, requestedSort]);

  // Apply toolbar changes through the same controller transition as a grid
  // filter; compatible filters survive schema refresh, and changed matches
  // restart the viewport rather than showing an arbitrary stale page.
  const pageQueryControllerState = useMemo(() => {
    if (!bootstrap || !controllerState || !filters) return controllerState;
    let next = controllerState;
    for (const key of new Set([...Object.keys(controllerState.filters), ...Object.keys(filters)])) {
      next = setTableFilter(bootstrap, next, key, filters[key] ?? "");
    }
    return next;
  }, [bootstrap, controllerState, filters]);
  useLayoutEffect(() => {
    if (pageQueryControllerState && pageQueryControllerState !== controllerState) {
      setControllerState(pageQueryControllerState);
      if (rootRef.current) rootRef.current.scrollTop = 0;
      if (virtualScrollerRef.current instanceof HTMLElement) virtualScrollerRef.current.scrollTop = 0;
    }
  }, [controllerState, pageQueryControllerState]);

  const pageQueryState = useMemo<TableQueryState | null>(() => createTableQueryState({
    bootstrap,
    controllerState: pageQueryControllerState,
    matchingRowIds,
  }), [bootstrap, pageQueryControllerState, matchingRowIds]);
  const snapshotQueryState = useMemo<TableQueryState | null>(() => createTableQueryState({
    bootstrap,
    controllerState: pageQueryControllerState,
    selectedRowIds,
    matchingRowIds,
  }), [bootstrap, pageQueryControllerState, selectedRowIds, matchingRowIds]);
  const pageQueryStateKey = useMemo(() => createTablePageQueryKey(pageQueryState), [pageQueryState]);
  const rowCacheScopeKey = useMemo(() => createTableRowCacheScopeKey(pageQueryState), [pageQueryState]);

  const resultMatchesQuery = resolvedFrame?.model.provider === incomingModel.provider && resolvedFrame.scopeKey === rowCacheScopeKey;

  useEffect(() => {
    if (rowDetailsLoadEnabled) {
      setRowDetailsById(new Map());
      return;
    }

    if (rowDetailsByIdRef.current.size > 0) {
      setRowDetailsById(new Map());
    }
  }, [incomingModel.provider, rowCacheScopeKey, rowDetailsLoadEnabled]);

  useEffect(() => {
    pageQueryStateRef.current = pageQueryState;
  }, [pageQueryState]);

  useEffect(() => {
    incomingModelRef.current = incomingModel;
  }, [incomingModel]);

  useEffect(() => {
    const currentPageQueryState = pageQueryStateRef.current;
    if (!currentPageQueryState) {
      return;
    }

    let cancelled = false;
    setQueryStatus("loading");
    const queryModel = incomingModelRef.current;
    void queryModel.provider.query(currentPageQueryState).then((result) => {
      if (cancelled) {
        return;
      }

      const viewportStart = result.windowStart ?? currentPageQueryState.viewport?.start ?? 0;
      setResolvedFrame(previous => {
        const sameFrame = previous?.model.provider === queryModel.provider
          && previous.scopeKey === rowCacheScopeKey;
        const rowsByIndex = new Map<number, TablePageRow>();
        if (sameFrame) {
          // Retain adjacent buffered windows, not every row ever scrolled past.
          const span = Math.max(result.rows.length, INITIAL_VIEWPORT.end);
          previous.rowsByIndex.forEach((row, index) => {
            if (index >= viewportStart - span && index < viewportStart + 2 * span) rowsByIndex.set(index, row);
          });
        }
        result.rows.forEach((row, index) => rowsByIndex.set(viewportStart + index, row));
        const priorIds = previous?.filteredRowIds ?? EMPTY_FILTERED_ROW_IDS;
        const ids = result.filteredRowIds ?? (sameFrame ? priorIds : EMPTY_FILTERED_ROW_IDS);
        return {
          model: queryModel,
          scopeKey: rowCacheScopeKey,
          sort: currentPageQueryState.sort,
          windowStart: viewportStart,
          rowsByIndex,
          filteredRowCount: result.filteredRowCount,
          filteredRowIds: areSelectionIdsEqual(priorIds, ids) ? priorIds : ids,
        };
      });
      setQueryStatus("ready");
    }).catch(() => {
      if (cancelled) {
        return;
      }

      setQueryStatus("error");
    });

    return () => {
      cancelled = true;
    };
  }, [incomingModel.provider, pageQueryStateKey, rowCacheScopeKey]);

  useEffect(() => {
    const currentPageQueryState = pageQueryStateRef.current;
    if (!currentPageQueryState || (!rowSelection?.onVisibleIdsChange && !onRowsRendered && !onSnapshotChange)) {
      return;
    }

    if (!resultMatchesQuery || queryStatus !== "ready") {
      return;
    }

    if (filteredRowIds.length > 0 || filteredRowCount === 0) {
      return;
    }

    let cancelled = false;
    void incomingModel.provider.getFilteredRowIds(currentPageQueryState).then((ids) => {
      if (cancelled) {
        return;
      }

      setResolvedFrame(current => current?.model.provider === incomingModel.provider && current.scopeKey === rowCacheScopeKey && !areSelectionIdsEqual(current.filteredRowIds, ids)
        ? { ...current, filteredRowIds: ids }
        : current);
    });

    return () => {
      cancelled = true;
    };
  }, [filteredRowCount, filteredRowIds.length, incomingModel.provider, resultMatchesQuery, onRowsRendered, onSnapshotChange, pageQueryStateKey, queryStatus, rowCacheScopeKey, rowSelection?.onVisibleIdsChange]);

  useEffect(() => {
    if (!resultMatchesQuery || !onRowsRendered) {
      return;
    }

    const renderedRows = filteredRowIds
      .map((rowId) => model.getRawRowById(rowId))
      .filter((row): row is JSONValue[] => Boolean(row));
    if (areRenderedRowsEquivalent(lastRenderedRowsRef.current, renderedRows)) {
      return;
    }

    lastRenderedRowsRef.current = renderedRows;
    onRowsRendered(renderedRows);
  }, [filteredRowIds, model, onRowsRendered, resultMatchesQuery]);

  useEffect(() => {
    if (!resultMatchesQuery || !rowSelection?.onVisibleIdsChange) {
      return;
    }

    const visibleSelectableRowIds = filteredRowIds.filter((id): id is TableRowSelectionId => id !== null && id !== undefined);
    if (areSelectionIdsEqual(lastVisibleSelectableRowIdsRef.current, visibleSelectableRowIds)) {
      return;
    }

    lastVisibleSelectableRowIdsRef.current = visibleSelectableRowIds;
    rowSelection.onVisibleIdsChange(visibleSelectableRowIds);
  }, [filteredRowIds, rowSelection, resultMatchesQuery]);

  // Publish the export snapshot before paint, alongside the resolved rows/headers.
  useLayoutEffect(() => {
    if (!resultMatchesQuery || !snapshotQueryState || !onSnapshotChange) {
      return;
    }

    onSnapshotChange({
      provider: model.provider,
      queryState: snapshotQueryState,
      filteredRowIds,
    });
  }, [filteredRowIds, model.provider, onSnapshotChange, snapshotQueryState, resultMatchesQuery]);

  const controllerExpandedRowIds = controllerState?.expandedRowIds;
  const expandedRowIds = controlledExpandedRowIds ?? controllerExpandedRowIds ?? EMPTY_EXPANDED_ROW_IDS;
  const expandedRowIdsKey = useMemo(() => expandedRowIds.join("\u0000"), [expandedRowIds]);
  const hasExpandedRows = expandedRowIds.length > 0;
  const expandedRowIdSet = useMemo(() => new Set<TableRowId>(expandedRowIds), [expandedRowIds]);
  useEffect(() => {
    expandedRowIdsRef.current = expandedRowIds;
  }, [expandedRowIds]);
  const loadedExpandedRowIds = useMemo(() => {
    if (!rowDetailsLoadEnabled || expandedRowIds.length === 0) {
      return [];
    }

    const loadedIds = new Set<TableRowId>();
    loadedRowsByIndex.forEach((row) => {
      if (expandedRowIdSet.has(row.id)) {
        loadedIds.add(row.id);
      }
    });
    return expandedRowIds.filter((rowId) => loadedIds.has(rowId));
  }, [expandedRowIdSet, expandedRowIds, loadedRowsByIndex, rowDetailsLoadEnabled]);
  const loadedExpandedRowIdsKey = useMemo(() => loadedExpandedRowIds.join("\u0000"), [loadedExpandedRowIds]);

  useEffect(() => {
    if (!resultMatchesQuery || !rowDetailsLoadEnabled || !pageQueryState) {
      return;
    }

    let cancelled = false;
    const scopeKey = rowCacheScopeKey;

    loadedExpandedRowIds.forEach((rowId) => {
      const existing = rowDetailsByIdRef.current.get(rowId);
      if (existing?.scopeKey === scopeKey && existing.status !== "error") {
        return;
      }

      setRowDetailsById((current) => {
        const next = new Map(current);
        next.set(rowId, {
          status: "loading",
          detailsRow: null,
          scopeKey,
        });
        return next;
      });

      void model.provider.getRowDetails(rowId, pageQueryState).then((detailsRow) => {
        if (cancelled) {
          return;
        }

        setRowDetailsById((current) => {
          const next = new Map(current);
          next.set(rowId, {
            status: detailsRow ? "ready" : "empty",
            detailsRow,
            scopeKey,
          });
          return next;
        });
      }).catch(() => {
        if (cancelled) {
          return;
        }

        setRowDetailsById((current) => {
          const next = new Map(current);
          next.set(rowId, {
            status: "error",
            detailsRow: null,
            scopeKey,
          });
          return next;
        });
      });
    });

    return () => {
      cancelled = true;
    };
  }, [loadedExpandedRowIds, loadedExpandedRowIdsKey, model.provider, pageQueryState, resultMatchesQuery, rowCacheScopeKey, rowDetailsLoadEnabled]);

  const handleRangeChanged = useCallback((range: { startIndex: number; endIndex: number }) => {
    const currentBootstrap = bootstrapRef.current;
    const currentState = controllerStateRef.current;
    if (!currentBootstrap || !currentState) {
      return;
    }

    // react-virtuoso reports an inclusive endIndex; provider windows use an exclusive end.
    const visibleStart = Math.max(0, range.startIndex);
    const visibleEnd = Math.max(visibleStart, range.endIndex + 1);
    const currentViewport = currentState.viewport;
    if (
      currentViewport &&
      visibleStart >= currentViewport.start + VIRTUAL_QUERY_EDGE_MARGIN_ROWS &&
      visibleEnd <= currentViewport.end - VIRTUAL_QUERY_EDGE_MARGIN_ROWS
    ) {
      return;
    }

    const totalRows = Math.max(filteredRowCountRef.current, currentBootstrap.rowCount, visibleEnd);
    const nextViewport = {
      start: Math.max(0, visibleStart - VIRTUAL_QUERY_LEADING_ROWS),
      end: Math.min(totalRows, visibleEnd + VIRTUAL_QUERY_TRAILING_ROWS),
    };

    setControllerState(setTableViewport(currentBootstrap, currentState, nextViewport));
  }, []);

  const handleSelectionToggle = useCallback((id: TableRowSelectionId, rowIdx: number, shiftKey: boolean) => {
    if (!rowSelection) {
      return;
    }

    const shouldSelect = !rowSelection.selectedIds.has(id);
    const nextSelectedIds = new Set(rowSelection.selectedIds);

    // Re-resolve the semantic anchor after sorting or filtering.
    const anchorIndex = lastSelectedRowId === null ? -1 : filteredRowIds.indexOf(lastSelectedRowId);
    const currentIndex = filteredRowIds[rowIdx] === id ? rowIdx : filteredRowIds.indexOf(id);
    if (shiftKey && anchorIndex >= 0 && currentIndex >= 0) {
      const start = Math.min(anchorIndex, currentIndex);
      const end = Math.max(anchorIndex, currentIndex);
      const rangeIds = filteredRowIds.slice(start, end + 1);
      rangeIds.forEach((rangeId) => {
        if (shouldSelect) {
          nextSelectedIds.add(rangeId as TableRowSelectionId);
        } else {
          nextSelectedIds.delete(rangeId as TableRowSelectionId);
        }
      });
    } else if (shouldSelect) {
      nextSelectedIds.add(id);
    } else {
      nextSelectedIds.delete(id);
    }

    rowSelection.onSelectedIdsChange(nextSelectedIds);
    setLastSelectedRowId(id);
  }, [filteredRowIds, lastSelectedRowId, rowSelection]);

  const handleSortToggle = useCallback((columnKey: string) => {
    const currentBootstrap = bootstrapRef.current;
    const currentState = controllerStateRef.current;
    if (!currentBootstrap || !currentState) {
      return;
    }

    const nextState = toggleTableSort(currentBootstrap, currentState, columnKey);
    setControllerState(nextState);
    setSort(toSortState(nextState.sort, incomingModel));
  }, [incomingModel, setSort]);

  const handleRowDetailsToggle = useCallback((rowId: TableRowId) => {
    const controlledExpansionChange = onExpandedRowIdsChangeRef.current;
    if (controlledExpansionChange) {
      const expanded = new Set(expandedRowIdsRef.current);
      if (expanded.has(rowId)) expanded.delete(rowId);
      else expanded.add(rowId);
      controlledExpansionChange(Array.from(expanded));
      return;
    }

    const currentBootstrap = bootstrapRef.current;
    const currentState = controllerStateRef.current;
    if (!currentBootstrap || !currentState) {
      return;
    }

    const nextState = toggleTableRowExpanded(currentBootstrap, currentState, rowId);
    setControllerState(nextState);
  }, []);

  const handleColumnReorder = useCallback((sourceColumnKey: string, targetColumnKey: string) => {
    const sourceIndex = model.columnsInfo.findIndex((column) => model.getColumnKey(column) === sourceColumnKey);
    const targetIndex = model.columnsInfo.findIndex((column) => model.getColumnKey(column) === targetColumnKey);
    if (!allowColumnReorder || sourceIndex < 0 || targetIndex < 0 || sourceIndex === targetIndex || model.columnsInfo[sourceIndex].draggable === false) {
      return;
    }

    const nextColumns = [...model.columnsInfo];
    const [movedColumn] = nextColumns.splice(sourceIndex, 1);
    nextColumns.splice(targetIndex, 0, movedColumn);
    setColumns(nextColumns);
    onColumnsReorderCommitted?.(sourceColumnKey, targetColumnKey, nextColumns);
  }, [model, onColumnsReorderCommitted, setColumns, allowColumnReorder]);

  const handleColumnFilter = useCallback((key: string, value: string) => {
    const next = {...(filterValues ?? filters)};
    if (value) next[key] = value; else delete next[key];
    onFiltersChange?.(next);
  }, [filters, filterValues, onFiltersChange]);

  const handleHeaderMove = useCallback((columnKey: string, direction: number) => {
    const index = model.columnsInfo.findIndex(column => model.getColumnKey(column) === columnKey);
    const target = model.columnsInfo[index + direction];
    if (index >= 0 && target) handleColumnReorder(columnKey, model.getColumnKey(target));
  }, [model, handleColumnReorder]);

  const handleHeaderDragStart = useCallback((columnKey: string) => {
    setDraggedColumnKey(columnKey);
  }, []);

  const handleHeaderDragEnd = useCallback(() => {
    setDraggedColumnKey(null);
  }, []);

  const handleHeaderDrop = useCallback((targetColumnKey: string) => {
    if (draggedColumnKey) {
      handleColumnReorder(draggedColumnKey, targetColumnKey);
    }
    handleHeaderDragEnd();
  }, [draggedColumnKey, handleColumnReorder, handleHeaderDragEnd]);

  const visibleViewportStart = resolvedFrame?.windowStart ?? pageQueryState?.viewport?.start ?? 0;
  const eligibleForFullTable = !tableHeight && !preferVirtualized && visibleViewportStart === 0
    && filteredRowCount <= effectiveShortTableRowThreshold;
  const loadedRows = useMemo(
    () => eligibleForFullTable ? Array.from({ length: filteredRowCount }, (_, index) => loadedRowsByIndex.get(index)).filter((row): row is TablePageRow => Boolean(row)) : [],
    [eligibleForFullTable, filteredRowCount, loadedRowsByIndex],
  );
  const canRenderFullTable = eligibleForFullTable && loadedRows.length === filteredRowCount;
  const defaultHeight = tableHeight ? "100%" : DEFAULT_TABLE_MAX_HEIGHT;
  const tableWrapperStyle = useMemo(() => {
    if (!tableHeight) {
      return canRenderFullTable ? { maxHeight: DEFAULT_TABLE_MAX_HEIGHT } : undefined;
    }

    return {
      height: tableHeight,
      maxHeight: tableHeight,
    };
  }, [canRenderFullTable, tableHeight]);
  const isCheckboxOnlyIndexColumn = Boolean(rowSelection && rowSelection.showRowNumber === false && !indexCellRenderer);
  const defaultIndexColumnWidth = coarsePointer ? 38 : isCheckboxOnlyIndexColumn ? (isCompact ? 24 : 28) : (isCompact ? 32 : 36);
  const prefixWidth = (rowDetailsEnabled ? rowDetailsToggleWidth : 0) + (showIndexColumn ? indexColumnWidth ?? defaultIndexColumnWidth : 0);
  const narrowComparison = containerWidth != null && containerWidth < 480;
  const naturalColumns = useMemo(() => {
    const sample = Array.from(loadedRowsByIndex.values()).slice(0, 12);
    return visibleColumnsInfo.map((column): ColumnLayout => {
      const key = model.getColumnKey(column);
      const cell = sample.map(row => row.cells[key]).find(cell => cell && cell.view.kind !== "empty");
      const align = cellAlignment(cell, column);
      const naturalWidth = gridColumnWidth(column, column.type === "mixed" ? "start" : align);
      const baseWidth = narrowComparison && column.narrowWidth ? Math.min(naturalWidth, column.narrowWidth) : naturalWidth;
      const controls = Number(editableColumnIds.has(key)) + Number(!!onFiltersChange);
      // Header action targets must not consume the readable heading space.
      // Width is still bounded; the ordinary horizontal grid handles wider projections.
      const heading = narrowComparison && column.narrowTitle ? column.narrowTitle : column.title;
      const headerWidth = controls ? Math.min(240, 24 + Math.min(120, heading.length * 6) + controls * (coarsePointer ? 24 : 17)) : 0;
      return {column, width: Math.max(baseWidth, headerWidth), align};
    });
  }, [loadedRowsByIndex, model, visibleColumnsInfo, narrowComparison, editableColumnIds, onFiltersChange, coarsePointer]);
  // Keep a readable identity and a useful adjacent comparison; unpin rather
  // than clipping names down to an arbitrary fraction of a small container.
  const firstWidth = naturalColumns[0]?.width ?? 0;
  const adjacentWidth = naturalColumns[1]?.width ?? 0;
  const pinPrefix = !!visibleColumnsInfo[0]?.pinIdentity && (containerWidth == null || prefixWidth + firstWidth + adjacentWidth <= containerWidth);
  const columnLayout = useMemo(() => naturalColumns.map((entry, index): ColumnLayout => ({
    ...entry, stickyLeft: pinPrefix && index === 0 ? prefixWidth : undefined,
  })), [naturalColumns, pinPrefix, prefixWidth]);
  const minimumTableWidth = prefixWidth + columnLayout.reduce((sum, entry) => sum + entry.width, 0);
  const totalColumnCount = (rowDetailsEnabled ? 1 : 0)
    + (showIndexColumn ? 1 : 0)
    + visibleColumnsInfo.length;

  const anyMatchingSelected = matchingSelectionIds?.some(id => rowSelection?.selectedIds.has(id)) ?? false;
  const allMatchingSelected = !!matchingSelectionIds?.length && matchingSelectionIds.every(id => rowSelection?.selectedIds.has(id));
  const toggleMatching = useCallback(() => {
    if (!rowSelection || !matchingSelectionIds?.length) return;
    const next = new Set(rowSelection.selectedIds);
    matchingSelectionIds.forEach(id => allMatchingSelected ? next.delete(id) : next.add(id));
    rowSelection.onSelectedIdsChange(next);
  }, [rowSelection, matchingSelectionIds, allMatchingSelected]);
  const matchingLabel = `${allMatchingSelected ? "Deselect" : "Select"} ${matchingSelectionIds?.length ?? 0} matching`;
  const renderHeader = useCallback(() => (
    <tr>
      {rowDetailsEnabled ? (
        <th
          style={{ width: rowDetailsToggleWidth, ...(pinPrefix ? {left: 0} : {}) }}
          className={cn("border-b border-border bg-muted text-left font-medium text-foreground", pinPrefix && "sticky z-20", isCompact ? "px-0.5 py-0.5 text-[11px]" : "px-1 py-1 text-xs")}
        >
          <span className="sr-only">Details</span>
        </th>
      ) : null}
      {showIndexColumn ? (
        <th
          style={{ width: indexColumnWidth ?? defaultIndexColumnWidth, ...(pinPrefix ? {left: rowDetailsEnabled ? rowDetailsToggleWidth : 0} : {}) }}
          className={cn("border-b border-border bg-muted text-left font-medium text-foreground", pinPrefix && "sticky z-20", isCompact ? "px-1 py-0.5 text-[11px]" : "px-2 py-1 text-xs", isCheckboxOnlyIndexColumn ? "px-0" : undefined)}
        >
          {isCheckboxOnlyIndexColumn && matchingSelectionIds != null ? <button type="button" aria-label={matchingLabel} title={matchingLabel} aria-pressed={allMatchingSelected ? true : anyMatchingSelected ? "mixed" : false} disabled={!matchingSelectionIds.length}
            className="flex w-full items-center justify-center rounded-sm hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-40 [@media(pointer:coarse)]:min-h-8" onClick={toggleMatching}>
            <span className={cn("flex size-4 items-center justify-center rounded-sm border border-input", anyMatchingSelected && "border-primary bg-primary text-primary-foreground", "[@media(pointer:coarse)]:size-5")}>{allMatchingSelected ? <Check size={13} /> : anyMatchingSelected ? <Minus size={13} /> : null}</span>
          </button> : isCheckboxOnlyIndexColumn ? "" : "#"}
        </th>
      ) : null}
      {columnLayout.map(({column, width, align, stickyLeft}) => {
        const columnKey = model.getColumnKey(column);
        const sorts = getSortItems(resolvedFrame?.sort);
        const priority = sorts.findIndex(item => item.key === columnKey);
        const sortIndicator = priority < 0 ? "" : (sorts[priority].dir === "asc" ? "↑" : "↓") + (sorts.length > 1 ? priority + 1 : "");
        return (
          <TableHeaderColumnCell
            key={columnKey}
            column={column}
            columnKey={columnKey}
            isCompact={isCompact}
            isDragged={draggedColumnKey === columnKey}
            width={width}
            align={align}
            stickyLeft={stickyLeft}
            sortIndicator={sortIndicator}
            narrow={narrowComparison}
            onHeaderDragStart={handleHeaderDragStart}
            onHeaderDragEnd={handleHeaderDragEnd}
            onHeaderDrop={handleHeaderDrop}
            onSortToggle={handleSortToggle}
            onEditColumn={editableColumnIds.has(columnKey) ? setEditedColumnId : undefined}
            onMoveColumn={allowColumnReorder && column.draggable !== false ? handleHeaderMove : undefined}
            allowColumnReorder={allowColumnReorder}
            filterValue={filterValues?.[columnKey] ?? filters?.[columnKey]}
            onColumnFilter={onFiltersChange ? handleColumnFilter : undefined}
          />
        );
      })}
    </tr>
  ), [editableColumnIds, allowColumnReorder, filters, filterValues, onFiltersChange, handleColumnFilter, narrowComparison, matchingSelectionIds, matchingLabel, anyMatchingSelected, allMatchingSelected, toggleMatching, resolvedFrame?.sort, defaultIndexColumnWidth, draggedColumnKey, handleHeaderDragEnd, handleHeaderDragStart, handleHeaderDrop, handleHeaderMove, handleSortToggle, columnLayout, indexColumnWidth, isCheckboxOnlyIndexColumn, isCompact, pinPrefix, model, rowDetailsEnabled, rowDetailsToggleWidth, showIndexColumn]);

  const renderRowCells = useCallback((absoluteIndex: number, providedRow?: TablePageRow) => {
    const row = providedRow ?? loadedRowsByIndex.get(absoluteIndex);
    if (!row) {
      return (
        <td className={cn("border-b border-border text-muted-foreground", isCompact ? "h-6 px-1 py-0.5 text-[11px]" : "h-7 px-2 py-1 text-xs")} colSpan={totalColumnCount}>
          Loading...
        </td>
      );
    }

    return (
      <TableDataRowCells
        absoluteIndex={absoluteIndex}
        row={row}
        model={model}
        searchSet={searchSet}
        rowSelection={rowSelection}
        rowClassName={rowClassName}
        rowDetailsEnabled={rowDetailsEnabled}
        rowDetailsToggleWidth={rowDetailsToggleWidth}
        expanded={expandedRowIdSet.has(row.id)}
        isCompact={isCompact}
        showIndexColumn={showIndexColumn}
        isCheckboxOnlyIndexColumn={isCheckboxOnlyIndexColumn}
        indexCellRenderer={indexCellRenderer}
        indexColumnWidth={indexColumnWidth}
        defaultIndexColumnWidth={defaultIndexColumnWidth}
        columnLayout={columnLayout}
        pinPrefix={pinPrefix}
        onRowDetailsToggle={handleRowDetailsToggle}
        onSelectionToggle={handleSelectionToggle}
      />
    );
  }, [defaultIndexColumnWidth, expandedRowIdSet, handleRowDetailsToggle, handleSelectionToggle, columnLayout, indexCellRenderer, indexColumnWidth, isCheckboxOnlyIndexColumn, isCompact, pinPrefix, loadedRowsByIndex, model, rowClassName, rowDetailsEnabled, rowDetailsToggleWidth, rowSelection, searchSet, showIndexColumn, totalColumnCount]);

  const getRowContainerClass = useCallback((absoluteIndex: number, providedRow?: TablePageRow) => {
    const row = providedRow ?? loadedRowsByIndex.get(absoluteIndex);
    if (!row) {
      return undefined;
    }

    const rawRow = model.getRawRowById(row.id) ?? [];
    return rowContainerClassName?.(rawRow, absoluteIndex);
  }, [loadedRowsByIndex, model, rowContainerClassName]);

  const getRowContainerStyle = useCallback((absoluteIndex: number, providedRow?: TablePageRow) => {
    const row = providedRow ?? loadedRowsByIndex.get(absoluteIndex);
    if (!row) {
      return undefined;
    }

    const rawRow = model.getRawRowById(row.id) ?? [];
    return rowContainerStyle?.(rawRow, absoluteIndex);
  }, [loadedRowsByIndex, model, rowContainerStyle]);

  const getRowContainerProps = useCallback((absoluteIndex: number, providedRow?: TablePageRow) => {
    const row = providedRow ?? loadedRowsByIndex.get(absoluteIndex);
    if (!row) {
      return undefined;
    }

    const rawRow = model.getRawRowById(row.id) ?? [];
    return rowContainerProps?.(rawRow, absoluteIndex);
  }, [loadedRowsByIndex, model, rowContainerProps]);

  const renderExpandedRow = useCallback((row: TablePageRow, absoluteIndex: number) => {
    if (!rowDetailsEnabled || !renderRowDetails || !expandedRowIdSet.has(row.id)) {
      return null;
    }

    const rawRow = model.getRawRowById(row.id) ?? [];
    const sourceRowIndex = model.getSourceRowIndex(row.id) ?? absoluteIndex;
    const detailsEntry = rowDetailsById.get(row.id);
    const details = !rowDetailsLoadEnabled
      ? { status: "ready" as const, detailsRow: null }
      : detailsEntry?.scopeKey === rowCacheScopeKey
      ? { status: detailsEntry.status, detailsRow: detailsEntry.detailsRow }
      : { status: "loading" as const, detailsRow: null };

    return (
      <tr key={`${row.id}-details`} className="bg-muted/15">
        <td className={cn("border-b border-border", isCompact ? "px-2 py-1.5" : "px-3 py-3")} colSpan={totalColumnCount}>
          {renderRowDetails({
            row,
            rowIndex: absoluteIndex,
            rawRow,
            sourceRowIndex,
            details,
            visibleColumnsInfo,
            model,
          })}
        </td>
      </tr>
    );
  }, [expandedRowIdSet, isCompact, model, renderRowDetails, rowDetailsById, rowDetailsEnabled, rowDetailsLoadEnabled, rowCacheScopeKey, totalColumnCount, visibleColumnsInfo]);

  const fixedItemHeight = !rowDetailsEnabled || (expandedRowIds.length === 0 && (virtualizationTuning?.useFixedRowHeightWhenCollapsed ?? true))
    ? rowHeight
    : undefined;
  const defaultItemHeight = virtualizationTuning?.defaultItemHeight ?? (expandedRowIds.length === 0
    ? rowHeight
    : (virtualizationTuning?.expandedDefaultItemHeight ?? rowHeight * 3));

  const renderVirtualExpandedRow = hasExpandedRows ? renderExpandedRow : undefined;
  virtualRowRuntimeRef.current = {
    loadedRowsByIndex,
    getRowContainerClass,
    getRowContainerStyle,
    getRowContainerProps,
    renderExpandedRow: renderVirtualExpandedRow,
    isCompact,
    rowHeight,
  };
  const virtualComponents = useMemo(() => ({
    ...VIRTUOSO_COMPONENTS,
    TableRow: React.forwardRef<HTMLTableRowElement, React.HTMLAttributes<HTMLTableRowElement>>(function VirtualizedTableRow(
      { className, style, ...props },
      ref,
    ) {
      const runtime = virtualRowRuntimeRef.current;
      const rawIndex = Number((props as { "data-index"?: number | string; "data-item-index"?: number | string })["data-index"]
        ?? (props as { "data-item-index"?: number | string })["data-item-index"]);
      const absoluteIndex = Number.isFinite(rawIndex) ? rawIndex : -1;
      const row = runtime && absoluteIndex >= 0 ? runtime.loadedRowsByIndex.get(absoluteIndex) : undefined;
      const containerProps = runtime && absoluteIndex >= 0 ? runtime.getRowContainerProps(absoluteIndex, row) : undefined;
      const containerStyle = runtime && absoluteIndex >= 0 ? runtime.getRowContainerStyle(absoluteIndex, row) : undefined;
      const containerClass = runtime && absoluteIndex >= 0 ? runtime.getRowContainerClass(absoluteIndex, row) : undefined;
      const compact = runtime?.isCompact ?? false;
      const height = runtime?.rowHeight ?? DEFAULT_ROW_HEIGHT;

      return (
        <>
          <tr
            {...props}
            {...containerProps}
            ref={ref}
            className={cn(compact ? "h-6" : "h-7", className, containerClass)}
            style={{ ...style, height, ...containerStyle }}
          />
          {row && runtime?.renderExpandedRow ? runtime.renderExpandedRow(row, absoluteIndex) : null}
        </>
      );
    }),
  }), []);

  // Expanded details can change independently of a cached row tuple (e.g. pinning a Blitz declaration).
  // Refresh mounted virtual rows without changing their identity or remounting the table.
  const renderVirtualRowCells = useCallback((absoluteIndex: number) => renderRowCells(absoluteIndex), [renderRowCells, renderVirtualExpandedRow]);

  const hasLoadError = bootstrapStatus === "error" || queryStatus === "error";
  const canShowPreservedRows = resolvedFrame != null && (canPreserveProviderFrame || resolvedFrame.model.provider === incomingModel.provider);
  const isInitialLoading = !hasLoadError && !canShowPreservedRows && (!bootstrap || !pageQueryState || bootstrapStatus !== "ready" || !resultMatchesQuery);

  const hasRows = filteredRowCount > 0;
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => setContainerWidth(entry.contentRect.width));
    observer.observe(root);
    return () => observer.disconnect();
  }, [isInitialLoading, hasLoadError, hasRows]);

  if (isInitialLoading) {
    return (
      <div ref={rootRef} className="flex min-h-32 items-center justify-center rounded-md border border-border bg-background" style={tableWrapperStyle}>
        <div className="text-sm text-muted-foreground">Loading table data...</div>
      </div>
    );
  }

  if (hasLoadError) {
    return (
      <div ref={rootRef} className="flex min-h-32 items-center justify-center rounded-md border border-border bg-background text-sm text-destructive" style={tableWrapperStyle}>
        Failed to load table data.
      </div>
    );
  }

  if (filteredRowCount === 0 && !onFiltersChange) {
    return (
      <div ref={rootRef} className="flex min-h-32 items-center justify-center rounded-md border border-border bg-background text-xl text-foreground" style={tableWrapperStyle}>
        No data to display
      </div>
    );
  }

  // A definite preferred width lets shrink-to-fit ancestors size this contained
  // grid. max-w-full caps it to the available space for scrolling.
  return (
    <div
      ref={rootRef}
      className={cn(
        "@container/table min-h-0 min-w-0 max-w-full rounded-md border border-border bg-background",
        canRenderFullTable ? "overflow-auto" : "overflow-hidden",
        tableHeight ? "h-full" : undefined,
      )}
      style={{...tableWrapperStyle, width: minimumTableWidth + 2, "--grid-min-width": minimumTableWidth + "px"} as CSSProperties & {"--grid-min-width": string}}
      tabIndex={canRenderFullTable ? 0 : undefined}
      aria-label={canRenderFullTable ? "Table scroll area" : undefined}
    >
      {editedColumnId && columnCustomization && <Suspense fallback={null}><LazyTableColumnEditDialog customization={columnCustomization} columnId={editedColumnId} onClose={() => setEditedColumnId(null)} /></Suspense>}
      {filteredRowCount === 0 ? <VirtuosoTable><thead>{renderHeader()}</thead><tbody><tr><td colSpan={columnLayout.length + (showIndexColumn ? 1 : 0)} className="p-4 text-center text-sm text-muted-foreground">No data to display</td></tr></tbody></VirtuosoTable> : canRenderFullTable ? (
        <VirtuosoTable>
          <thead className="sticky top-0 z-10 bg-background">{renderHeader()}</thead>
          <tbody>
            {loadedRows.map((row, rowIndex) => (
              <React.Fragment key={row.id}>
                <tr {...getRowContainerProps(rowIndex, row)} className={getRowContainerClass(rowIndex, row)} style={{height: rowHeight, ...getRowContainerStyle(rowIndex, row)}}>{renderRowCells(rowIndex, row)}</tr>
                {renderExpandedRow(row, rowIndex)}
              </React.Fragment>
            ))}
          </tbody>
        </VirtuosoTable>
      ) : (
        <TableVirtuoso
          scrollerRef={setVirtualScroller}
          style={{ height: defaultHeight }}
          totalCount={filteredRowCount}
          fixedItemHeight={fixedItemHeight}
          defaultItemHeight={defaultItemHeight}
          overscan={virtualizationOverscan}
          increaseViewportBy={virtualizationIncreaseViewportBy}
          fixedHeaderContent={renderHeader}
          rangeChanged={handleRangeChanged}
          itemContent={renderVirtualRowCells}
          components={virtualComponents}
        />
      )}
    </div>
  );
}
