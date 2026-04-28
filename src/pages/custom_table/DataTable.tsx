import React, { type CSSProperties, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { TableVirtuoso } from "react-virtuoso";

import { useDialog } from "@/components/layout/DialogContext";
import SanitizedHtml from "@/components/ui/SanitizedHtml";
import { CopyToClipboardTextArea } from "@/components/ui/copytoclipboard";
import { WINDOW_DYNAMIC_VIRTUOSO_OVERSCAN, WINDOW_DYNAMIC_VIRTUOSO_VIEWPORT } from "@/components/ui/virtuosoTuning";
import type { JSONValue } from "@/lib/internaltypes";
import { cn } from "@/lib/utils";

import SelectionCellButton from "./actions/SelectionCellButton";
import {
  initializeTableController,
  reconcileTableController,
  setTableViewport,
  toggleTableRowExpanded,
  toggleTableSort,
} from "./grid/controller";
import { serializeTableDataQueryState } from "./grid/queryState";
import type {
  TableBootstrapResult,
  TableCellModel,
  TableControllerState,
  TableDataProvider,
  TablePageRow,
  TableQueryState,
  TableRowId,
  TableSort,
} from "./grid/types";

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
  hideOnMobile?: boolean;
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
  isHtml?: boolean;
  isEnum?: boolean;
  options?: string[];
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
  hideOnMobile?: boolean;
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
  hiddenColumnsInfo: ConfigColumns[];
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
  <table {...props} className={cn("w-full table-fixed border-collapse", className)} />
);

const VirtuosoScroller = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(function VirtuosoScroller(
  { className, ...props },
  ref,
) {
  return <div {...props} ref={ref} className={cn("h-full overflow-auto", className)} />;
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
}): TableQueryState | null {
  const { bootstrap, controllerState, selectedRowIds } = options;
  if (!bootstrap || !controllerState) {
    return null;
  }

  return {
    sort: controllerState.sort,
    filters: controllerState.filters,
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

function TableTextCell({
  text,
  inspectText,
}: {
  text: string;
  inspectText?: string;
}) {
  const { showDialog } = useDialog();
  const resolvedInspectText = inspectText ?? text;

  const handleInspect = useCallback(() => {
    showDialog("Cell value", <CopyToClipboardTextArea text={resolvedInspectText} className="max-w-full" />);
  }, [resolvedInspectText, showDialog]);

  return (
    <button
      type="button"
      className="block w-full overflow-hidden text-ellipsis whitespace-nowrap text-left hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
      title={`${resolvedInspectText}\nClick to inspect or copy.`}
      onClick={handleInspect}
    >
      {text}
    </button>
  );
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
  sortIndicator,
  onHeaderDragStart,
  onHeaderDragEnd,
  onHeaderDrop,
  onSortToggle,
}: {
  column: ConfigColumns;
  columnKey: string;
  isCompact: boolean;
  isDragged: boolean;
  sortIndicator: string;
  onHeaderDragStart: (columnKey: string) => void;
  onHeaderDragEnd: () => void;
  onHeaderDrop: (targetColumnKey: string) => void;
  onSortToggle: (columnKey: string) => void;
}) {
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
  const handleSortClick = useCallback(() => {
    onSortToggle(columnKey);
  }, [columnKey, onSortToggle]);

  return (
    <th
      draggable={column.draggable !== false}
      onDragStart={handleDragStart}
      onDragEnd={onHeaderDragEnd}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
      className={cn(
        "border-b border-border bg-muted text-left font-medium text-foreground",
        isCompact ? "px-1 py-0.5 text-[11px]" : "px-2 py-1 text-xs",
        column.headerCellClassName,
        isDragged ? "opacity-60" : undefined,
      )}
      style={column.width ? { width: column.width } : undefined}
    >
      <button
        type="button"
        title={column.headerTitle}
        className={cn("flex w-full items-center justify-between text-left", isCompact ? "gap-1" : "gap-2")}
        onClick={handleSortClick}
        disabled={column.sortable === false}
      >
        <span className="truncate">{column.title}</span>
        <span className={cn("shrink-0 text-muted-foreground", isCompact ? "text-[9px]" : "text-[10px]")}>{sortIndicator}</span>
      </button>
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
      className={cn("flex items-center justify-center rounded border border-border bg-background font-semibold text-muted-foreground transition hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring", compact ? "h-4 w-4 text-[9px]" : "h-5 w-5 text-[10px]")}
      aria-expanded={expanded}
      aria-label={`${expanded ? "Hide" : "Show"} details for ${rowId}`}
      onClick={handleClick}
    >
      {expanded ? "-" : "+"}
    </button>
  );
}

function toRequestedSort(sort: OrderIdx | OrderIdx[] | undefined, model: TableRenderModel): TableSort | null {
  const firstSort = Array.isArray(sort) ? sort[0] : sort;
  if (!firstSort) {
    return null;
  }

  const column = model.columnsInfo.find((entry) => entry.index === firstSort.idx) ?? model.columnsInfo[firstSort.idx];
  if (!column) {
    return null;
  }

  return {
    key: model.getColumnKey(column),
    dir: firstSort.dir,
  };
}

function toSortState(sort: TableSort | null, model: TableRenderModel): OrderIdx | undefined {
  if (!sort) {
    return undefined;
  }

  const column = model.getColumnByKey(sort.key);
  if (!column) {
    return undefined;
  }

  return {
    idx: column.index,
    dir: sort.dir,
  };
}

function getVisibleColumnsInfo(columnsInfo: ConfigColumns[], isMobile: boolean): {
  visibleColumnsInfo: ConfigColumns[];
  hiddenColumnsInfo: ConfigColumns[];
} {
  if (!isMobile) {
    return {
      visibleColumnsInfo: columnsInfo,
      hiddenColumnsInfo: [],
    };
  }

  const explicitVisible = columnsInfo.filter((column) => column.hideOnMobile !== true);
  if (explicitVisible.length > 0) {
    return {
      visibleColumnsInfo: explicitVisible,
      hiddenColumnsInfo: columnsInfo.filter((column) => column.hideOnMobile === true),
    };
  }

  const hardLimit = 4;
  return {
    visibleColumnsInfo: columnsInfo.slice(0, hardLimit),
    hiddenColumnsInfo: columnsInfo.slice(hardLimit),
  };
}

function renderCellModel(cell: TableCellModel, model: TableRenderModel): ReactNode {
  const inspectText = cell.inspectText ?? cell.copyText ?? cell.exportText ?? "";

  switch (cell.view.kind) {
    case "empty":
      return <span className="text-muted-foreground">-</span>;
    case "text":
      return <TableTextCell text={cell.view.text} inspectText={inspectText} />;
    case "number":
    case "money":
    case "date":
    case "badge":
    case "link":
    case "action":
      return <TableTextCell text={cell.view.text} inspectText={inspectText} />;
    case "boolean":
      return <TableTextCell text={cell.view.value ? (cell.view.trueLabel ?? "True") : (cell.view.falseLabel ?? "False")} inspectText={inspectText} />;
    case "html":
      return <SanitizedHtml value={cell.view.html} />;
    case "stack":
      return (
        <div className="flex flex-wrap gap-1">
          {cell.view.items.map((item, index) => <React.Fragment key={index}>{renderCellModel({ view: item }, model)}</React.Fragment>)}
        </div>
      );
    case "custom": {
      const rendered = model.renderCustomCell(cell.view.rendererKey, cell.view.props);
      if (rendered) {
        return rendered;
      }
      return <TableTextCell text={inspectText} />;
    }
  }
}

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
  visibleColumnsInfo: ConfigColumns[];
  hiddenColumnsInfo: ConfigColumns[];
  isMobile: boolean;
  renderMoreCell: (row: TablePageRow) => ReactNode;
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
  visibleColumnsInfo,
  hiddenColumnsInfo,
  isMobile,
  renderMoreCell,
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

  return (
    <>
      {rowDetailsEnabled ? (
        <td className={cn("border-b border-border align-top", isCompact ? "px-0.5 py-0.5 text-[11px]" : "px-1 py-1 text-xs", currentRowClassName)} style={{ width: rowDetailsToggleWidth }}>
          <RowDetailsToggleButton rowId={row.id} expanded={expanded} compact={isCompact} onToggle={onRowDetailsToggle} />
        </td>
      ) : null}
      {showIndexColumn ? (
        <td
          className={cn("border-b border-border align-top", isCompact ? "px-1 py-0.5 text-[11px]" : "px-2 py-1 text-xs", currentRowClassName, isCheckboxOnlyIndexColumn ? "px-0" : undefined)}
          style={{ width: indexColumnWidth ?? defaultIndexColumnWidth }}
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
      {visibleColumnsInfo.map((column) => {
        const columnKey = model.getColumnKey(column);
        const cell = row.cells[columnKey];
        return (
          <td
            key={`${row.id}-${columnKey}`}
            className={cn("border-b border-border align-top", isCompact ? "px-1 py-0.5 text-[11px]" : "px-2 py-1 text-xs", currentRowClassName, column.cellClassName)}
            style={column.width ? { width: column.width } : undefined}
          >
            {cell ? renderCellModel(cell, model) : <span className="text-muted-foreground">-</span>}
          </td>
        );
      })}
      {isMobile && hiddenColumnsInfo.length > 0 ? (
        <td className={cn("border-b border-border align-top", isCompact ? "px-1 py-0.5 text-[11px]" : "px-2 py-1 text-xs", currentRowClassName)}>{renderMoreCell(row)}</td>
      ) : null}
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
    && previous.visibleColumnsInfo === next.visibleColumnsInfo
    && previous.hiddenColumnsInfo === next.hiddenColumnsInfo
    && previous.isMobile === next.isMobile
    && previous.renderMoreCell === next.renderMoreCell
    && previous.onRowDetailsToggle === next.onRowDetailsToggle
    && previous.onSelectionToggle === next.onSelectionToggle;
}

export function DataTable({
  table,
  model,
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
  onSnapshotChange,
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
  onSnapshotChange?: (snapshot: DataTableStateSnapshot) => void;
}) {
  const [viewportWidth, setViewportWidth] = useState<number>(() => typeof window === "undefined" ? 1024 : window.innerWidth);
  const [bootstrap, setBootstrap] = useState<TableBootstrapResult | null>(null);
  const [controllerState, setControllerState] = useState<TableControllerState | null>(null);
  const [loadedRowsByIndex, setLoadedRowsByIndex] = useState<Map<number, TablePageRow>>(() => new Map());
  const [filteredRowCount, setFilteredRowCount] = useState(0);
  const [filteredRowIds, setFilteredRowIds] = useState<TableRowId[]>([]);
  const [bootstrapStatus, setBootstrapStatus] = useState<AsyncStatus>("idle");
  const [queryStatus, setQueryStatus] = useState<AsyncStatus>("idle");
  const [hasResolvedQuery, setHasResolvedQuery] = useState(false);
  const [draggedColumnKey, setDraggedColumnKey] = useState<string | null>(null);
  const [lastSelectedRowIdx, setLastSelectedRowIdx] = useState<number | null>(null);
  const [rowDetailsById, setRowDetailsById] = useState<Map<TableRowId, LoadedRowDetailsEntry>>(() => new Map());
  const requestedSort = useMemo(() => toRequestedSort(sort, model), [model, sort]);
  const selectedRowIds = useMemo(() => rowSelection ? Array.from(rowSelection.selectedIds) as TableRowId[] : undefined, [rowSelection]);
  const isMobile = viewportWidth < 768;
  const isCompact = density === "compact";
  const rowHeight = isCompact ? COMPACT_ROW_HEIGHT : DEFAULT_ROW_HEIGHT;
  const rowDetailsToggleWidth = isCompact ? COMPACT_ROW_DETAILS_TOGGLE_WIDTH : DEFAULT_ROW_DETAILS_TOGGLE_WIDTH;
  const shortTableRowThresholdValue = shortTableRowThreshold ?? SHORT_TABLE_ROW_THRESHOLD;
  const effectiveShortTableRowThreshold = Number.isFinite(shortTableRowThresholdValue)
    ? Math.max(0, Math.trunc(shortTableRowThresholdValue))
    : SHORT_TABLE_ROW_THRESHOLD;
  const rowDetailsEnabled = Boolean(renderRowDetails);
  const rowDetailsLoadEnabled = rowDetailsEnabled && rowDetailsMode === "provider";
  const virtualizationOverscan = virtualizationTuning?.overscan ?? WINDOW_DYNAMIC_VIRTUOSO_OVERSCAN;
  const virtualizationIncreaseViewportBy = virtualizationTuning?.increaseViewportBy ?? WINDOW_DYNAMIC_VIRTUOSO_VIEWPORT;
  const { visibleColumnsInfo, hiddenColumnsInfo } = useMemo(() => getVisibleColumnsInfo(model.columnsInfo, isMobile), [isMobile, model.columnsInfo]);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const modelRef = useRef(model);
  const bootstrapRef = useRef<TableBootstrapResult | null>(null);
  const controllerStateRef = useRef<TableControllerState | null>(null);
  const pageQueryStateRef = useRef<TableQueryState | null>(null);
  const filteredRowCountRef = useRef(0);
  const rowDetailsByIdRef = useRef<Map<TableRowId, LoadedRowDetailsEntry>>(new Map());
  const loadedRawRowByIdRef = useRef<Map<TableRowId, JSONValue[]>>(new Map());
  const hasResolvedQueryRef = useRef(false);
  const lastRenderedRowsRef = useRef<readonly JSONValue[][]>([]);
  const lastVisibleSelectableRowIdsRef = useRef<readonly TableRowSelectionId[]>([]);
  const expandedRowIdsRef = useRef<readonly TableRowId[]>(EMPTY_EXPANDED_ROW_IDS);
  const onExpandedRowIdsChangeRef = useRef(onExpandedRowIdsChange);
  const virtualRowRuntimeRef = useRef<VirtualRowRuntime | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") {
      return undefined;
    }

    const onResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    modelRef.current = model;
  }, [model]);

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
    hasResolvedQueryRef.current = hasResolvedQuery;
  }, [hasResolvedQuery]);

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
    if (preserveRowsDuringModelUpdates && hasResolvedQueryRef.current) {
      setQueryStatus("loading");
      return;
    }

    setHasResolvedQuery(false);
    setQueryStatus("idle");
    setFilteredRowCount(0);
    setFilteredRowIds([]);
    loadedRawRowByIdRef.current = new Map();
    setLoadedRowsByIndex(new Map());
  }, [model.provider, preserveRowsDuringModelUpdates]);

  useEffect(() => {
    let cancelled = false;
    setBootstrapStatus("loading");
    void model.provider.bootstrap().then((nextBootstrap) => {
      if (cancelled) {
        return;
      }

      setBootstrap(nextBootstrap);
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
  }, [model.provider, requestedSort]);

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

  const pageQueryControllerState = controllerState;

  const pageQueryState = useMemo<TableQueryState | null>(() => createTableQueryState({
    bootstrap,
    controllerState: pageQueryControllerState,
  }), [bootstrap, pageQueryControllerState]);
  const snapshotQueryState = useMemo<TableQueryState | null>(() => createTableQueryState({
    bootstrap,
    controllerState,
    selectedRowIds,
  }), [bootstrap, controllerState, selectedRowIds]);
  const pageQueryStateKey = useMemo(() => createTablePageQueryKey(pageQueryState), [pageQueryState]);
  const rowCacheScopeKey = useMemo(() => createTableRowCacheScopeKey(pageQueryState), [pageQueryState]);

  useEffect(() => {
    loadedRawRowByIdRef.current = new Map();
    setLoadedRowsByIndex(new Map());
  }, [rowCacheScopeKey]);

  useEffect(() => {
    if (rowDetailsLoadEnabled) {
      setRowDetailsById(new Map());
      return;
    }

    if (rowDetailsByIdRef.current.size > 0) {
      setRowDetailsById(new Map());
    }
  }, [rowCacheScopeKey, rowDetailsLoadEnabled]);

  useEffect(() => {
    pageQueryStateRef.current = pageQueryState;
  }, [pageQueryState]);

  useEffect(() => {
    const currentPageQueryState = pageQueryStateRef.current;
    if (!currentPageQueryState) {
      return;
    }

    let cancelled = false;
    setQueryStatus("loading");
    void model.provider.query(currentPageQueryState).then((result) => {
      if (cancelled) {
        return;
      }

      setFilteredRowCount(result.filteredRowCount);
      setFilteredRowIds((current) => {
        if (!result.filteredRowIds) {
          return current;
        }

        return areSelectionIdsEqual(current, result.filteredRowIds) ? current : result.filteredRowIds;
      });
      setLoadedRowsByIndex((current) => {
        const viewportStart = currentPageQueryState.viewport?.start ?? 0;
        let changed = false;
        const next = new Map(current);
        const nextRawRowsById = new Map(loadedRawRowByIdRef.current);

        result.rows.forEach((row, index) => {
          const absoluteIndex = viewportStart + index;
          const existing = next.get(absoluteIndex);
          const rawRow = modelRef.current.getRawRowById(row.id);
          if (existing?.id === row.id && rawRow && nextRawRowsById.get(row.id) === rawRow) {
            return;
          }

          if (existing !== row) {
            next.set(absoluteIndex, row);
            if (rawRow) {
              nextRawRowsById.set(row.id, rawRow);
            }
            changed = true;
          }
        });

        if (changed) {
          loadedRawRowByIdRef.current = nextRawRowsById;
        }

        return changed ? next : current;
      });
      setHasResolvedQuery(true);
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
  }, [model.provider, pageQueryStateKey]);

  useEffect(() => {
    const currentPageQueryState = pageQueryStateRef.current;
    if (!currentPageQueryState || (!rowSelection?.onVisibleIdsChange && !onRowsRendered && !onSnapshotChange)) {
      return;
    }

    if (queryStatus !== "ready") {
      return;
    }

    if (filteredRowIds.length > 0 || filteredRowCount === 0) {
      return;
    }

    let cancelled = false;
    void model.provider.getFilteredRowIds(currentPageQueryState).then((ids) => {
      if (cancelled) {
        return;
      }

      setFilteredRowIds((current) => areSelectionIdsEqual(current, ids) ? current : ids);
    });

    return () => {
      cancelled = true;
    };
  }, [filteredRowCount, filteredRowIds.length, model.provider, onRowsRendered, onSnapshotChange, pageQueryStateKey, queryStatus, rowSelection?.onVisibleIdsChange]);

  useEffect(() => {
    if (!onRowsRendered) {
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
  }, [filteredRowIds, model, onRowsRendered]);

  useEffect(() => {
    if (!rowSelection?.onVisibleIdsChange) {
      return;
    }

    const visibleSelectableRowIds = filteredRowIds.filter((id): id is TableRowSelectionId => id !== null && id !== undefined);
    if (areSelectionIdsEqual(lastVisibleSelectableRowIdsRef.current, visibleSelectableRowIds)) {
      return;
    }

    lastVisibleSelectableRowIdsRef.current = visibleSelectableRowIds;
    rowSelection.onVisibleIdsChange(visibleSelectableRowIds);
  }, [filteredRowIds, rowSelection]);

  useEffect(() => {
    if (!snapshotQueryState || !onSnapshotChange) {
      return;
    }

    onSnapshotChange({
      provider: model.provider,
      queryState: snapshotQueryState,
      filteredRowIds,
    });
  }, [filteredRowIds, model.provider, onSnapshotChange, snapshotQueryState]);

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
    if (!rowDetailsLoadEnabled || !pageQueryState) {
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
  }, [loadedExpandedRowIds, loadedExpandedRowIdsKey, model.provider, pageQueryState, rowCacheScopeKey, rowDetailsLoadEnabled]);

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

    if (shiftKey && lastSelectedRowIdx !== null && filteredRowIds.length > 0) {
      const start = Math.max(0, Math.min(lastSelectedRowIdx, rowIdx));
      const end = Math.min(filteredRowIds.length - 1, Math.max(lastSelectedRowIdx, rowIdx));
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
    setLastSelectedRowIdx(rowIdx);
  }, [filteredRowIds, lastSelectedRowIdx, rowSelection]);

  const handleSortToggle = useCallback((columnKey: string) => {
    const currentBootstrap = bootstrapRef.current;
    const currentState = controllerStateRef.current;
    if (!currentBootstrap || !currentState) {
      return;
    }

    const nextState = toggleTableSort(currentBootstrap, currentState, columnKey);
    setControllerState(nextState);
    setSort(toSortState(nextState.sort, model));
  }, [model, setSort]);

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
    if (sourceIndex < 0 || targetIndex < 0 || sourceIndex === targetIndex) {
      return;
    }

    const nextColumns = [...model.columnsInfo];
    const [movedColumn] = nextColumns.splice(sourceIndex, 1);
    const adjustedTargetIndex = sourceIndex < targetIndex ? targetIndex - 1 : targetIndex;
    nextColumns.splice(adjustedTargetIndex, 0, movedColumn);
    setColumns(nextColumns);
    onColumnsReorderCommitted?.(sourceColumnKey, targetColumnKey, nextColumns);
  }, [model, onColumnsReorderCommitted, setColumns]);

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

  const visibleViewportStart = pageQueryState?.viewport?.start ?? 0;
  const loadedRows = useMemo(
    () => Array.from({ length: filteredRowCount }, (_, index) => loadedRowsByIndex.get(index)).filter((row): row is TablePageRow => Boolean(row)),
    [filteredRowCount, loadedRowsByIndex],
  );
  const canRenderFullTable = !tableHeight
    && !preferVirtualized
    && visibleViewportStart === 0
    && filteredRowCount <= effectiveShortTableRowThreshold
    && loadedRows.length === filteredRowCount;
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
  const defaultIndexColumnWidth = isCheckboxOnlyIndexColumn ? (isCompact ? 24 : 28) : (isCompact ? 32 : 36);
  const totalColumnCount = (rowDetailsEnabled ? 1 : 0)
    + (showIndexColumn ? 1 : 0)
    + visibleColumnsInfo.length
    + (isMobile && hiddenColumnsInfo.length > 0 ? 1 : 0);

  const renderMoreCell = useCallback((row: TablePageRow) => {
    if (hiddenColumnsInfo.length === 0) {
      return null;
    }

    return (
      <details className="text-[10px]">
        <summary className="cursor-pointer select-none">More</summary>
        <div className="mt-1 max-h-36 overflow-auto rounded border border-border bg-background p-1">
          {hiddenColumnsInfo.map((hiddenColumn) => {
            const cell = row.cells[model.getColumnKey(hiddenColumn)];
            return (
              <div key={`${model.getColumnKey(hiddenColumn)}-${row.id}`} className="mb-1">
                <span className="font-semibold">{hiddenColumn.title}:</span>{" "}
                <span>{cell ? renderCellModel(cell, model) : "-"}</span>
              </div>
            );
          })}
        </div>
      </details>
    );
  }, [hiddenColumnsInfo, model]);

  const renderHeader = useCallback(() => (
    <tr>
      {rowDetailsEnabled ? (
        <th
          style={{ width: rowDetailsToggleWidth }}
          className={cn("border-b border-border bg-muted text-left font-medium text-foreground", isCompact ? "px-0.5 py-0.5 text-[11px]" : "px-1 py-1 text-xs")}
        >
          <span className="sr-only">Details</span>
        </th>
      ) : null}
      {showIndexColumn ? (
        <th
          style={{ width: indexColumnWidth ?? defaultIndexColumnWidth }}
          className={cn("border-b border-border bg-muted text-left font-medium text-foreground", isCompact ? "px-1 py-0.5 text-[11px]" : "px-2 py-1 text-xs", isCheckboxOnlyIndexColumn ? "px-0" : undefined)}
        >
          {isCheckboxOnlyIndexColumn ? "" : "#"}
        </th>
      ) : null}
      {visibleColumnsInfo.map((column) => {
        const columnKey = model.getColumnKey(column);
        const isSorted = controllerState?.sort?.key === columnKey;
        const sortIndicator = isSorted ? (controllerState?.sort?.dir === "asc" ? "↑" : "↓") : "";
        return (
          <TableHeaderColumnCell
            key={columnKey}
            column={column}
            columnKey={columnKey}
            isCompact={isCompact}
            isDragged={draggedColumnKey === columnKey}
            sortIndicator={sortIndicator}
            onHeaderDragStart={handleHeaderDragStart}
            onHeaderDragEnd={handleHeaderDragEnd}
            onHeaderDrop={handleHeaderDrop}
            onSortToggle={handleSortToggle}
          />
        );
      })}
      {isMobile && hiddenColumnsInfo.length > 0 ? (
        <th className={cn("border-b border-border bg-muted text-left font-medium text-foreground", isCompact ? "px-1 py-0.5 text-[11px]" : "px-2 py-1 text-xs")}>More</th>
      ) : null}
    </tr>
  ), [controllerState?.sort?.dir, controllerState?.sort?.key, defaultIndexColumnWidth, draggedColumnKey, handleHeaderDragEnd, handleHeaderDragStart, handleHeaderDrop, handleSortToggle, hiddenColumnsInfo.length, indexColumnWidth, isCheckboxOnlyIndexColumn, isCompact, isMobile, model, rowDetailsEnabled, rowDetailsToggleWidth, showIndexColumn, visibleColumnsInfo]);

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
        visibleColumnsInfo={visibleColumnsInfo}
        hiddenColumnsInfo={hiddenColumnsInfo}
        isMobile={isMobile}
        renderMoreCell={renderMoreCell}
        onRowDetailsToggle={handleRowDetailsToggle}
        onSelectionToggle={handleSelectionToggle}
      />
    );
  }, [defaultIndexColumnWidth, expandedRowIdSet, handleRowDetailsToggle, handleSelectionToggle, hiddenColumnsInfo, indexCellRenderer, indexColumnWidth, isCheckboxOnlyIndexColumn, isCompact, isMobile, loadedRowsByIndex, model, renderMoreCell, rowClassName, rowDetailsEnabled, rowDetailsToggleWidth, rowSelection, searchSet, showIndexColumn, totalColumnCount, visibleColumnsInfo]);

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
            hiddenColumnsInfo,
            model,
          })}
        </td>
      </tr>
    );
  }, [expandedRowIdSet, hiddenColumnsInfo, isCompact, model, renderRowDetails, rowDetailsById, rowDetailsEnabled, rowDetailsLoadEnabled, rowCacheScopeKey, totalColumnCount, visibleColumnsInfo]);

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

  const renderVirtualRowCells = useCallback((absoluteIndex: number) => renderRowCells(absoluteIndex), [renderRowCells]);

  const hasLoadError = bootstrapStatus === "error" || queryStatus === "error";
  const canShowPreservedRows = preserveRowsDuringModelUpdates && hasResolvedQuery && loadedRowsByIndex.size > 0;
  const isInitialLoading = !hasLoadError && (!bootstrap || !pageQueryState || (!canShowPreservedRows && (bootstrapStatus !== "ready" || !hasResolvedQuery)));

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

  if (filteredRowCount === 0) {
    return (
      <div ref={rootRef} className="flex min-h-32 items-center justify-center rounded-md border border-border bg-background text-xl text-foreground" style={tableWrapperStyle}>
        No data to display
      </div>
    );
  }

  return (
    <div
      ref={rootRef}
      className={cn(
        "min-h-0 rounded-md border border-border bg-background",
        canRenderFullTable ? "overflow-auto" : "overflow-hidden",
        tableHeight ? "h-full" : undefined,
      )}
      style={tableWrapperStyle}
    >
      {canRenderFullTable ? (
        <VirtuosoTable>
          <thead className="sticky top-0 z-10 bg-background">{renderHeader()}</thead>
          <tbody>
            {loadedRows.map((row, rowIndex) => (
              <React.Fragment key={row.id}>
                <tr {...getRowContainerProps(rowIndex, row)} className={getRowContainerClass(rowIndex, row)} style={getRowContainerStyle(rowIndex, row)}>{renderRowCells(rowIndex, row)}</tr>
                {renderExpandedRow(row, rowIndex)}
              </React.Fragment>
            ))}
          </tbody>
        </VirtuosoTable>
      ) : (
        <TableVirtuoso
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
