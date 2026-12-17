import {
    clearRowSelection,
    toggleAllFilteredRows,
    toggleRowSelection,
} from "./selection";
import {
    createTableControllerState,
    getAlwaysVisibleColumnKeys,
    getColumnByKey,
    normalizeColumnOrderKeys,
    normalizeTableControllerState,
    normalizeVisibleColumnKeys,
} from "./state";
import { getSortItems } from "./types";
import type {
    TableBootstrapResult,
    TableControllerState,
    TablePageSize,
    TableQueryState,
    TableRowId,
    TableViewport,
} from "./types";

function getDefaultSortDirection(sortable: false | "text" | "number" | "date"):
    | "asc"
    | "desc" {
    return sortable === "text" ? "asc" : "desc";
}

export function initializeTableController(
    bootstrap: TableBootstrapResult,
    overrides?: Partial<TableControllerState> | Partial<TableQueryState> | null,
): TableControllerState {
    return createTableControllerState(bootstrap, overrides);
}

export function reconcileTableController(
    bootstrap: TableBootstrapResult,
    state: TableControllerState,
): TableControllerState {
    return normalizeTableControllerState(bootstrap, state);
}

export function toggleTableSort(
    bootstrap: TableBootstrapResult,
    state: TableControllerState,
    columnKey: string,
): TableControllerState {
    const column = getColumnByKey(bootstrap, columnKey);
    if (!column || column.sortable === false) return state;

    const primary = getSortItems(state.sort)[0];
    const nextSort: { key: string; dir: "asc" | "desc" } =
        primary?.key === columnKey
            ? {
                  key: columnKey,
                  dir: primary.dir === "asc" ? "desc" : "asc",
              }
            : {
                  key: columnKey,
                  dir: getDefaultSortDirection(column.sortable),
              };

    return normalizeTableControllerState(bootstrap, {
        ...state,
        sort: nextSort,
        pageIndex: 0,
        viewport: state.pageSize === "all" ? { start: 0, end: 0 } : undefined,
    });
}

export function setTableFilter(
    bootstrap: TableBootstrapResult,
    state: TableControllerState,
    columnKey: string,
    value: string,
): TableControllerState {
    const normalizedValue = value.trim();
    const currentValue = state.filters[columnKey] ?? "";
    if (normalizedValue === currentValue) return state;

    const filters = { ...state.filters };
    if (!normalizedValue) delete filters[columnKey];
    else filters[columnKey] = normalizedValue;

    return normalizeTableControllerState(bootstrap, {
        ...state,
        filters,
        pageIndex: 0,
        viewport: state.pageSize === "all" ? { start: 0, end: 0 } : undefined,
    });
}

export function setTablePageIndex(
    bootstrap: TableBootstrapResult,
    state: TableControllerState,
    pageIndex: number,
): TableControllerState {
    const nextPageIndex = Math.max(0, Math.floor(pageIndex));
    if (nextPageIndex === state.pageIndex) return state;

    return normalizeTableControllerState(bootstrap, {
        ...state,
        pageIndex: nextPageIndex,
    });
}

export function setTablePageSize(
    bootstrap: TableBootstrapResult,
    state: TableControllerState,
    pageSize: TablePageSize,
): TableControllerState {
    if (pageSize === state.pageSize) return state;

    return normalizeTableControllerState(bootstrap, {
        ...state,
        pageSize,
        pageIndex: 0,
        viewport: pageSize === "all" ? { start: 0, end: 0 } : undefined,
    });
}

export function setTableViewport(
    bootstrap: TableBootstrapResult,
    state: TableControllerState,
    viewport: TableViewport,
): TableControllerState {
    if (state.pageSize !== "all") return state;
    if (
        state.viewport?.start === viewport.start &&
        state.viewport?.end === viewport.end
    ) {
        return state;
    }

    return normalizeTableControllerState(bootstrap, {
        ...state,
        viewport,
    });
}

export function toggleTableColumnVisibility(
    bootstrap: TableBootstrapResult,
    state: TableControllerState,
    columnKey: string,
): TableControllerState {
    const column = getColumnByKey(bootstrap, columnKey);
    if (!column) return state;
    if (column.alwaysVisible) return state;

    const visible = new Set(state.visibleColumnKeys);
    if (visible.has(columnKey)) visible.delete(columnKey);
    else visible.add(columnKey);

    const nextVisible = normalizeVisibleColumnKeys(
        bootstrap,
        Array.from(visible),
        getAlwaysVisibleColumnKeys(bootstrap),
    );

    return normalizeTableControllerState(bootstrap, {
        ...state,
        visibleColumnKeys: nextVisible,
    });
}

export function showAllTableColumns(
    bootstrap: TableBootstrapResult,
    state: TableControllerState,
): TableControllerState {
    return normalizeTableControllerState(bootstrap, {
        ...state,
        visibleColumnKeys: bootstrap.columns.map((column) => column.key),
    });
}

export function hideAllTableColumns(
    bootstrap: TableBootstrapResult,
    state: TableControllerState,
): TableControllerState {
    return normalizeTableControllerState(bootstrap, {
        ...state,
        visibleColumnKeys: getAlwaysVisibleColumnKeys(bootstrap),
    });
}

export function moveTableColumn(
    bootstrap: TableBootstrapResult,
    state: TableControllerState,
    columnKey: string,
    delta: -1 | 1,
): TableControllerState {
    const order = normalizeColumnOrderKeys(bootstrap, state.columnOrderKeys);
    const index = order.indexOf(columnKey);
    if (index < 0) return state;

    const nextIndex = index + delta;
    if (nextIndex < 0 || nextIndex >= order.length) return state;

    const nextOrder = [...order];
    const [moved] = nextOrder.splice(index, 1);
    nextOrder.splice(nextIndex, 0, moved);

    return normalizeTableControllerState(bootstrap, {
        ...state,
        columnOrderKeys: nextOrder,
    });
}

export function moveTableColumnToIndex(
    bootstrap: TableBootstrapResult,
    state: TableControllerState,
    columnKey: string,
    targetIndex: number,
): TableControllerState {
    const order = normalizeColumnOrderKeys(bootstrap, state.columnOrderKeys);
    const index = order.indexOf(columnKey);
    if (index < 0) return state;

    const boundedTargetIndex = Math.max(0, Math.min(order.length - 1, targetIndex));
    if (index === boundedTargetIndex) return state;

    const nextOrder = [...order];
    const [moved] = nextOrder.splice(index, 1);
    nextOrder.splice(boundedTargetIndex, 0, moved);

    return normalizeTableControllerState(bootstrap, {
        ...state,
        columnOrderKeys: nextOrder,
    });
}

export function toggleTableRowExpanded(
    bootstrap: TableBootstrapResult,
    state: TableControllerState,
    rowId: TableRowId,
): TableControllerState {
    const expanded = new Set(state.expandedRowIds);
    if (expanded.has(rowId)) expanded.delete(rowId);
    else expanded.add(rowId);

    return normalizeTableControllerState(bootstrap, {
        ...state,
        expandedRowIds: Array.from(expanded),
    });
}

export function toggleTableRowSelection(
    bootstrap: TableBootstrapResult,
    state: TableControllerState,
    orderedRowIds: TableRowId[],
    rowId: TableRowId,
    shiftKey: boolean,
): TableControllerState {
    return normalizeTableControllerState(
        bootstrap,
        toggleRowSelection(state, orderedRowIds, rowId, shiftKey),
    );
}

export function toggleAllTableFilteredRows(
    bootstrap: TableBootstrapResult,
    state: TableControllerState,
    filteredRowIds: TableRowId[],
): TableControllerState {
    return normalizeTableControllerState(
        bootstrap,
        toggleAllFilteredRows(state, filteredRowIds),
    );
}

export function clearTableSelection(
    bootstrap: TableBootstrapResult,
    state: TableControllerState,
): TableControllerState {
    return normalizeTableControllerState(bootstrap, clearRowSelection(state));
}

export function areAllFilteredRowsSelected(
    state: TableControllerState,
    filteredRowIds: TableRowId[],
): boolean {
    if (filteredRowIds.length === 0) return false;
    const selected = new Set(state.selectedRowIds);
    return filteredRowIds.every((rowId) => selected.has(rowId));
}

export function getOrderedVisibleTableColumnKeys(
    bootstrap: TableBootstrapResult,
    state: TableControllerState,
): string[] {
    const visible = new Set(state.visibleColumnKeys);
    return normalizeColumnOrderKeys(bootstrap, state.columnOrderKeys).filter(
        (key) => visible.has(key),
    );
}
