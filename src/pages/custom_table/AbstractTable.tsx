import React, { type ReactNode, Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { RefreshCw, Share2 } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { useDialog } from "@/components/layout/DialogContext";
import Loading from "@/components/ui/loading";
import { Button } from "@/components/ui/button";
import type { WebTable } from "@/lib/apitypes";
import { TABLE } from "@/lib/endpoints";
import type { JSONValue } from "@/lib/internaltypes";
import { bulkQueryOptions, singleQueryOptions, publicTableQueryOptions } from "@/lib/queries";
import { getScopeGeneration, isScopeTransitioning, useScopeGeneration } from "@/lib/sessionScope";
import { TableToolbar, type TableColumnCustomization, type TableColumnCustomizationItem } from "./TableToolbar";
import { TABLE_SEARCH_FILTER } from "./grid/state";
import {
  DataTable,
  type ClientColumnOverlay,
  type ConfigColumns,
  type DataTableHandle,
  type DataTableStateSnapshot,
  type OrderIdx,
  type TableRenderModel,
  type TableRowSelection,
} from "./DataTable";
import {
  activeTableFilters,
  formatColName,
  getStableConfigColumnId,
  getConfigColumnId,
  getQueryString,
  normalizePlaceholderColumnExpression,
  remapSortByColumnIds,
  toPlaceholderColumnId,
} from "./tableCore";
import { toSelAndModifierString } from "@/lib/selection";
import type { PlaceholderType } from "./table_util";
import type { PlaceholderTabsState } from "./PlaceholderTabs";
import { comparisonPeriodLabel, getComparisonPeriod, type ComparisonDefinition, type ComparisonPeriod } from "./comparisonPeriod";
import { rosterHref } from "@/pages/a2/nations/rosterModel";
import { useLoadedWebTableModel, type WebTablePresentation } from "./useLoadedWebTableModel";
import { resourceQuoteDependencies } from "./resourceQuoteSemantics";
import type { ColumnRendererInput } from "./legacyRendererNormalization";
import { retainColumnRenderers } from "./columnRendererBindings";

const LazyPlaceholderTabs = lazy(() => import("./PlaceholderTabs").then(module => ({ default: module.PlaceholderTabs })));
const LazyComparisonPeriod = lazy(() => import("./PlaceholderTabs").then(module => ({ default: module.ComparisonPeriodButton })));
const LazyGoogleSheets = lazy(() => import("./GoogleSheetsAction").then((module) => ({ default: module.GoogleSheets })));

export type TableProps = {
  type: string;
  selection: { [key: string]: string };
  columns: Map<string, string | null>;
  sort: OrderIdx | OrderIdx[] | undefined;
  clientColumns?: ClientColumnOverlay[];
  columnRenderers?: Record<string, ColumnRendererInput>;
  transformRows?: (rows: JSONValue[][]) => JSONValue[][];
  presentation?: WebTablePresentation;
  rowClassName?: (row: JSONValue[], rowIdx: number) => string | undefined;
  indexCellRenderer?: (context: { row: JSONValue[]; rowIdx: number; rowNumber: number }) => ReactNode;
  indexColumnWidth?: number;
  onRowsRendered?: (rows: JSONValue[][]) => void;
  onColumnsLoaded?: (columns: ConfigColumns[]) => void;
  getRowId?: TableRowSelection["getRowId"];
  rowSelection?: TableRowSelection;
  selectionReview?: { active: boolean; toggle: () => void; returnLabel?: string };
  selectionActions?: ReactNode;
  publicTable?: boolean;
};

export function tableProjection(props: TableProps): string[] {
  const visible = [...props.columns.keys()];
  const required = [...resourceQuoteDependencies(props.type, visible), ...(props.presentation?.requiredColumns ?? [])];
  const keys = new Set(visible.map(key => key.trim().toLowerCase()));
  return [...visible, ...required.filter(key => {
    const normalized = key.trim().toLowerCase();
    if (keys.has(normalized)) return false;
    keys.add(normalized);
    return true;
  })];
}

// A formatter failure applies to the entire measure; per-row errors are valid
// partial data. Locutus returns the requested expressions as the first row.
function validateTable(table: WebTable | null | undefined, columns: readonly string[]): WebTable {
  const header = table?.cells?.[0];
  if (!table || !Array.isArray(header) || header.length !== columns.length
    || !columns.every((expression, index) => typeof header[index] === "string" && header[index].trim() === expression.trim())
    || table.cells.some(row => !Array.isArray(row) || row.length !== columns.length)) {
    throw new Error("Table response did not match the requested columns. Try again.");
  }
  const failed = table.errors?.find(error => error.row == null);
  if (failed) throw new Error(failed.msg || "A column could not be generated.");
  return table;
}

function copyQuery(props: TableProps): TableProps {
  return {
    ...props,
    selection: { ...props.selection },
    columns: new Map(props.columns),
    sort: Array.isArray(props.sort) ? props.sort.map(item => ({ ...item })) : props.sort ? { ...props.sort } : undefined,
  };
}

function querySignature(props: TableProps): string {
  return getQueryString({ type: props.type, selAndModifiers: props.selection, columns: props.columns, sort: props.sort, columnRenderers: props.columnRenderers });
}

function asDraft(props: TableProps): PlaceholderTabsState {
  return { ...copyQuery(props), type: props.type as PlaceholderType, columnRenderers: props.columnRenderers };
}

type AppliedTable = {
  props: TableProps;
  webTable: WebTable;
  scope: number;
  generation: number;
  columnOrder?: string[];
  sourceSignature: string;
};

function appliedQueryForShare(applied: AppliedTable): TableProps {
  const { props, columnOrder } = applied;
  if (!columnOrder) return props;
  const byId = new Map([...props.columns.keys()].map(key => [toPlaceholderColumnId(key), key]));
  const ordered = new Set(columnOrder.flatMap(id => byId.has(id) ? [byId.get(id)!] : []));
  for (const key of props.columns.keys()) ordered.add(key);
  const columns = new Map([...ordered].map(key => [key, props.columns.get(key) ?? null]));
  const sort = remapSortByColumnIds(props.sort, [...byId.keys()], [...ordered].map(toPlaceholderColumnId));
  return { ...props, columns, sort };
}

function SharedTableSurface({
  table,
  type,
  columns,
  sortState,
  applyCustomization,
  setSortState,
  pending,
  fixedColumns,
  sourceSelection,
  rowSelection,
  selectionReview,
  selectionActions,
  rowClassName,
  indexCellRenderer,
  indexColumnWidth,
  showIndexColumn,
  onRowsRendered,
  onColumnsLoaded,
  leadingActions,
  model,
  columnsInfo,
  setColumnsInfo,
  load,
  showFilters,
}: {
  table: React.RefObject<DataTableHandle | null>;
  type: string;
  columns: Map<string, string | null>;
  sortState: OrderIdx | OrderIdx[] | undefined;
  applyCustomization: (columns: Map<string, string | null>, sort: TableProps["sort"], order: string[], structureChanged: boolean) => void;
  setSortState: (sort: OrderIdx | OrderIdx[] | undefined) => void;
  pending: boolean;
  fixedColumns?: Map<string, string | null>;
  sourceSelection?: { value: string; label?: string };
  rowSelection?: TableRowSelection;
  selectionReview?: TableProps["selectionReview"];
  selectionActions?: ReactNode;
  rowClassName?: TableProps["rowClassName"];
  indexCellRenderer?: TableProps["indexCellRenderer"];
  indexColumnWidth?: number;
  showIndexColumn: boolean;
  onRowsRendered?: TableProps["onRowsRendered"];
  onColumnsLoaded?: TableProps["onColumnsLoaded"];
  leadingActions?: ReactNode;
  model: TableRenderModel;
  columnsInfo: ConfigColumns[];
  setColumnsInfo: (columns: ConfigColumns[]) => void;
  load: boolean;
  showFilters: boolean;
}) {
  const [snapshot, setSnapshot] = useState<DataTableStateSnapshot | undefined>(undefined);
  const placeholderType = type as PlaceholderType;
  const [filters, setFilters] = useState<Record<string, string>>({});
  const filterColumns = useMemo(() => columnsInfo.map(column => ({ key: getStableConfigColumnId(column), title: column.title })), [columnsInfo]);
  const matchingRowIds = useMemo(() => selectionReview?.active ? [...(rowSelection?.selectedIds ?? [])] : undefined, [rowSelection?.selectedIds, selectionReview?.active]);
  const effectiveFilters = useMemo(() => selectionReview?.active ? {} : activeTableFilters(filters, filterColumns), [filters, filterColumns, selectionReview?.active]);
  useEffect(() => {
    const keys = new Set(filterColumns.map(column => column.key));
    setFilters(current => {
      const retained = Object.entries(current).filter(([key]) => key === TABLE_SEARCH_FILTER || keys.has(key));
      return retained.length === Object.keys(current).length ? current : Object.fromEntries(retained);
    });
  }, [filterColumns]);
  const readySnapshot = snapshot?.provider === model.provider && snapshot.queryState.matchingRowIds === matchingRowIds && (!showFilters ||
    JSON.stringify(snapshot.queryState.filters) === JSON.stringify(effectiveFilters)) ? snapshot : undefined;


  useEffect(() => {
    if (columnsInfo.length > 0) {
      onColumnsLoaded?.(columnsInfo);
    }
  }, [columnsInfo, onColumnsLoaded]);

  const buildCustomizationItems = useCallback((nextColumnsInfo: ConfigColumns[]): TableColumnCustomizationItem[] => nextColumnsInfo
    .map<TableColumnCustomizationItem | null>((column) => {
      const columnId = getConfigColumnId(column);
      if (!columnId) {
        return null;
      }

      const isPlaceholderColumn = column.source !== "client";
      const fixed = column.key != null && fixedColumns?.has(column.key);
      const rawTitle = isPlaceholderColumn
        ? (column.key ? (columns.get(column.key) ?? null) : null)
        : column.title;

      return {
        id: columnId,
        source: isPlaceholderColumn ? "placeholder" : "client",
        title: column.title,
        rawTitle,
        value: column.key,
        valueEditable: isPlaceholderColumn && !fixed,
        titleEditable: isPlaceholderColumn,
        removable: isPlaceholderColumn && !fixed,
      };
    })
    .filter((column): column is TableColumnCustomizationItem => Boolean(column)), [columns, fixedColumns]);

  const currentCustomizationItems = useMemo(() => buildCustomizationItems(columnsInfo), [buildCustomizationItems, columnsInfo]);

  const commitCustomization = useCallback((nextItems: TableColumnCustomizationItem[]) => {
    const nextPlaceholderItems = nextItems.filter((item) => item.source === "placeholder");
    const nextPlaceholderDrafts = nextPlaceholderItems
      .map((item) => {
        const normalizedValue = normalizePlaceholderColumnExpression(item.value ?? "");
        if (!normalizedValue) {
          return null;
        }

        const rawTitle = item.rawTitle?.trim() ?? "";
        const alias = rawTitle.length > 0 && rawTitle !== formatColName(normalizedValue)
          ? rawTitle
          : null;
        return {
          itemId: item.id,
          persistedId: toPlaceholderColumnId(normalizedValue),
          value: normalizedValue,
          alias,
        };
      })
      .filter((entry): entry is { itemId: string; persistedId: string; value: string; alias: string | null } => Boolean(entry));

    const draftColumns = new Map<string, string | null>(nextPlaceholderDrafts.map((entry) => [entry.value, entry.alias]));
    // Positional row adapters (e.g. conflict actions) consume the original raw
    // projection. Visual ordering is independent; append optional measures.
    let nextColumns = fixedColumns
      ? new Map([...Array.from(fixedColumns, ([key, alias]) => [key, draftColumns.has(key) ? draftColumns.get(key)! : columns.get(key) ?? alias] as const),
          ...Array.from(draftColumns).filter(([key]) => !fixedColumns.has(key))])
      : draftColumns;
    const previousPlaceholderKeys = Array.from(columns.keys());
    if (previousPlaceholderKeys.length === nextColumns.size && previousPlaceholderKeys.every(key => nextColumns.has(key))) {
      nextColumns = new Map(previousPlaceholderKeys.map(key => [key, nextColumns.get(key)!]));
    }
    const nextPlaceholderKeys = Array.from(nextColumns.keys());
    const placeholderStructureChanged = previousPlaceholderKeys.length !== nextPlaceholderKeys.length
      || previousPlaceholderKeys.some((key, index) => nextPlaceholderKeys[index] !== key);
    const draftIdByExpression = new Map(nextPlaceholderDrafts.map(item => [item.value, item.itemId]));
    const nextSort = remapSortByColumnIds(
      sortState,
      previousPlaceholderKeys.map(toPlaceholderColumnId),
      [...nextColumns.keys()].map(key => draftIdByExpression.get(key) ?? toPlaceholderColumnId(key)),
    );
    const persistedIdByDraftId = new Map(nextPlaceholderDrafts.map((entry) => [entry.itemId, entry.persistedId]));
    const nextColumnOrder = nextItems.map((item) => item.source !== "placeholder" ? item.id : (persistedIdByDraftId.get(item.id) ?? item.id));

    applyCustomization(nextColumns, nextSort, nextColumnOrder, placeholderStructureChanged);
  }, [columns, applyCustomization, fixedColumns, sortState]);

  const columnCustomization = useMemo<TableColumnCustomization | undefined>(() => load ? {
    items: currentCustomizationItems,
    composer: {
      placeholderType,
    },
    onApply: commitCustomization,
    disabled: pending,
  } : undefined, [load, currentCustomizationItems, placeholderType, commitCustomization, pending]);

  const handleColumnsReorderCommitted = useCallback((_sourceColumnId: string, _targetColumnId: string, nextColumns: ConfigColumns[]) => {
    if (!columnCustomization || pending) {
      return;
    }

    commitCustomization(buildCustomizationItems(nextColumns));
  }, [buildCustomizationItems, columnCustomization, commitCustomization, pending]);

  return (
    <>
      <TableToolbar
        exportState={readySnapshot}
        sourceSelection={sourceSelection}
        rowSelection={rowSelection}
        selectionReview={selectionReview}
        selectionActions={selectionActions}
        matchingSelectionInHeader={rowSelection?.showRowNumber === false && !indexCellRenderer && showIndexColumn}
        columnCustomization={columnCustomization}
        leadingActions={leadingActions}
        filters={showFilters ? filters : undefined}
        filterColumns={filterColumns}
        onFiltersChange={showFilters ? setFilters : undefined}
        columnFiltersInHeaders
      />
      <DataTable
        table={table}
        model={model}
        sort={sortState}
        searchSet={new Set<number>()}
        rowClassName={rowClassName}
        indexCellRenderer={indexCellRenderer}
        indexColumnWidth={indexColumnWidth}
        showIndexColumn={showIndexColumn}
        onRowsRendered={onRowsRendered}
        rowSelection={rowSelection}
        setColumns={setColumnsInfo}
        setSort={setSortState}
        onColumnsReorderCommitted={columnCustomization ? handleColumnsReorderCommitted : undefined}
        columnCustomization={columnCustomization}
        allowColumnReorder={!!columnCustomization && !pending}
        onSnapshotChange={setSnapshot}
        filters={showFilters ? effectiveFilters : undefined}
        filterValues={showFilters ? filters : undefined}
        onFiltersChange={showFilters && !selectionReview?.active ? setFilters : undefined}
        matchingRowIds={matchingRowIds}
        matchingSelectionIds={selectionReview && !selectionReview.active && rowSelection?.showRowNumber === false && !indexCellRenderer ? readySnapshot?.filteredRowIds ?? [] : undefined}
      />
    </>
  );
}

function LoadedTableSurface({
  table, applied, tableProps, comparisonPeriod, load, showFilters, leadingActions, pending, fixedColumns, applyCustomization, setSortState,
}: {
  table: React.RefObject<DataTableHandle | null>;
  applied: AppliedTable;
  tableProps: TableProps;
  comparisonPeriod?: ComparisonPeriod;
  load: boolean;
  showFilters: boolean;
  leadingActions: ReactNode;
  pending: boolean;
  fixedColumns?: Map<string, string | null>;
  applyCustomization: (columns: Map<string, string | null>, sort: TableProps["sort"], order: string[], structureChanged: boolean) => void;
  setSortState: (sort: TableProps["sort"]) => void;
}) {
  const { showDialog } = useDialog();
  const { columnsInfo, setColumnsInfo, model, errors, rowIdResolver } = useLoadedWebTableModel({
    webTable: applied.webTable,
    placeholderType: tableProps.type,
    generation: applied.generation,
    comparisonPeriod,
    columns: tableProps.columns,
    clientColumns: tableProps.clientColumns,
    columnRenderers: tableProps.columnRenderers,
    columnOrder: applied.columnOrder,
    rowClassName: tableProps.rowClassName,
    getRowId: tableProps.getRowId,
    rowSelection: tableProps.rowSelection,
    transformRows: tableProps.transformRows,
    presentation: tableProps.presentation,
  });

  // Reconcile against the entire applied provider, never the current viewport.
  // A missing ID must not remain available to copy/act on after replacement.
  const selection = tableProps.rowSelection;
  const [previousRows, setPreviousRows] = useState(applied.webTable);
  const rowsChanged = previousRows !== applied.webTable;
  const validSelection = useMemo(() => {
    if (!selection) return undefined;
    const resolveId = rowIdResolver;
    const ids = new Set([...selection.selectedIds].filter(id => {
      const row = model.getRawRowById(id);
      const index = model.getSourceRowIndex(id);
      return row !== undefined && index !== undefined && (resolveId ? resolveId(row, index) === id : !rowsChanged);
    }));
    return ids.size === selection.selectedIds.size ? selection : { ...selection, selectedIds: ids };
  }, [model, rowsChanged, selection, rowIdResolver]);
  const [removedSelection, setRemovedSelection] = useState<{ generation: number; count: number }>();
  useLayoutEffect(() => {
    setPreviousRows(applied.webTable);
    if (selection && validSelection && selection !== validSelection) {
      const count = selection.selectedIds.size - validSelection.selectedIds.size;
      setRemovedSelection({ generation: applied.generation, count });
      selection.onSelectedIdsChange(new Set(validSelection.selectedIds));
    }
  }, [applied.generation, applied.webTable, selection, validSelection]);

  const showErrors = useCallback(() => {
    showDialog("Table errors", <div className="space-y-1">{errors.map((error, index) => (
      <div key={index} className="text-sm break-words">
        {error.col != null ? `Column ${error.col + 1}` : ""}{error.row != null ? `, row ${error.row + 1}` : ""}: {error.msg}
      </div>
    ))}</div>);
  }, [errors, showDialog]);

  const sourceSelection = toSelAndModifierString(tableProps.selection);
  return (
    <SharedTableSurface
      table={table}
      type={tableProps.type}
      columns={tableProps.columns}
      sortState={tableProps.sort}
      applyCustomization={applyCustomization}
      setSortState={setSortState}
      pending={pending}
      fixedColumns={fixedColumns}
      sourceSelection={sourceSelection ? { value: sourceSelection, label: "Copy source selection" } : undefined}
      rowSelection={validSelection}
      selectionReview={tableProps.selectionReview}
      selectionActions={tableProps.selectionActions}
      rowClassName={tableProps.rowClassName}
      indexCellRenderer={tableProps.indexCellRenderer}
      indexColumnWidth={tableProps.indexColumnWidth}
      showIndexColumn={tableProps.presentation?.showIndexColumn ?? (!comparisonPeriod || !!tableProps.rowSelection || !!tableProps.indexCellRenderer || tableProps.indexColumnWidth != null)}
      onRowsRendered={tableProps.onRowsRendered}
      onColumnsLoaded={tableProps.onColumnsLoaded}
      leadingActions={<>{leadingActions}{removedSelection?.generation === applied.generation && <span role="status" className="text-xs text-muted-foreground">{removedSelection.count} selected no longer in result</span>}{errors.length > 0 && <Button variant="outline" size="sm" onClick={showErrors}>View {errors.length} Errors</Button>}</>}
      model={model}
      columnsInfo={columnsInfo}
      setColumnsInfo={setColumnsInfo}
      load={load}
      showFilters={showFilters}
    />
  );
}

// The builder supplies its own query chrome; fetch, applied state and grid
// ownership stay here. A generated result is reported only after validation.
export interface BuilderQueryChrome {
  applied: PlaceholderTabsState | null;
  pending: boolean;
  changed: boolean;
  generate: () => void;
  generateDefinition: (draft: PlaceholderTabsState) => void;
  restoreApplied: () => void;
  refreshApplied: () => void;
}

export function AbstractTableWithButtons<P extends object = Record<string, never>>({ getTableProps, load, draft, onEditApplied, builderChrome, onGenerated, allowAppliedEdits = false }: {
  getTableProps: () => TableProps;
  load: boolean;
  allowAppliedEdits?: boolean;
  draft?: PlaceholderTabsState;
  onEditApplied?: (draft: PlaceholderTabsState) => void;
  builderChrome?: { View: React.ComponentType<BuilderQueryChrome & P>; props: P };
  onGenerated?: (draft: PlaceholderTabsState) => void;
}) {
  const table = useRef<DataTableHandle>(null);
  const { showDialog } = useDialog();
  const queryClient = useQueryClient();
  const scope = useScopeGeneration();
  const liveProps = useMemo(() => getTableProps(), [getTableProps]);
  const sourceSignature = querySignature(liveProps);
  const [applied, setApplied] = useState<AppliedTable | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const request = useRef(0);
  const busy = useRef(false);
  const source = useRef<{ signature: string; scope: number } | null>(null);
  const attempted = useRef<{ props: TableProps; order?: string[] } | null>(null);
  const [inlineDraft, setInlineDraft] = useState<PlaceholderTabsState | null>(null);
  const [editorSeed, setEditorSeed] = useState<{ draft: PlaceholderTabsState; revision: number } | null>(null);

  // Domain tables keep their original population/column callback context.
  // A standalone placeholder table can edit its whole query here; domain
  // tables offer the generic builder as an intentional separate activity.
  const contextual = Boolean(liveProps.clientColumns || liveProps.transformRows || liveProps.getRowId
    || liveProps.rowSelection || liveProps.onRowsRendered || liveProps.onColumnsLoaded
    || liveProps.rowClassName || liveProps.indexCellRenderer);

  const fetchTable = useCallback((input: TableProps, columnOrder?: string[], automatic = false, onSuccess?: (draft: PlaceholderTabsState) => void, onFailure?: (draft: PlaceholderTabsState) => void) => {
    if (scope !== getScopeGeneration() || isScopeTransitioning() || (!automatic && busy.current)) return;
    const props = copyQuery(input);
    const selection_str = toSelAndModifierString(props.selection);
    const columns = tableProjection(props);
    if (!props.type || !selection_str?.trim() || !props.columns.size) {
      setError("Choose a selection and at least one column.");
      return;
    }
    attempted.current = { props, order: columnOrder };
    const id = ++request.current;
    const current = () => id === request.current && scope === getScopeGeneration() && !isScopeTransitioning();
    busy.current = true;
    setPending(true);
    setError(null);
    const params = { type: props.type, selection_str, columns };
    const options = props.publicTable ? {...publicTableQueryOptions(TABLE.endpoint, params), staleTime: 0} : automatic ? bulkQueryOptions(TABLE.endpoint, params, undefined, 10) : singleQueryOptions(TABLE.endpoint, params, 0);
    void queryClient.fetchQuery(options).then(({ data, error: responseError }) => {
      if (!current()) return;
      if (responseError) throw new Error(responseError);
      const webTable = validateTable(data, columns);
      setApplied({ props, webTable, scope, generation: id, columnOrder, sourceSignature: source.current?.signature ?? querySignature(props) });
      onSuccess?.(asDraft(props));
    }).catch((failure: unknown) => {
      if (current()) {
        setError(failure instanceof Error ? failure.message : String(failure));
        onFailure?.(asDraft(props));
      }
    }).finally(() => {
      if (id === request.current) {
        busy.current = false;
        setPending(false);
      }
    });
  }, [queryClient, scope]);

  useEffect(() => {
    if (!load || isScopeTransitioning() || (source.current?.signature === sourceSignature && source.current.scope === scope)) return;
    source.current = { signature: sourceSignature, scope };
    fetchTable(liveProps, undefined, true);
  }, [fetchTable, liveProps, load, scope, sourceSignature]);

  const result = applied?.scope === scope && (!load || !contextual || applied.sourceSignature === sourceSignature) ? applied : null;

  // Retain the ordinary loaded-table observer for readback/invalidation (e.g.
  // publishing a conflict), without allowing its refresh to replace the query.
  const appliedDefinition = result?.props;
  const activeQuery = useMemo(() => ({
    type: appliedDefinition?.type ?? "",
    selection_str: appliedDefinition ? toSelAndModifierString(appliedDefinition.selection) ?? "" : "",
    columns: appliedDefinition ? tableProjection(appliedDefinition) : [],
  }), [appliedDefinition]);
  const refresh = useQuery({
    ...(appliedDefinition?.publicTable ? publicTableQueryOptions(TABLE.endpoint, activeQuery) : bulkQueryOptions(TABLE.endpoint, activeQuery, undefined, 10)),
    enabled: load && Boolean(result),
    refetchOnMount: false,
    refetchOnWindowFocus: false,
  });
  const baseQuery = useMemo(() => ({
    type: liveProps.type,
    selection_str: toSelAndModifierString(liveProps.selection) ?? "",
    columns: tableProjection(liveProps),
  }), [liveProps.type, liveProps.selection, liveProps.columns, liveProps.presentation]);
  const extended = load && contextual && !liveProps.presentation?.fixedVisibleColumns && Boolean(result) && activeQuery.columns.length !== baseQuery.columns.length;
  const baseRefresh = useQuery({
    ...(liveProps.publicTable ? publicTableQueryOptions(TABLE.endpoint, baseQuery) : bulkQueryOptions(TABLE.endpoint, baseQuery, undefined, 10)),
    enabled: extended,
    refetchOnMount: false,
    refetchOnWindowFocus: false,
  });
  const refetchApplied = refresh.refetch;
  const baseReadback = useRef(0);
  useEffect(() => {
    const previous = baseReadback.current;
    baseReadback.current = baseRefresh.dataUpdatedAt;
    if (extended && previous > 0 && baseRefresh.dataUpdatedAt > previous) void refetchApplied();
  }, [baseRefresh.dataUpdatedAt, extended, refetchApplied]);
  useEffect(() => {
    if (!load || !result || pending || scope !== getScopeGeneration() || isScopeTransitioning()) return;
    if (refresh.error) {
      attempted.current = { props: result.props, order: result.columnOrder };
      setError(refresh.error.message);
      return;
    }
    const data = refresh.data?.data;
    if (!data || data === result.webTable) return;
    try {
      const webTable = validateTable(data, activeQuery.columns);
      setApplied(current => current === result ? { ...current, webTable } : current);
    } catch (failure) {
      attempted.current = { props: result.props, order: result.columnOrder };
      setError(failure instanceof Error ? failure.message : String(failure));
    }
  }, [activeQuery.columns, load, pending, refresh.data, refresh.error, result, scope]);
  // Keep live callbacks for a domain's current selection, not the callbacks
  // captured when its data was fetched. Query definition/renderers are applied.
  const resultProps = result ? { ...(load && contextual ? liveProps : result.props),
    type: result.props.type, selection: result.props.selection, columns: result.props.columns,
    sort: result.props.sort, columnRenderers: result.props.columnRenderers } : null;

  const editApplied = useCallback(() => {
    if (!result) return;
    const next = asDraft(appliedQueryForShare(result));
    setError(null);
    if (onEditApplied) onEditApplied(next);
    else {
      setInlineDraft(next);
      setEditorSeed(previous => ({ draft: next, revision: (previous?.revision ?? 0) + 1 }));
    }
  }, [onEditApplied, result]);

  const generateDefinition = useCallback((definition: TableProps, stageOnFailure = false) => {
    const input = definition.type === liveProps.type ? { ...definition, presentation: liveProps.presentation } : definition;
    fetchTable(input, undefined, false, next => {
      if (load) {
        setEditorSeed(null);
        setInlineDraft(null);
      }
      onGenerated?.(next);
    }, load && stageOnFailure ? failed => {
      setInlineDraft(failed);
      setEditorSeed(previous => ({ draft: failed, revision: (previous?.revision ?? 0) + 1 }));
    } : undefined);
  }, [fetchTable, load, onGenerated, liveProps.type, liveProps.presentation]);

  const submit = useCallback(() => {
    generateDefinition(load && inlineDraft ? inlineDraft : getTableProps());
  }, [generateDefinition, getTableProps, inlineDraft, load]);

  const refreshApplied = useCallback(() => {
    if (result) fetchTable(result.props, result.columnOrder);
  }, [fetchTable, result]);

  const closeEditor = useCallback(() => {
    setEditorSeed(null);
    setInlineDraft(null);
  }, []);
  const retry = useCallback(() => {
    fetchTable(attempted.current?.props ?? liveProps, attempted.current?.order);
  }, [fetchTable, liveProps]);

  const currentDraft = load ? inlineDraft : draft;
  const changed = Boolean(result && currentDraft && querySignature(currentDraft) !== querySignature(appliedQueryForShare(result)));
  const directEdits = !editorSeed && (load || (allowAppliedEdits && !changed));
  const setSortState = useCallback((sort: TableProps["sort"]) => {
    if (!result) return;
    const next = { ...result, props: { ...result.props, sort } };
    setApplied(current => current === result ? next : current);
    if (directEdits && !contextual) onGenerated?.(asDraft(appliedQueryForShare(next)));
  }, [result, directEdits, contextual, onGenerated]);

  const applyCustomization = useCallback((columns: Map<string, string | null>, sort: TableProps["sort"], order: string[], structureChanged: boolean) => {
    if (!result || busy.current) return;
    const props = { ...result.props, columns, sort, columnRenderers: retainColumnRenderers(result.props.columnRenderers, result.props.columns, columns) };
    const notify = () => {
      if (!contextual) onGenerated?.(asDraft(appliedQueryForShare({ ...result, props, columnOrder: order })));
    };
    if (structureChanged) fetchTable(props, order, false, notify);
    else {
      setApplied(current => current ? { ...current, props, columnOrder: order } : current);
      notify();
    }
  }, [contextual, fetchTable, result, onGenerated]);

  const copy = useCallback(() => {
    if (!result) return;
    const url = `${window.location.protocol}//${window.location.host}${process.env.BASE_PATH}#/view_table?${encodeURIComponent(querySignature(appliedQueryForShare(result)) + (result.props.presentation?.shareParams ?? ""))}`;
    void navigator.clipboard.writeText(url).then(() => showDialog("URL copied to clipboard", url, true))
      .catch((failure) => showDialog("Failed to copy URL to clipboard", String(failure), true));
  }, [result, showDialog]);

  const shareDefinition = useMemo(() => result ? appliedQueryForShare(result) : null, [result]);
  const appliedType = result?.props.type as PlaceholderType | undefined;
  const appliedColumns = result?.props.columns;
  const appliedPeriod = useMemo(() => appliedType && appliedColumns && !contextual ? getComparisonPeriod({ type: appliedType, columns: appliedColumns }) : undefined, [appliedType, appliedColumns, contextual]);
  const stagePeriod = useCallback((next: ComparisonDefinition) => {
    if (!shareDefinition) return;
    const definition = { ...asDraft(shareDefinition), ...next };
    generateDefinition(definition, true);
  }, [shareDefinition, generateDefinition]);
  const canGenerate = !load || editorSeed != null;
  const comparisonHref = load && !contextual && result?.props.type === "DBNation" && Object.keys(result.props.selection).length === 1
    ? rosterHref(result.props.selection[""]) : null;
  const BuilderView = builderChrome?.View;
  return (
    <div className="min-w-0 space-y-1">
      {editorSeed && <div className="rounded-md border border-border bg-card px-2 py-1.5">
        <Suspense fallback={<Loading size={3} variant="ripple" />}><LazyPlaceholderTabs key={editorSeed.revision} defType={editorSeed.draft.type} defSelection={editorSeed.draft.selection}
          defColumns={editorSeed.draft.columns} defSort={editorSeed.draft.sort} defColumnRenderers={editorSeed.draft.columnRenderers}
          onDraftChange={setInlineDraft} syncUrl={false} lockType={Boolean(liveProps.presentation?.editSelection)} /></Suspense>
      </div>}
      {BuilderView && builderChrome ? <BuilderView {...builderChrome.props} applied={shareDefinition ? asDraft(shareDefinition) : null}
        pending={pending} changed={changed} generate={submit} generateDefinition={generateDefinition} restoreApplied={editApplied} refreshApplied={refreshApplied} /> :
      <div className="flex flex-wrap items-center gap-1.5">
        {appliedPeriod && shareDefinition && (editorSeed ? <span className="text-xs text-muted-foreground">Showing {appliedPeriod.name} · {comparisonPeriodLabel(appliedPeriod)}</span> : <Suspense fallback={null}><LazyComparisonPeriod definition={asDraft(shareDefinition)} onApply={stagePeriod} applyLabel="Generate Table" disabled={pending} /></Suspense>)}
        {canGenerate && <Button variant="destructive" size="sm" onClick={submit} disabled={pending}>Generate Table</Button>}
        {pending && <span role="status" className="inline-flex items-center gap-1 text-xs text-muted-foreground"><Loading size={3} variant="ripple" /> Generating…</span>}
        {changed && result && <span className="text-xs text-muted-foreground">Unapplied changes · Showing {result.props.type.replace(/^DB/, "")}: {result.props.selection[""]}</span>}
        {editorSeed && <Button variant="ghost" size="sm" onClick={closeEditor}>Close editor</Button>}
      </div>}
      {error && <div role="alert" className="text-sm text-destructive">{error} {result ? "Previous result retained." : ""}
        {!canGenerate && <Button variant="outline" size="sm" disabled={pending} onClick={retry}>Try again</Button>}
      </div>}
      {result && resultProps && shareDefinition && <LoadedTableSurface
        key={result.props.type}
        table={table}
        applied={result}
        tableProps={resultProps}
        comparisonPeriod={appliedPeriod}
        load={directEdits}
        showFilters={!contextual || !!liveProps.presentation?.fixedVisibleColumns}
        pending={pending}
        fixedColumns={liveProps.presentation?.fixedVisibleColumns ? new Map(liveProps.presentation.fixedVisibleColumns.map(key => [key, liveProps.columns.get(key) ?? null])) : contextual ? liveProps.columns : undefined}
        applyCustomization={applyCustomization}
        setSortState={setSortState}
        leadingActions={<>
          {!builderChrome && !liveProps.presentation?.fixedSelection && (load && contextual ? <Button variant="outline" size="sm" asChild><Link to={`${process.env.BASE_PATH}custom_table?${querySignature(appliedQueryForShare(result))}`}>Edit Table</Link></Button>
            : <Button variant="outline" size="sm" onClick={editApplied}>{liveProps.presentation?.editSelection ? "Edit selection" : "Edit Table"}</Button>)}
          {load && !builderChrome && <Button variant="ghost" size="sm" disabled={pending} onClick={refreshApplied} aria-label="Refresh" title="Refresh"><RefreshCw size={14}/><span className="hidden sm:inline">Refresh</span></Button>}
          {comparisonHref && <Button asChild size="sm" variant="ghost"><Link to={comparisonHref}>Compare nations</Link></Button>}
          <Suspense fallback={null}><LazyGoogleSheets type={result.props.type} selection={result.props.selection} columns={shareDefinition.columns} /></Suspense>
          <Button variant="outline" size="sm" onClick={copy} aria-label="Share" title="Share"><Share2 size={14}/><span className="hidden sm:inline">Share</span></Button>
        </>}
      />}
    </div>
  );
}
