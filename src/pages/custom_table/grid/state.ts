import { getSortItems, toSortOrder } from "./types";
import type {
    TableBootstrapResult,
    TableColumnDefinition,
    TableControllerState,
    TablePageSize,
    TableQueryState,
    TableRowId,
    TableSortOrder,
    TableViewport,
} from "./types";

export const TABLE_PAGE_SIZE_OPTIONS: TablePageSize[] = [10, 25, 50, 100, "all"];
export const TABLE_SEARCH_FILTER = "$search";
export const TABLE_DEFAULT_PAGE_SIZE: TablePageSize = 10;

function uniqueKeys(values: string[]): string[] {
    const seen = new Set<string>();
    const next: string[] = [];
    for (const value of values) {
        if (seen.has(value)) continue;
        seen.add(value);
        next.push(value);
    }
    return next;
}

function uniqueRowIds(values: TableRowId[]): TableRowId[] {
    const seen = new Set<TableRowId>();
    const next: TableRowId[] = [];
    for (const value of values) {
        if (seen.has(value)) continue;
        seen.add(value);
        next.push(value);
    }
    return next;
}

export function getColumnByKey(
    bootstrap: TableBootstrapResult,
    key: string,
): TableColumnDefinition | undefined {
    return bootstrap.columns.find((column) => column.key === key);
}

export function getAlwaysVisibleColumnKeys(
    bootstrap: TableBootstrapResult,
): string[] {
    return bootstrap.columns
        .filter((column) => column.alwaysVisible)
        .map((column) => column.key);
}

export function normalizeColumnOrderKeys(
    bootstrap: TableBootstrapResult,
    requested: string[] | null | undefined,
): string[] {
    const allKeys = bootstrap.columns.map((column) => column.key);
    const known = new Set(allKeys);
    const order = uniqueKeys((requested ?? []).filter((key) => known.has(key)));
    for (const key of allKeys) {
        if (!order.includes(key)) order.push(key);
    }
    return order;
}

export function normalizeVisibleColumnKeys(
    bootstrap: TableBootstrapResult,
    requested: string[] | null | undefined,
    fallback: string[] | null | undefined = bootstrap.defaultVisibleColumnKeys,
): string[] {
    const known = new Set(bootstrap.columns.map((column) => column.key));
    const alwaysVisible = getAlwaysVisibleColumnKeys(bootstrap);
    const next = uniqueKeys((requested ?? []).filter((key) => known.has(key)));
    if (next.length === 0) {
        next.push(
            ...uniqueKeys((fallback ?? []).filter((key) => known.has(key))),
        );
    }
    for (const key of alwaysVisible) {
        if (!next.includes(key)) next.unshift(key);
    }
    return uniqueKeys(next);
}

export function normalizeFilters(
    bootstrap: TableBootstrapResult,
    filters: Record<string, string> | null | undefined,
): Record<string, string> {
    const next: Record<string, string> = {};
    if (!filters) return next;

    for (const [key, value] of Object.entries(filters)) {
        const column = getColumnByKey(bootstrap, key);
        if (key !== TABLE_SEARCH_FILTER && !column?.filterable) continue;
        const normalized = value.trim();
        if (!normalized) continue;
        next[key] = normalized;
    }

    return next;
}

export function normalizePageSize(value: TablePageSize | null | undefined): TablePageSize {
    return TABLE_PAGE_SIZE_OPTIONS.includes(value ?? TABLE_DEFAULT_PAGE_SIZE)
        ? (value ?? TABLE_DEFAULT_PAGE_SIZE)
        : TABLE_DEFAULT_PAGE_SIZE;
}

export function normalizeSort(
    bootstrap: TableBootstrapResult,
    sort: TableSortOrder | undefined,
): TableSortOrder {
    const seen = new Set<string>();
    return toSortOrder(getSortItems(sort === undefined ? bootstrap.defaultSort : sort).flatMap(item => {
        const column = getColumnByKey(bootstrap, item.key);
        if (!column || column.sortable === false || seen.has(item.key) || (item.dir !== "asc" && item.dir !== "desc")) return [];
        seen.add(item.key);
        return [{ key: column.key, dir: item.dir }];
    }));
}

export function normalizeViewport(
    viewport: TableViewport | null | undefined,
): TableViewport | undefined {
    if (!viewport) return undefined;
    const start = Math.max(0, Math.floor(viewport.start));
    const end = Math.max(start, Math.floor(viewport.end));
    return { start, end };
}

export function normalizeTableControllerState(
    bootstrap: TableBootstrapResult,
    state?: Partial<TableControllerState> | Partial<TableQueryState> | null,
): TableControllerState {
    const pageSize = normalizePageSize(state?.pageSize);
    const visibleColumnKeys = normalizeVisibleColumnKeys(
        bootstrap,
        state?.visibleColumnKeys,
    );
    const columnOrderKeys = normalizeColumnOrderKeys(
        bootstrap,
        state?.columnOrderKeys,
    );

    return {
        sort: normalizeSort(bootstrap, state?.sort),
        filters: normalizeFilters(bootstrap, state?.filters),
        matchingRowIds: state?.matchingRowIds,
        pageIndex: Math.max(0, Math.floor(state?.pageIndex ?? 0)),
        pageSize,
        visibleColumnKeys,
        columnOrderKeys,
        expandedRowIds: uniqueRowIds(state?.expandedRowIds ?? []),
        selectedRowIds: uniqueRowIds(state?.selectedRowIds ?? []),
        viewport: pageSize === "all" ? normalizeViewport(state?.viewport) : undefined,
        selectionAnchorRowId:
            (state as TableControllerState | undefined)?.selectionAnchorRowId ?? null,
    };
}

export function createTableControllerState(
    bootstrap: TableBootstrapResult,
    overrides?: Partial<TableControllerState> | Partial<TableQueryState> | null,
): TableControllerState {
    return normalizeTableControllerState(bootstrap, overrides);
}

export function toTableQueryState(state: TableControllerState): TableQueryState {
    return {
        sort: state.sort,
        filters: { ...state.filters },
        matchingRowIds: state.matchingRowIds,
        pageIndex: state.pageIndex,
        pageSize: state.pageSize,
        visibleColumnKeys: [...state.visibleColumnKeys],
        columnOrderKeys: [...state.columnOrderKeys],
        expandedRowIds: [...state.expandedRowIds],
        selectedRowIds: [...state.selectedRowIds],
        viewport: state.viewport ? { ...state.viewport } : undefined,
    };
}

export function getOrderedColumns(
    bootstrap: TableBootstrapResult,
    state: TableQueryState | TableControllerState,
): TableColumnDefinition[] {
    const order = normalizeColumnOrderKeys(bootstrap, state.columnOrderKeys);
    return order
        .map((key) => getColumnByKey(bootstrap, key))
        .filter((column): column is TableColumnDefinition => !!column);
}

export function getVisibleColumns(
    bootstrap: TableBootstrapResult,
    state: TableQueryState | TableControllerState,
): TableColumnDefinition[] {
    const visible = new Set(
        normalizeVisibleColumnKeys(bootstrap, state.visibleColumnKeys),
    );
    return getOrderedColumns(bootstrap, state).filter((column) =>
        visible.has(column.key),
    );
}

export function getHiddenDetailColumns(
    bootstrap: TableBootstrapResult,
    state: TableQueryState | TableControllerState,
): TableColumnDefinition[] {
    const visible = new Set(
        normalizeVisibleColumnKeys(bootstrap, state.visibleColumnKeys),
    );
    return getOrderedColumns(bootstrap, state).filter(
        (column) => !visible.has(column.key) && column.detailsEligible !== false,
    );
}
