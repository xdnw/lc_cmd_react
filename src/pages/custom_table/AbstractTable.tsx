import React, { type ReactNode, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ErrorBoundary } from "react-error-boundary";
import { Link } from "react-router-dom";
import { useQueryClient, useSuspenseQuery, type UseSuspenseQueryOptions } from "@tanstack/react-query";

import { renderEndpointFallback } from "@/components/api/bulkwrapper";
import { useDialog } from "@/components/layout/DialogContext";
import Loading from "@/components/ui/loading";
import { Button } from "@/components/ui/button";
import { CopyToClipboardTextArea } from "@/components/ui/copytoclipboard";
import type { QueryResult } from "@/lib/BulkQuery";
import type { WebTable, WebTableError } from "@/lib/apitypes";
import { TABLE } from "@/lib/endpoints";
import type { JSONValue } from "@/lib/internaltypes";
import { singleQueryOptions, suspenseQueryOptions } from "@/lib/queries";
import { GoogleSheets } from "./TableWithExports";
import { TableToolbar, type TableColumnCustomization, type TableColumnCustomizationItem } from "./TableToolbar";
import {
  DataTable,
  type ClientColumnOverlay,
  type ConfigColumns,
  type DataTableHandle,
  type DataTableStateSnapshot,
  type ObjectColumnRender,
  type OrderIdx,
  type TableRenderModel,
  type TableRowSelection,
} from "./DataTable";
import {
  createLegacyWebTableAdapter,
  createWebTableColumnsInfo,
} from "./legacyTableAdapter";
import {
  formatColName,
  getConfigColumnId,
  getQueryString,
  normalizePlaceholderColumnExpression,
  remapSortByColumnIds,
  toPlaceholderColumnId,
  toSelAndModifierString,
  type PlaceholderType,
} from "./table_util";
import { useDeepState } from "@/utils/StateUtil";

export type TableProps = {
  type: string;
  selection: { [key: string]: string };
  columns: Map<string, string | null>;
  sort: OrderIdx | OrderIdx[] | undefined;
  clientColumns?: ClientColumnOverlay[];
  columnRenderers?: Record<string, string | ObjectColumnRender>;
  transformRows?: (rows: JSONValue[][]) => JSONValue[][];
  rowClassName?: (row: JSONValue[], rowIdx: number) => string | undefined;
  indexCellRenderer?: (context: { row: JSONValue[]; rowIdx: number; rowNumber: number }) => ReactNode;
  indexColumnWidth?: number;
  onRowsRendered?: (rows: JSONValue[][]) => void;
  onColumnsLoaded?: (columns: ConfigColumns[]) => void;
  rowSelection?: TableRowSelection;
};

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

function areColumnsEquivalent(left: ConfigColumns[], right: ConfigColumns[]): boolean {
  if (left === right) {
    return true;
  }

  if (left.length !== right.length) {
    return false;
  }

  return left.every((column, index) => {
    const other = right[index];
    return getConfigColumnId(column) === getConfigColumnId(other)
      && column.title === other.title
      && column.index === other.index
      && column.key === other.key
      && column.source === other.source
      && column.width === other.width
      && column.sortable === other.sortable
      && column.editable === other.editable
      && column.draggable === other.draggable
      && column.exportable === other.exportable
      && column.hideOnMobile === other.hideOnMobile
      && column.cellClassName === other.cellClassName
      && column.headerCellClassName === other.headerCellClassName
      && column.render === other.render;
  });
}

function areColumnIdListsEqual(left: readonly string[], right: readonly string[]): boolean {
  if (left.length !== right.length) {
    return false;
  }

  return left.every((columnId, index) => columnId === right[index]);
}

function mergeColumnsState(
  current: ConfigColumns[],
  next: ConfigColumns[],
  previousSourceColumnIds: readonly string[],
  nextSourceColumnIds: readonly string[],
): ConfigColumns[] {
  if (current.length === 0) {
    return next;
  }

  const sourceStructureChanged = !areColumnIdListsEqual(previousSourceColumnIds, nextSourceColumnIds);
  const nextById = new Map(next.map((column) => [getConfigColumnId(column) ?? `column:${column.index}`, column]));
  const mergedColumns: ConfigColumns[] = [];

  for (const currentColumn of current) {
    const columnId = getConfigColumnId(currentColumn) ?? `column:${currentColumn.index}`;
    const nextColumn = nextById.get(columnId);
    if (!nextColumn) {
      continue;
    }

    mergedColumns.push({
      ...nextColumn,
      title: currentColumn.title,
    });
    nextById.delete(columnId);
  }

  if (sourceStructureChanged && nextById.size > 0) {
    for (const nextColumn of next) {
      const columnId = getConfigColumnId(nextColumn) ?? `column:${nextColumn.index}`;
      if (!nextById.has(columnId)) {
        continue;
      }

      mergedColumns.push(nextColumn);
      nextById.delete(columnId);
    }
  }

  return areColumnsEquivalent(current, mergedColumns) ? current : mergedColumns;
}

function useLoadedTableModel(options: {
  webTable: WebTable;
  columns: Map<string, string | null>;
  clientColumns?: ClientColumnOverlay[];
  columnRenderers?: Record<string, string | ObjectColumnRender>;
  columnOrder?: string[];
  rowClassName?: TableProps["rowClassName"];
  rowSelection?: TableProps["rowSelection"];
  transformRows?: TableProps["transformRows"];
}) {
  const rows = useMemo(() => {
    const rawRows = (options.webTable.cells.slice(1) as JSONValue[][]);
    return options.transformRows ? options.transformRows([...rawRows]) : rawRows;
  }, [options.transformRows, options.webTable.cells]);

  const sourceColumnsInfo = useMemo(() => createWebTableColumnsInfo({
    webTable: options.webTable,
    requestedColumns: options.columns,
    clientColumns: options.clientColumns,
    columnRenderers: options.columnRenderers,
    columnOrder: options.columnOrder,
  }), [options.clientColumns, options.columnOrder, options.columnRenderers, options.columns, options.webTable]);

  const [columnsInfo, setColumnsInfo] = useState<ConfigColumns[]>(sourceColumnsInfo);
  const sourceColumnIdsRef = useRef(sourceColumnsInfo.map((column) => getConfigColumnId(column) ?? `column:${column.index}`));

  useEffect(() => {
    const nextSourceColumnIds = sourceColumnsInfo.map((column) => getConfigColumnId(column) ?? `column:${column.index}`);
    const previousSourceColumnIds = sourceColumnIdsRef.current;
    sourceColumnIdsRef.current = nextSourceColumnIds;
    setColumnsInfo((current) => mergeColumnsState(current, sourceColumnsInfo, previousSourceColumnIds, nextSourceColumnIds));
  }, [sourceColumnsInfo]);

  const model = useMemo<TableRenderModel>(() => createLegacyWebTableAdapter({
    rows,
    columnsInfo,
    clientColumns: options.clientColumns,
    rowClassName: options.rowClassName,
    getRowId: options.rowSelection?.getRowId,
  }), [columnsInfo, options.clientColumns, options.rowClassName, options.rowSelection?.getRowId, rows]);

  return {
    columnsInfo,
    setColumnsInfo,
    model,
    errors: options.webTable.errors ?? [],
  };
}

function SharedTableSurface({
  table,
  type,
  columns,
  sortState,
  setColumns,
  setColumnOrder,
  setSortState,
  setColumnRenderers,
  sourceSelection,
  rowSelection,
  rowClassName,
  indexCellRenderer,
  indexColumnWidth,
  onRowsRendered,
  onColumnsLoaded,
  leadingActions,
  model,
  columnsInfo,
  setColumnsInfo,
  load,
}: {
  table: React.RefObject<DataTableHandle | null>;
  type: string;
  columns: Map<string, string | null>;
  sortState: OrderIdx | OrderIdx[] | undefined;
  setColumns: (columns: Map<string, string | null>) => void;
  setColumnOrder: (columnOrder: string[] | undefined) => void;
  setSortState: (sort: OrderIdx | OrderIdx[] | undefined) => void;
  setColumnRenderers: (renderers: TableProps["columnRenderers"] | undefined) => void;
  sourceSelection?: { value: string; label?: string };
  rowSelection?: TableRowSelection;
  rowClassName?: TableProps["rowClassName"];
  indexCellRenderer?: TableProps["indexCellRenderer"];
  indexColumnWidth?: number;
  onRowsRendered?: TableProps["onRowsRendered"];
  onColumnsLoaded?: TableProps["onColumnsLoaded"];
  leadingActions?: ReactNode;
  model: TableRenderModel;
  columnsInfo: ConfigColumns[];
  setColumnsInfo: (columns: ConfigColumns[]) => void;
  load: boolean;
}) {
  const [snapshot, setSnapshot] = useState<DataTableStateSnapshot | undefined>(undefined);
  const placeholderType = type as PlaceholderType;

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
      const rawTitle = isPlaceholderColumn
        ? (column.key ? (columns.get(column.key) ?? null) : null)
        : column.title;

      return {
        id: columnId,
        source: isPlaceholderColumn ? "placeholder" : "client",
        title: column.title,
        rawTitle,
        value: column.key,
        valueEditable: isPlaceholderColumn,
        titleEditable: isPlaceholderColumn,
        removable: isPlaceholderColumn,
      };
    })
    .filter((column): column is TableColumnCustomizationItem => Boolean(column)), [columns]);

  const currentCustomizationItems = useMemo(() => buildCustomizationItems(columnsInfo), [buildCustomizationItems, columnsInfo]);

  const commitCustomization = useCallback((nextItems: TableColumnCustomizationItem[]) => {
    const previousPlaceholderItems = currentCustomizationItems.filter((item) => item.source === "placeholder");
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

    const nextColumns = new Map<string, string | null>(nextPlaceholderDrafts.map((entry) => [entry.value, entry.alias]));
    const previousPlaceholderKeys = Array.from(columns.keys());
    const nextPlaceholderKeys = Array.from(nextColumns.keys());
    const placeholderStructureChanged = previousPlaceholderKeys.length !== nextPlaceholderKeys.length
      || previousPlaceholderKeys.some((key, index) => nextPlaceholderKeys[index] !== key);
    const nextSort = remapSortByColumnIds(
      sortState,
      previousPlaceholderItems.map((item) => item.id),
      nextPlaceholderItems.map((item) => item.id),
    );
    const persistedIdByDraftId = new Map(nextPlaceholderDrafts.map((entry) => [entry.itemId, entry.persistedId]));
    const nextColumnOrder = nextItems.map((item) => item.source !== "placeholder" ? item.id : (persistedIdByDraftId.get(item.id) ?? item.id));

    setColumns(nextColumns);
    setColumnOrder(nextColumnOrder);
    setSortState(nextSort);

    if (placeholderStructureChanged) {
      setColumnRenderers(undefined);
      return;
    }

    const currentColumnsById = new Map(columnsInfo.map((column) => [getConfigColumnId(column), column]));
    const nextColumnsInfo = nextItems
      .map((item) => {
        const column = currentColumnsById.get(item.id);
        if (!column) {
          return null;
        }

        const nextTitle = item.source === "placeholder"
          ? (item.rawTitle?.trim() || formatColName(item.value ?? column.key ?? column.title))
          : column.title;

        return {
          ...column,
          title: nextTitle,
        } satisfies ConfigColumns;
      })
      .filter((column): column is ConfigColumns => Boolean(column));

    setColumnsInfo(nextColumnsInfo);
  }, [columns, columnsInfo, currentCustomizationItems, setColumnOrder, setColumnRenderers, setColumns, setColumnsInfo, setSortState, sortState]);

  const columnCustomization: TableColumnCustomization | undefined = load ? {
    items: currentCustomizationItems,
    composer: {
      placeholderType,
    },
    onApply: commitCustomization,
  } : undefined;

  const handleColumnsReorderCommitted = useCallback((_sourceColumnId: string, _targetColumnId: string, nextColumns: ConfigColumns[]) => {
    if (!columnCustomization) {
      return;
    }

    commitCustomization(buildCustomizationItems(nextColumns));
  }, [buildCustomizationItems, columnCustomization, commitCustomization]);

  return (
    <>
      <TableToolbar
        exportState={snapshot}
        sourceSelection={sourceSelection}
        rowSelection={rowSelection}
        columnCustomization={columnCustomization}
        leadingActions={leadingActions}
      />
      <DataTable
        table={table}
        model={model}
        sort={sortState}
        searchSet={new Set<number>()}
        rowClassName={rowClassName}
        indexCellRenderer={indexCellRenderer}
        indexColumnWidth={indexColumnWidth}
        onRowsRendered={onRowsRendered}
        rowSelection={rowSelection}
        setColumns={setColumnsInfo}
        setSort={setSortState}
        onColumnsReorderCommitted={columnCustomization ? handleColumnsReorderCommitted : undefined}
        onSnapshotChange={setSnapshot}
      />
    </>
  );
}

function LoadedTableSurface({
  table,
  tableProps,
  columnOrder,
  load,
  sourceSelection,
  leadingActions,
  webTable,
  showErrorsProvided,
  setColumns,
  setColumnOrder,
  setSortState,
  setColumnRenderers,
}: {
  table: React.RefObject<DataTableHandle | null>;
  tableProps: TableProps;
  columnOrder?: string[];
  load: boolean;
  sourceSelection?: { value: string; label?: string };
  leadingActions?: ReactNode;
  webTable: WebTable;
  showErrorsProvided: (errors: WebTableError[]) => void;
  setColumns: (columns: Map<string, string | null>) => void;
  setColumnOrder: (columnOrder: string[] | undefined) => void;
  setSortState: (sort: OrderIdx | OrderIdx[] | undefined) => void;
  setColumnRenderers: (renderers: TableProps["columnRenderers"] | undefined) => void;
}) {
  const { showDialog } = useDialog();
  const { columnsInfo, setColumnsInfo, model, errors } = useLoadedTableModel({
    webTable,
    columns: tableProps.columns,
    clientColumns: tableProps.clientColumns,
    columnRenderers: tableProps.columnRenderers,
    columnOrder,
    rowClassName: tableProps.rowClassName,
    rowSelection: tableProps.rowSelection,
    transformRows: tableProps.transformRows,
  });

  const showErrors = useCallback(() => {
    if (errors.length > 0) {
      showErrorsProvided(errors);
      return;
    }

    showDialog("No errors", "No errors to display", true);
  }, [errors, showDialog, showErrorsProvided]);

  const errorsButton = useMemo(() => (
    <Button
      variant="outline"
      size="sm"
      className={`me-1 ${errors.length === 0 ? "hidden" : ""}`}
      onClick={showErrors}
    >
      View {errors.length} Errors
    </Button>
  ), [errors.length, showErrors]);

  const url = useMemo(() => `${process.env.BASE_PATH}custom_table?${getQueryString({
    type: tableProps.type,
    selAndModifiers: tableProps.selection,
    columns: tableProps.columns,
    sort: tableProps.sort,
  })}`, [tableProps.columns, tableProps.selection, tableProps.sort, tableProps.type]);

  return (
    <>
      <Button variant="outline" size="sm" className="me-1" asChild><Link to={url}>Edit Table</Link></Button>
      <SharedTableSurface
        table={table}
        type={tableProps.type}
        columns={tableProps.columns}
        sortState={tableProps.sort}
        setColumns={setColumns}
        setColumnOrder={setColumnOrder}
        setSortState={setSortState}
        setColumnRenderers={setColumnRenderers}
        sourceSelection={sourceSelection}
        rowSelection={tableProps.rowSelection}
        rowClassName={tableProps.rowClassName}
        indexCellRenderer={tableProps.indexCellRenderer}
        indexColumnWidth={tableProps.indexColumnWidth}
        onRowsRendered={tableProps.onRowsRendered}
        onColumnsLoaded={tableProps.onColumnsLoaded}
        leadingActions={<>{leadingActions}{errorsButton}</>}
        model={model}
        columnsInfo={columnsInfo}
        setColumnsInfo={setColumnsInfo}
        load={load}
      />
    </>
  );
}

export function AbstractTableWithButtons({ getTableProps, load }: {
  getTableProps: () => TableProps;
  load: boolean;
}) {
  const table = useRef<DataTableHandle>(null);
  const { showDialog } = useDialog();

  const initialTablePropsRef = useRef<TableProps | null>(null);
  if (initialTablePropsRef.current === null) {
    initialTablePropsRef.current = getTableProps();
  }
  const initialTableProps = initialTablePropsRef.current;

  const [type, setType] = useDeepState<string | null>(initialTableProps.type);
  const [selection, setSelection] = useDeepState<{ [key: string]: string }>(initialTableProps.selection);
  const [columns, setColumns] = useDeepState<Map<string, string | null>>(initialTableProps.columns);
  const [sortState, setSortState] = useDeepState<OrderIdx | OrderIdx[] | undefined>(initialTableProps.sort);
  const [clientColumns, setClientColumns] = useState<ClientColumnOverlay[]>(initialTableProps.clientColumns ?? []);
  const [columnRenderers, setColumnRenderers] = useState<TableProps["columnRenderers"]>(() => initialTableProps.columnRenderers);
  const [transformRows, setTransformRows] = useState<TableProps["transformRows"]>(() => initialTableProps.transformRows);
  const [rowClassName, setRowClassName] = useState<TableProps["rowClassName"]>(() => initialTableProps.rowClassName);
  const [indexCellRenderer, setIndexCellRenderer] = useState<TableProps["indexCellRenderer"]>(() => initialTableProps.indexCellRenderer);
  const [indexColumnWidth, setIndexColumnWidth] = useState<TableProps["indexColumnWidth"]>(() => initialTableProps.indexColumnWidth);
  const [onRowsRendered, setOnRowsRendered] = useState<TableProps["onRowsRendered"]>(() => initialTableProps.onRowsRendered);
  const [onColumnsLoaded, setOnColumnsLoaded] = useState<TableProps["onColumnsLoaded"]>(() => initialTableProps.onColumnsLoaded);
  const [rowSelection, setRowSelection] = useState<TableProps["rowSelection"]>(() => initialTableProps.rowSelection);
  const [columnOrder, setColumnOrder] = useState<string[] | undefined>(undefined);
  const loadSourceSignatureRef = useRef<string | null>(null);

  const getLoadSourceSignature = useCallback((props: TableProps) => JSON.stringify({
    type: props.type,
    selection: toSelAndModifierString(props.selection),
    columns: Array.from(props.columns.entries()),
    sort: props.sort,
  }), []);

  if (loadSourceSignatureRef.current === null) {
    loadSourceSignatureRef.current = getLoadSourceSignature(initialTableProps);
  }

  const applyDynamicTableProps = useCallback((props: TableProps) => {
    setClientColumns(props.clientColumns ?? []);
    setColumnRenderers(props.columnRenderers);
    setTransformRows(() => props.transformRows);
    setRowClassName(() => props.rowClassName);
    setIndexCellRenderer(() => props.indexCellRenderer);
    setIndexColumnWidth(props.indexColumnWidth);
    setOnRowsRendered(() => props.onRowsRendered);
    setOnColumnsLoaded(() => props.onColumnsLoaded);
    setRowSelection(() => props.rowSelection);
  }, []);

  const applyTableProps = useCallback((props: TableProps) => {
    setType(props.type);
    setSelection(props.selection);
    setColumns(props.columns);
    setSortState(props.sort);
    applyDynamicTableProps(props);
  }, [applyDynamicTableProps, setColumns, setSelection, setSortState, setType]);

  const captureLiveTableProps = useCallback(() => {
    const props = getTableProps();
    applyTableProps(props);
    return props;
  }, [applyTableProps, getTableProps]);

  useEffect(() => {
    if (!load) {
      return;
    }

    const props = getTableProps();
    applyDynamicTableProps(props);
    const nextSourceSignature = getLoadSourceSignature(props);
    if (nextSourceSignature === loadSourceSignatureRef.current) {
      return;
    }

    loadSourceSignatureRef.current = nextSourceSignature;
    setType(props.type);
    setSelection(props.selection);
    setColumns(props.columns);
    setSortState((current) => areSortsEquivalent(current, props.sort) ? current : props.sort);
    setColumnOrder(undefined);
  }, [applyDynamicTableProps, getLoadSourceSignature, getTableProps, load, setColumns, setSelection, setSortState, setType]);

  const highlightRowOrColumn = useCallback((_col?: number, _row?: number) => {
    const tableElement = table.current?.element;
    const elemsWithRed = tableElement?.querySelectorAll(".bg-red-500") ?? [];
    for (const element of elemsWithRed) {
      element.classList.remove("bg-red-500");
    }
  }, []);

  const copy = useCallback(() => {
    const current = { type, selection, columns, sort: sortState };
    if (!current.type) {
      showDialog("Failed to copy URL", "Table type is missing.", true);
      return;
    }

    const baseUrlWithoutPath = `${window.location.protocol}//${window.location.host}`;
    const url = `${baseUrlWithoutPath}${process.env.BASE_PATH}#/view_table?${encodeURIComponent(getQueryString({
      type: current.type,
      selAndModifiers: current.selection,
      columns: current.columns,
      sort: current.sort,
    }))}`;
    navigator.clipboard.writeText(url).then(() => {
      showDialog("URL copied to clipboard", url, true);
    }).catch((error) => {
      showDialog("Failed to copy URL to clipboard", String(error), true);
    });
  }, [columns, selection, showDialog, sortState, type]);

  const exportsComponent = useMemo(() => {
    if (!type || !selection || !columns) {
      return null;
    }

    return (
      <GoogleSheets
        type={type}
        selection={selection}
        columns={columns}
      />
    );
  }, [columns, selection, type]);

  const sourceSelection = useMemo(() => {
    const selectionText = toSelAndModifierString(selection);
    if (!selectionText) {
      return undefined;
    }

    return {
      value: selectionText,
      label: "Copy source selection",
    };
  }, [selection]);

  const shareButton = useMemo(() => (
    <Button variant="outline" size="sm" className="me-1" onClick={copy}>Share</Button>
  ), [copy]);

  const highlightError = useCallback((event: React.MouseEvent<HTMLButtonElement>) => {
    const col = parseInt(event.currentTarget.dataset.col ?? "0", 10) - 1;
    const row = parseInt(event.currentTarget.dataset.row ?? "0", 10) - 1;
    highlightRowOrColumn(col, row);
  }, [highlightRowOrColumn]);

  const showErrorsProvided = useCallback((errors: WebTableError[]) => {
    const title = errors.length > 0 ? "Errors updating table" : "No errors";
    const body = errors.length > 0 ? <>
      Errors updating the table may prevent some data from being displayed.
      Click the buttons below to highlight the errors in the table.
      {errors.map((error, index) => (
        <Button key={index} data-col={error.col} data-row={error.row} variant="destructive" className="my-1 h-auto wrap-break-word w-full justify-start size-sm whitespace-normal" onClick={highlightError}>
          [col:{(error.col ?? 0) + 1}{error.row ? `row:${error.row + 1}` : ""}] {error.msg}
        </Button>
      ))}
    </> : "No errors";
    showDialog(title, body);
  }, [highlightError, showDialog]);

  const currentTableProps = useMemo<TableProps>(() => ({
    type: type ?? "",
    selection,
    columns,
    sort: sortState,
    clientColumns,
    columnRenderers,
    transformRows,
    rowClassName,
    indexCellRenderer,
    indexColumnWidth,
    onRowsRendered,
    onColumnsLoaded,
    rowSelection,
  }), [clientColumns, columnRenderers, columns, indexCellRenderer, indexColumnWidth, onColumnsLoaded, onRowsRendered, rowClassName, rowSelection, selection, sortState, transformRows, type]);

  const leadingActions = useMemo(() => <>{exportsComponent}{shareButton}</>, [exportsComponent, shareButton]);

  if (load) {
    return (
      <LoadTable
        table={table}
        tableProps={currentTableProps}
        columnOrder={columnOrder}
        sourceSelection={sourceSelection}
        leadingActions={leadingActions}
        showErrorsProvided={showErrorsProvided}
        setColumns={setColumns}
        setColumnOrder={setColumnOrder}
        setSortState={setSortState}
        setColumnRenderers={setColumnRenderers}
      />
    );
  }

  return (
    <DeferTable
      table={table}
      tableProps={currentTableProps}
      columnOrder={columnOrder}
      sourceSelection={sourceSelection}
      leadingActions={leadingActions}
      showErrorsProvided={showErrorsProvided}
      getTableProps={captureLiveTableProps}
      setColumns={setColumns}
      setColumnOrder={setColumnOrder}
      setSortState={setSortState}
      setColumnRenderers={setColumnRenderers}
    />
  );
}

function LoadTable({
  table,
  tableProps,
  columnOrder,
  sourceSelection,
  leadingActions,
  showErrorsProvided,
  setColumns,
  setColumnOrder,
  setSortState,
  setColumnRenderers,
}: {
  table: React.RefObject<DataTableHandle | null>;
  tableProps: TableProps;
  columnOrder?: string[];
  sourceSelection?: { value: string; label?: string };
  leadingActions?: ReactNode;
  showErrorsProvided: (errors: WebTableError[]) => void;
  setColumns: (columns: Map<string, string | null>) => void;
  setColumnOrder: (columnOrder: string[] | undefined) => void;
  setSortState: (sort: OrderIdx | OrderIdx[] | undefined) => void;
  setColumnRenderers: (renderers: TableProps["columnRenderers"] | undefined) => void;
}) {
  const tableQuery = useMemo(() => ({
    type: tableProps.type,
    selection_str: toSelAndModifierString(tableProps.selection)!,
    columns: Array.from(tableProps.columns.keys()),
  }), [tableProps.columns, tableProps.selection, tableProps.type]);
  const fallbackRender = useCallback((fallbackProps: { error: unknown; resetErrorBoundary: () => void }) => renderEndpointFallback({
    ...fallbackProps,
    endpoint: TABLE.endpoint.name,
    query: tableQuery,
  }), [tableQuery]);
  const resetKey = useMemo(() => `${tableProps.type}|${tableQuery.selection_str}|${tableQuery.columns.join("|")}`, [tableProps.type, tableQuery.columns, tableQuery.selection_str]);

  return (
    <ErrorBoundary fallbackRender={fallbackRender} onError={console.error} resetKeys={[resetKey]}>
      <Suspense fallback={<div className="flex min-h-40 items-center justify-center"><Loading variant="ripple" /></div>}>
        <LoadTableContent
          table={table}
          tableProps={tableProps}
          tableQuery={tableQuery}
          columnOrder={columnOrder}
          sourceSelection={sourceSelection}
          leadingActions={leadingActions}
          showErrorsProvided={showErrorsProvided}
          setColumns={setColumns}
          setColumnOrder={setColumnOrder}
          setSortState={setSortState}
          setColumnRenderers={setColumnRenderers}
        />
      </Suspense>
    </ErrorBoundary>
  );
}

function LoadTableContent({
  table,
  tableProps,
  tableQuery,
  columnOrder,
  sourceSelection,
  leadingActions,
  showErrorsProvided,
  setColumns,
  setColumnOrder,
  setSortState,
  setColumnRenderers,
}: {
  table: React.RefObject<DataTableHandle | null>;
  tableProps: TableProps;
  tableQuery: { type: string; selection_str: string; columns: string[] };
  columnOrder?: string[];
  sourceSelection?: { value: string; label?: string };
  leadingActions?: ReactNode;
  showErrorsProvided: (errors: WebTableError[]) => void;
  setColumns: (columns: Map<string, string | null>) => void;
  setColumnOrder: (columnOrder: string[] | undefined) => void;
  setSortState: (sort: OrderIdx | OrderIdx[] | undefined) => void;
  setColumnRenderers: (renderers: TableProps["columnRenderers"] | undefined) => void;
}) {
  const queryOptions: UseSuspenseQueryOptions<QueryResult<WebTable>, Error, QueryResult<WebTable>, readonly unknown[]> = useMemo(() => ({
    ...suspenseQueryOptions(TABLE.endpoint, tableQuery, undefined, 10),
    enabled: true,
  }), [tableQuery]);
  const { data: queryData } = useSuspenseQuery(queryOptions);
  const webTable = queryData.data as WebTable;

  return (
    <LoadedTableSurface
      table={table}
      tableProps={tableProps}
      columnOrder={columnOrder}
      load
      sourceSelection={sourceSelection}
      leadingActions={leadingActions}
      webTable={webTable}
      showErrorsProvided={showErrorsProvided}
      setColumns={setColumns}
      setColumnOrder={setColumnOrder}
      setSortState={setSortState}
      setColumnRenderers={setColumnRenderers}
    />
  );
}

function DeferTable({
  table,
  tableProps,
  columnOrder,
  sourceSelection,
  leadingActions,
  showErrorsProvided,
  getTableProps,
  setColumns,
  setColumnOrder,
  setSortState,
  setColumnRenderers,
}: {
  table: React.RefObject<DataTableHandle | null>;
  tableProps: TableProps;
  columnOrder?: string[];
  sourceSelection?: { value: string; label?: string };
  leadingActions?: ReactNode;
  showErrorsProvided: (errors: WebTableError[]) => void;
  getTableProps: () => TableProps;
  setColumns: (columns: Map<string, string | null>) => void;
  setColumnOrder: (columnOrder: string[] | undefined) => void;
  setSortState: (sort: OrderIdx | OrderIdx[] | undefined) => void;
  setColumnRenderers: (renderers: TableProps["columnRenderers"] | undefined) => void;
}) {
  const { showDialog } = useDialog();
  const queryClient = useQueryClient();
  const [isFetching, setIsFetching] = useState(false);
  const [lastWebTable, setLastWebTable] = useState<WebTable | null>(null);
  const lastBackendSignatureRef = useRef<string | null>(null);

  const onErrorOrNull = useCallback((error: string | Error) => {
    console.error(error);
    const errorMessage = error instanceof Error ? <>
      {error.message}
      <CopyToClipboardTextArea text={error.stack + ""} />
    </> : String(error);
    showDialog("Failed to update table", errorMessage, true);
  }, [showDialog]);

  const getBackendSignature = useCallback((props: Pick<TableProps, "type" | "selection" | "columns">) => JSON.stringify({
    type: props.type,
    selection: toSelAndModifierString(props.selection),
    columns: Array.from(props.columns.keys()),
  }), []);

  const fetchTable = useCallback((props: TableProps) => {
    const params = {
      type: props.type,
      selection_str: toSelAndModifierString(props.selection),
      columns: Array.from(props.columns.keys()),
    } as { type?: string; selection_str?: string; columns?: string[] | string };
    const backendSignature = getBackendSignature(props);
    setIsFetching(true);
    queryClient.fetchQuery(singleQueryOptions(TABLE.endpoint, params, 0)).then(({ data }) => {
      if (!data) {
        onErrorOrNull("No data returned from server");
        return;
      }

      setLastWebTable(data);
      lastBackendSignatureRef.current = backendSignature;
    }).catch((error) => {
      onErrorOrNull(error as Error);
    }).finally(() => {
      setIsFetching(false);
    });
  }, [getBackendSignature, onErrorOrNull, queryClient]);

  const submit = useCallback(() => {
    fetchTable(getTableProps());
  }, [fetchTable, getTableProps]);

  useEffect(() => {
    if (!lastWebTable) {
      return;
    }

    const backendSignature = getBackendSignature(tableProps);
    if (backendSignature === lastBackendSignatureRef.current) {
      return;
    }

    fetchTable(tableProps);
  }, [fetchTable, getBackendSignature, lastWebTable, tableProps]);

  const submitButton = useMemo(() => (
    <Button variant="destructive" size="sm" className="me-1 relative" onClick={submit} disabled={isFetching}>
      <span className="flex w-full items-center justify-center">
        <span className={isFetching ? "invisible" : "visible"}>Generate Table</span>
        {isFetching ? <span className="absolute inset-0 flex items-center justify-center"><Loading size={3} variant="ripple" /></span> : null}
      </span>
    </Button>
  ), [isFetching, submit]);

  return (
    <>
      {submitButton}
      {lastWebTable ? (
        <LoadedTableSurface
          table={table}
          tableProps={tableProps}
          columnOrder={columnOrder}
          load={false}
          sourceSelection={sourceSelection}
          leadingActions={leadingActions}
          webTable={lastWebTable}
          showErrorsProvided={showErrorsProvided}
          setColumns={setColumns}
          setColumnOrder={setColumnOrder}
          setSortState={setSortState}
          setColumnRenderers={setColumnRenderers}
        />
      ) : null}
    </>
  );
}