import { getSortItems, toSortOrder, type TablePageSize, type TableQueryState, type TableSort, type TableSortOrder } from "./types";

export type PersistedTableQueryState = Partial<
    Pick<
        TableQueryState,
        "sort" | "filters" | "pageSize" | "visibleColumnKeys" | "columnOrderKeys"
    >
>;

const TABLE_PAGE_SIZE_VALUES: TablePageSize[] = [10, 25, 50, 100, "all"];

function isPlainObject(value: unknown): value is Record<string, unknown> {
    return value != null && typeof value === "object" && !Array.isArray(value);
}

function normalizeSortItem(value: unknown): TableSort | undefined {
    if (!isPlainObject(value)) return undefined;

    const key = typeof value.key === "string" ? value.key.trim() : "";
    const dir = value.dir === "asc" || value.dir === "desc" ? value.dir : null;
    if (!key || dir == null) return undefined;

    return { key, dir };
}

function normalizeSort(value: unknown): TableSortOrder | undefined {
    if (value === null) return null;
    const seen = new Set<string>();
    const items = (Array.isArray(value) ? value : [value]).flatMap(item => {
        const normalized = normalizeSortItem(item);
        if (!normalized || seen.has(normalized.key)) return [];
        seen.add(normalized.key);
        return [normalized];
    });
    return items.length ? toSortOrder(items) : Array.isArray(value) && value.length === 0 ? null : undefined;
}

function normalizeFilters(value: unknown): Record<string, string> | undefined {
    if (!isPlainObject(value)) return undefined;

    const entries = Object.entries(value)
        .map(([key, rawFilter]) => {
            const filter = typeof rawFilter === "string" ? rawFilter.trim() : "";
            return [key.trim(), filter] as const;
        })
        .filter(([key, filter]) => key.length > 0 && filter.length > 0)
        .sort(([left], [right]) => left.localeCompare(right));
    if (entries.length === 0) return undefined;

    return Object.fromEntries(entries);
}

function normalizeStringArray(value: unknown): string[] | undefined {
    if (!Array.isArray(value)) return undefined;

    const seen = new Set<string>();
    const next: string[] = [];
    for (const item of value) {
        if (typeof item !== "string") continue;
        const normalized = item.trim();
        if (!normalized || seen.has(normalized)) continue;
        seen.add(normalized);
        next.push(normalized);
    }

    return next.length > 0 ? next : undefined;
}

function normalizePageSize(value: unknown): TablePageSize | undefined {
    if (!TABLE_PAGE_SIZE_VALUES.includes(value as TablePageSize)) {
        return undefined;
    }
    return value as TablePageSize;
}

function normalizePersistedTableQueryState(
    value: Partial<TableQueryState> | Record<string, unknown> | null | undefined,
): PersistedTableQueryState {
    if (!isPlainObject(value)) return {};

    const next: PersistedTableQueryState = {};
    const sort = normalizeSort(value.sort);
    const filters = normalizeFilters(value.filters);
    const pageSize = normalizePageSize(value.pageSize);
    const visibleColumnKeys = normalizeStringArray(value.visibleColumnKeys);
    const columnOrderKeys = normalizeStringArray(value.columnOrderKeys);

    if (sort !== undefined) {
        next.sort = sort;
    }
    if (filters) {
        next.filters = filters;
    }
    if (pageSize) {
        next.pageSize = pageSize;
    }
    if (visibleColumnKeys) {
        next.visibleColumnKeys = visibleColumnKeys;
    }
    if (columnOrderKeys) {
        next.columnOrderKeys = columnOrderKeys;
    }

    return next;
}

function sortsEqual(
    left: TableSortOrder | undefined,
    right: TableSortOrder | undefined,
): boolean {
    if (left === undefined || right === undefined) return left === right;
    const a = getSortItems(left);
    const b = getSortItems(right);
    return a.length === b.length && a.every((item, i) => item.key === b[i].key && item.dir === b[i].dir);
}

function stringArraysEqual(left?: string[], right?: string[]): boolean {
    if (!left && !right) return true;
    if (!left || !right) return false;
    if (left.length !== right.length) return false;
    return left.every((value, index) => value === right[index]);
}

function filtersEqual(
    left?: Record<string, string>,
    right?: Record<string, string>,
): boolean {
    if (!left && !right) return true;
    if (!left || !right) return false;

    const leftEntries = Object.entries(left);
    const rightEntries = Object.entries(right);
    if (leftEntries.length !== rightEntries.length) return false;

    return leftEntries.every(([key, value], index) => {
        const [rightKey, rightValue] = rightEntries[index] ?? [];
        return key === rightKey && value === rightValue;
    });
}

export function createTableQueryStateOverride(
    state: Partial<TableQueryState> | null | undefined,
    defaults?: Partial<TableQueryState> | null,
): PersistedTableQueryState | null {
    const normalizedState = normalizePersistedTableQueryState(state);
    const normalizedDefaults = normalizePersistedTableQueryState(defaults);
    const next: PersistedTableQueryState = {};

    if (!sortsEqual(normalizedState.sort, normalizedDefaults.sort) && normalizedState.sort !== undefined) {
        next.sort = normalizedState.sort;
    }
    if (
        !filtersEqual(normalizedState.filters, normalizedDefaults.filters) &&
        normalizedState.filters
    ) {
        next.filters = normalizedState.filters;
    }
    if (normalizedState.pageSize !== normalizedDefaults.pageSize && normalizedState.pageSize) {
        next.pageSize = normalizedState.pageSize;
    }
    if (
        !stringArraysEqual(
            normalizedState.visibleColumnKeys,
            normalizedDefaults.visibleColumnKeys,
        ) && normalizedState.visibleColumnKeys
    ) {
        next.visibleColumnKeys = normalizedState.visibleColumnKeys;
    }
    if (
        !stringArraysEqual(
            normalizedState.columnOrderKeys,
            normalizedDefaults.columnOrderKeys,
        ) && normalizedState.columnOrderKeys
    ) {
        next.columnOrderKeys = normalizedState.columnOrderKeys;
    }

    return Object.keys(next).length > 0 ? next : null;
}

export function serializeTableQueryState(
    state: Partial<TableQueryState> | null | undefined,
    defaults?: Partial<TableQueryState> | null,
): string | null {
    const next = createTableQueryStateOverride(state, defaults);
    return next ? JSON.stringify(next) : null;
}

export function serializeTableDataQueryState(
    state: TableQueryState | null | undefined,
): string | null {
    if (!state) return null;

    return JSON.stringify({
        sort: normalizeSort(state.sort) ?? null,
        filters: normalizeFilters(state.filters) ?? {},
        matchingRowIds: state.matchingRowIds ?? null,
        pageIndex: Math.max(0, Math.floor(state.pageIndex ?? 0)),
        pageSize: normalizePageSize(state.pageSize) ?? 10,
        visibleColumnKeys: normalizeStringArray(state.visibleColumnKeys) ?? [],
        columnOrderKeys: normalizeStringArray(state.columnOrderKeys) ?? [],
        expandedRowIds: Array.from(state.expandedRowIds ?? []),
        selectedRowIds: Array.from(state.selectedRowIds ?? []),
        viewport: state.viewport
            ? {
                start: Math.max(0, Math.floor(state.viewport.start)),
                end: Math.max(0, Math.floor(state.viewport.end)),
            }
            : null,
    });
}

export function parseTableQueryState(
    rawValue: string | null | undefined,
): PersistedTableQueryState | null {
    if (!rawValue) return null;

    try {
        const parsed = JSON.parse(rawValue) as Record<string, unknown>;
        const normalized = normalizePersistedTableQueryState(parsed);
        return Object.keys(normalized).length > 0 ? normalized : null;
    } catch {
        return null;
    }
}

export function parseTablePageSizeQueryState(
    rawValue: string | null | undefined,
): TablePageSize | null {
    return parseTableQueryState(rawValue)?.pageSize ?? null;
}

export function serializeTablePageSizeQueryState(
    pageSize: TablePageSize | null | undefined,
    defaultPageSize: TablePageSize = 10,
): string | null {
    const normalizedPageSize = normalizePageSize(pageSize);
    if (!normalizedPageSize || normalizedPageSize === defaultPageSize) {
        return null;
    }

    return JSON.stringify({ pageSize: normalizedPageSize });
}
