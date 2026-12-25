import { useCallback, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";

import type { JSONValue } from "@/lib/internaltypes";

import { DataTable, type ConfigColumns, type DataTableDensity, type DataTableHandle, type DataTableRowDetailsMode, type DataTableRowDetailsRenderContext, type DataTableStateSnapshot, type DataTableVirtualizationTuning, type OrderIdx, type TableRowSelection } from "./DataTable";
import { areConfigColumnsEquivalent, sameSourceConfiguration, useConfigColumnsState } from "./configColumnsState";
import type { TableRowId } from "./grid/types";
import { createInMemoryDataTableModel } from "./inMemoryTableModel";
import { activeTableFilters, applyGenericColumnCustomization, createGenericColumnCustomizationItems, ensureConfigColumnIds, getStableConfigColumnId } from "./tableCore";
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

function areSortsEquivalent(left: OrderIdx | OrderIdx[] | undefined, right: OrderIdx | OrderIdx[] | undefined,
  leftColumns: readonly ConfigColumns[], rightColumns: readonly ConfigColumns[]): boolean {
  if (left === right && leftColumns === rightColumns) return true;
  if (!left || !right) return left === right;

  const leftItems = Array.isArray(left) ? left : [left];
  const rightItems = Array.isArray(right) ? right : [right];
  if (leftItems.length !== rightItems.length) return false;

  // The response index is a transport position, not a column identity.
  // Changing the projected measure at that position changes its default sort.
  const key = (columns: readonly ConfigColumns[], idx: number) => {
    const column = columns.find(candidate => candidate.index === idx);
    return column ? getStableConfigColumnId(column) : `column:${idx}`;
  };
  return leftItems.every((item, index) => item.dir === rightItems[index].dir
    && key(leftColumns, item.idx) === key(rightColumns, rightItems[index].idx));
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
  toolbarFilterActions,
  toolbarSearch,
  additionalFilterCount,
  showFilters = false,
  matchingRowIds,
  selectionReview,
  selectionActions,
  searchLabel,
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
  toolbarFilterActions?: ReactNode;
  toolbarSearch?: { value: string; onChange: (value: string) => void };
  additionalFilterCount?: number;
  showFilters?: boolean;
  matchingRowIds?: readonly TableRowId[];
  selectionReview?: { active: boolean; toggle: () => void; returnLabel?: string };
  selectionActions?: ReactNode;
  searchLabel?: string;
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
  const [columnsState, setColumnsState] = useConfigColumnsState(sourceColumnsInfo);
  const [sortState, setSortState] = useState<OrderIdx | OrderIdx[] | undefined>(sort);
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [snapshot, setSnapshot] = useState<DataTableStateSnapshot | undefined>(undefined);
  const [previousConfig, setPreviousConfig] = useState({ columns: sourceColumnsInfo, sort });
  if (!areRowsEquivalent(dataState, data)) setDataState(data);
  const defaultSortChanged = !areSortsEquivalent(previousConfig.sort, sort, previousConfig.columns, sourceColumnsInfo);
  if (previousConfig.columns !== sourceColumnsInfo || defaultSortChanged) {
    const sourceChanged = !sameSourceConfiguration(previousConfig.columns, sourceColumnsInfo);
    setPreviousConfig({ columns: sourceColumnsInfo, sort });
    if (defaultSortChanged) setSortState(sort);
    else if (sourceChanged) {
      const mapped = (Array.isArray(sortState) ? sortState : sortState ? [sortState] : []).flatMap(item => {
        const key = previousConfig.columns.find(column => column.index === item.idx)?.columnId;
        const next = sourceColumnsInfo.find(column => column.columnId === key);
        return next ? [{idx: next.index, dir: item.dir}] : [];
      });
      setSortState(mapped);
    }
    if (sourceChanged) {
      const known = new Set(sourceColumnsInfo.map(column => column.columnId));
      setFilters(current => Object.fromEntries(Object.entries(current).filter(([key]) => key === "$search" || known.has(key))));
    }
  }

  const searchSet = useMemo(
    () => new Set<number>(highlightedRowIndexes ? Array.from(highlightedRowIndexes) : []),
    [highlightedRowIndexes],
  );
  const applyBasicCustomization = useCallback((items: TableColumnCustomizationItem[]) => {
    const nextColumns = applyGenericColumnCustomization(columnsState, items, sourceColumnsInfo);
    setColumnsState((current) => areConfigColumnsEquivalent(current, nextColumns) ? current : nextColumns);
  }, [columnsState, sourceColumnsInfo, setColumnsState]);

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

  const model = useMemo(() => createInMemoryDataTableModel({
    data: dataState,
    columnsInfo: columnsState,
    getRowId: getRowId ?? rowSelection?.getRowId,
  }), [columnsState, dataState, getRowId, rowSelection?.getRowId]);

  const filterColumns = useMemo(() => columnsState.map(column => ({ key: getStableConfigColumnId(column), title: column.title })), [columnsState]);
  const effectiveFilters = useMemo(() => selectionReview?.active ? {} : activeTableFilters(filters, filterColumns), [filterColumns, filters, selectionReview?.active]);
  const readySnapshot = snapshot && snapshot.provider === model.provider
    && snapshot.queryState.matchingRowIds === matchingRowIds
    && (!showFilters || JSON.stringify(snapshot.queryState.filters) === JSON.stringify(effectiveFilters)) ? snapshot : undefined;
  const toolbarNode = (
    <TableToolbar
      exportState={readySnapshot}
      showCopy={showExports}
      sourceSelection={sourceSelection}
      rowSelection={rowSelection}
      columnCustomization={effectiveColumnCustomization}
      leadingActions={toolbarLeadingActions}
      filterActions={toolbarFilterActions}
      domainSearch={toolbarSearch}
      additionalFilterCount={additionalFilterCount}
      filters={showFilters ? filters : undefined}
      filterColumns={filterColumns}
      onFiltersChange={showFilters ? setFilters : undefined}
      columnFiltersInHeaders
      selectionReview={selectionReview}
      selectionActions={selectionActions}
      matchingSelectionInHeader={rowSelection?.showRowNumber === false && !indexCellRenderer && showIndexColumn}
      searchLabel={searchLabel}
    />
  );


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
      columnCustomization={effectiveColumnCustomization}
      onSnapshotChange={setSnapshot}
      filters={showFilters ? effectiveFilters : undefined}
      filterValues={showFilters ? filters : undefined}
      onFiltersChange={showFilters && !selectionReview?.active ? setFilters : undefined}
      matchingRowIds={matchingRowIds}
      matchingSelectionIds={selectionReview && !selectionReview.active && rowSelection?.showRowNumber === false && !indexCellRenderer ? readySnapshot?.filteredRowIds ?? [] : undefined}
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
