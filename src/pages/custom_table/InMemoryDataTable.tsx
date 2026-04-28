import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";

import type { JSONValue } from "@/lib/internaltypes";

import { DataTable, type ConfigColumns, type DataTableDensity, type DataTableHandle, type DataTableRowDetailsMode, type DataTableRowDetailsRenderContext, type DataTableStateSnapshot, type DataTableVirtualizationTuning, type OrderIdx, type TableRowSelection } from "./DataTable";
import { areConfigColumnsEquivalent, mergeConfigColumnsState } from "./configColumnsState";
import type { TableRowId } from "./grid/types";
import { createInMemoryDataTableModel } from "./inMemoryTableModel";
import { applyGenericColumnCustomization, createGenericColumnCustomizationItems, ensureConfigColumnIds, getStableConfigColumnId } from "./tableCore";
import { TableToolbar, type TableColumnCustomization, type TableColumnCustomizationItem, type TableSourceSelectionCopy } from "./TableToolbar";

function areRowsEquivalent(left: JSONValue[][], right: JSONValue[][]): boolean {
  if (left === right) {
    return true;
  }

  if (left.length !== right.length) {
    return false;
  }

  return left.every((row, index) => row === right[index]);
}

function areSortsEquivalent(left: OrderIdx | OrderIdx[] | undefined, right: OrderIdx | OrderIdx[] | undefined): boolean {
  if (left === right) {
    return true;
  }

  if (!left || !right) {
    return left === right;
  }

  const leftItems = Array.isArray(left) ? left : [left];
  const rightItems = Array.isArray(right) ? right : [right];
  if (leftItems.length !== rightItems.length) {
    return false;
  }

  return leftItems.every((item, index) => item.idx === rightItems[index]?.idx && item.dir === rightItems[index]?.dir);
}

export function InMemoryDataTable({
  columnsInfo,
  data,
  sort,
  showExports = true,
  showIndexColumn = true,
  highlightedRowIndexes,
  rowClassName,
  rowContainerClassName,
  rowContainerStyle,
  rowContainerProps,
  indexCellRenderer,
  indexColumnWidth,
  onRowsRendered,
  getRowId,
  rowSelection,
  sourceSelection,
  columnCustomization,
  showCustomize = showExports,
  toolbarLeadingActions,
  fillAvailableHeight = false,
  density,
  preferVirtualized = false,
  shortTableRowThreshold,
  renderRowDetails,
  rowDetailsMode,
  expandedRowIds,
  onExpandedRowIdsChange,
  virtualizationTuning,
  preserveRowsDuringModelUpdates,
}: {
  columnsInfo: ConfigColumns[];
  data: JSONValue[][];
  sort?: OrderIdx | OrderIdx[];
  showExports?: boolean;
  showIndexColumn?: boolean;
  highlightedRowIndexes?: ReadonlySet<number> | readonly number[];
  rowClassName?: (row: JSONValue[], rowIdx: number) => string | undefined;
  rowContainerClassName?: (row: JSONValue[], rowIdx: number) => string | undefined;
  rowContainerStyle?: (row: JSONValue[], rowIdx: number) => CSSProperties | undefined;
  rowContainerProps?: (row: JSONValue[], rowIdx: number) => Omit<React.HTMLAttributes<HTMLTableRowElement>, "className" | "style"> | undefined;
  indexCellRenderer?: (context: { row: JSONValue[]; rowIdx: number; rowNumber: number }) => ReactNode;
  indexColumnWidth?: number;
  onRowsRendered?: (rows: JSONValue[][]) => void;
  getRowId?: TableRowSelection["getRowId"];
  rowSelection?: TableRowSelection;
  sourceSelection?: TableSourceSelectionCopy;
  columnCustomization?: TableColumnCustomization;
  showCustomize?: boolean;
  toolbarLeadingActions?: ReactNode;
  fillAvailableHeight?: boolean;
  density?: DataTableDensity;
  preferVirtualized?: boolean;
  shortTableRowThreshold?: number;
  renderRowDetails?: (context: DataTableRowDetailsRenderContext) => ReactNode;
  rowDetailsMode?: DataTableRowDetailsMode;
  expandedRowIds?: readonly TableRowId[];
  onExpandedRowIdsChange?: (expandedRowIds: TableRowId[]) => void;
  virtualizationTuning?: DataTableVirtualizationTuning;
  preserveRowsDuringModelUpdates?: boolean;
}) {
  const table = useRef<DataTableHandle>(null);
  const [dataState, setDataState] = useState(data);
  const sourceColumnsInfo = useMemo(() => ensureConfigColumnIds(columnsInfo), [columnsInfo]);
  const [columnsState, setColumnsState] = useState(sourceColumnsInfo);
  const [sortState, setSortState] = useState<OrderIdx | OrderIdx[] | undefined>(sort);
  const [snapshot, setSnapshot] = useState<DataTableStateSnapshot | undefined>(undefined);
  const sourceColumnIdsRef = useRef(sourceColumnsInfo.map((column) => getStableConfigColumnId(column)));

  useEffect(() => {
    setDataState((current) => areRowsEquivalent(current, data) ? current : data);
  }, [data]);

  useEffect(() => {
    const nextSourceColumnIds = sourceColumnsInfo.map((column) => getStableConfigColumnId(column));
    const previousSourceColumnIds = sourceColumnIdsRef.current;
    sourceColumnIdsRef.current = nextSourceColumnIds;
    setColumnsState((current) => mergeConfigColumnsState(current, sourceColumnsInfo, previousSourceColumnIds, nextSourceColumnIds));
  }, [sourceColumnsInfo]);

  useEffect(() => {
    setSortState((current) => areSortsEquivalent(current, sort) ? current : sort);
  }, [sort]);

  const searchSet = useMemo(
    () => new Set<number>(highlightedRowIndexes ? Array.from(highlightedRowIndexes) : []),
    [highlightedRowIndexes],
  );
  const applyBasicCustomization = useCallback((items: TableColumnCustomizationItem[]) => {
    const nextColumns = applyGenericColumnCustomization(columnsState, items, sourceColumnsInfo);
    setColumnsState((current) => areConfigColumnsEquivalent(current, nextColumns) ? current : nextColumns);
  }, [columnsState, sourceColumnsInfo]);

  const basicColumnCustomization = useMemo<TableColumnCustomization>(() => ({
    items: createGenericColumnCustomizationItems(columnsState),
    availableItems: createGenericColumnCustomizationItems(sourceColumnsInfo),
    onApply: applyBasicCustomization,
  }), [applyBasicCustomization, columnsState, sourceColumnsInfo]);
  const effectiveColumnCustomization = showCustomize
    ? (columnCustomization ?? basicColumnCustomization)
    : undefined;
  const getCustomizationItemsForColumns = useCallback((nextColumns: ConfigColumns[]) => {
    const defaultItems = createGenericColumnCustomizationItems(nextColumns);
    const currentItemsById = new Map((effectiveColumnCustomization?.items ?? []).map((item) => [item.id, item]));
    return defaultItems.map<TableColumnCustomizationItem>((item) => {
      const currentItem = currentItemsById.get(item.id);
      return currentItem ? {
        ...item,
        ...currentItem,
      } : item;
    });
  }, [effectiveColumnCustomization?.items]);
  const handleColumnsReorderCommitted = useCallback((_sourceColumnId: string, _targetColumnId: string, nextColumns: ConfigColumns[]) => {
    if (!effectiveColumnCustomization) {
      return;
    }

    effectiveColumnCustomization.onApply(getCustomizationItemsForColumns(nextColumns));
  }, [effectiveColumnCustomization, getCustomizationItemsForColumns]);
  const columnsReorderHandler = effectiveColumnCustomization ? handleColumnsReorderCommitted : undefined;

  const toolbarNode = (
    <TableToolbar
      exportState={snapshot}
      showCopy={showExports}
      sourceSelection={sourceSelection}
      rowSelection={rowSelection}
      columnCustomization={effectiveColumnCustomization}
      leadingActions={toolbarLeadingActions}
    />
  );

  const model = useMemo(() => createInMemoryDataTableModel({
    data: dataState,
    columnsInfo: columnsState,
    getRowId: getRowId ?? rowSelection?.getRowId,
  }), [columnsState, dataState, getRowId, rowSelection?.getRowId]);

  const tableNode = (
    <DataTable
      table={table}
      model={model}
      sort={sortState}
      tableHeight={fillAvailableHeight ? "100%" : undefined}
      density={density}
      preferVirtualized={preferVirtualized}
      shortTableRowThreshold={shortTableRowThreshold}
      searchSet={searchSet}
      rowClassName={rowClassName}
      rowContainerClassName={rowContainerClassName}
      rowContainerStyle={rowContainerStyle}
      rowContainerProps={rowContainerProps}
      showIndexColumn={showIndexColumn}
      indexCellRenderer={indexCellRenderer}
      indexColumnWidth={indexColumnWidth}
      onRowsRendered={onRowsRendered}
      renderRowDetails={renderRowDetails}
      rowDetailsMode={rowDetailsMode}
      expandedRowIds={expandedRowIds}
      onExpandedRowIdsChange={onExpandedRowIdsChange}
      virtualizationTuning={virtualizationTuning}
      preserveRowsDuringModelUpdates={preserveRowsDuringModelUpdates}
      rowSelection={rowSelection}
      setColumns={setColumnsState}
      setSort={setSortState}
      onColumnsReorderCommitted={effectiveColumnCustomization ? columnsReorderHandler : undefined}
      onSnapshotChange={setSnapshot}
    />
  );

  if (fillAvailableHeight) {
    return (
      <div className="flex h-full min-h-0 flex-col gap-2">
        {toolbarNode}
        <div className="min-h-0 flex-1">
          {tableNode}
        </div>
      </div>
    );
  }

  return (
    <>
      {toolbarNode}
      {tableNode}
    </>
  );
}
