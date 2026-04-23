import {
    getOrderedColumns,
    getVisibleColumns,
    normalizeTableControllerState,
    toTableQueryState,
} from "../state";
import { resolveTableRowWindow } from "../virtualization";
import { createTableCellModel } from "../types";
import type {
    TableBootstrapResult,
    TableCellModel,
    TableCellView,
    TableColumnDefinition,
    TableDataProvider,
    TableExportResult,
    TablePageResult,
    TablePageRow,
    TableQueryState,
    TableRowId,
    TableSort,
    TableSummaryByColumnKey,
    TableExportCell,
} from "../types";

type InMemorySortValue = string | number | null;

type InMemoryRowMeta<Row> = {
    id: TableRowId;
    index: number;
    raw: Row;
    rowClass: string | null;
};

export type InMemoryTableColumn<Row> = TableColumnDefinition & {
    getCell: (row: Row) => TableCellModel;
    getSummaryValue?: (row: Row, cell: TableCellModel) => number | null;
    exportColumns?: string[];
    getExportCells?: (row: Row, cell: TableCellModel) => TableExportCell[];
};

export type InMemoryTableProviderOptions<Row> = {
    rows: Row[];
    columns: InMemoryTableColumn<Row>[];
    getRowId: (row: Row) => TableRowId;
    getRowClass?: (row: Row) => string | null | undefined;
    defaultSort?: TableSort | null;
    defaultVisibleColumnKeys?: string[];
};

function lowerCase(value: string): string {
    return value.trim().toLowerCase();
}

function viewText(cell: TableCellView): string {
    switch (cell.kind) {
        case "text":
        case "number":
        case "money":
        case "date":
        case "badge":
        case "link":
            return cell.text;
        case "boolean":
            return cell.value
                ? (cell.trueLabel ?? "True")
                : (cell.falseLabel ?? "False");
        case "html":
            return cell.html;
        case "action":
            return cell.text;
        case "stack":
            return cell.items.map(viewText).join(" ");
        case "custom":
            return "";
        case "empty":
            return "";
    }
}

function defaultSortValue(cell: TableCellModel): InMemorySortValue {
    if (cell.sortValue !== undefined) {
        if (typeof cell.sortValue === "string") {
            return lowerCase(cell.sortValue);
        }
        if (typeof cell.sortValue === "boolean") {
            return cell.sortValue ? 1 : 0;
        }
        return cell.sortValue;
    }

    switch (cell.view.kind) {
        case "number":
        case "money":
            return cell.view.value;
        case "date":
            return cell.view.value;
        case "text":
        case "badge":
        case "link":
        case "action":
            return lowerCase(cell.view.text);
        case "boolean":
            return cell.view.value ? 1 : 0;
        case "html":
            return lowerCase(cell.view.html);
        case "stack":
            return lowerCase(cell.view.items.map(viewText).join(" "));
        case "custom":
            return null;
        case "empty":
            return null;
    }
}

function defaultFilterText(cell: TableCellModel): string {
    return lowerCase(cell.filterText ?? viewText(cell.view));
}

function defaultSummaryValue(cell: TableCellModel): number | null {
    switch (cell.view.kind) {
        case "number":
        case "money":
            return cell.view.value;
        default:
            return typeof cell.sortValue === "number" ? cell.sortValue : null;
    }
}

function defaultExportCells(cell: TableCellModel): TableExportCell[] {
    return [cell.exportText ?? viewText(cell.view)];
}

function compareSortValues(
    left: InMemorySortValue,
    right: InMemorySortValue,
    dir: "asc" | "desc",
): number {
    if (left == null && right == null) return 0;
    if (left == null) return 1;
    if (right == null) return -1;

    let base = 0;
    if (typeof left === "number" && typeof right === "number") {
        base = left - right;
    } else {
        base = String(left).localeCompare(String(right));
    }

    return dir === "asc" ? base : -base;
}

export function createInMemoryTableProvider<Row>(
    options: InMemoryTableProviderOptions<Row>,
): TableDataProvider {
    const rowMetas: InMemoryRowMeta<Row>[] = options.rows.map((row, index) => ({
        id: options.getRowId(row),
        index,
        raw: row,
        rowClass: options.getRowClass?.(row) ?? null,
    }));
    const rowMetaById = new Map<TableRowId, InMemoryRowMeta<Row>>(
        rowMetas.map((row) => [row.id, row]),
    );
    const columnByKey = new Map<string, InMemoryTableColumn<Row>>(
        options.columns.map((column) => [column.key, column]),
    );
    const cellCache = new Map<TableRowId, Map<string, TableCellModel>>();
    const sortCache = new Map<TableRowId, Map<string, InMemorySortValue>>();
    const filterCache = new Map<TableRowId, Map<string, string>>();
    const filteredRowsCache = new Map<string, InMemoryRowMeta<Row>[]>();
    const filteredRowIdsCache = new Map<string, TableRowId[]>();
    const filteredRowSequenceKeyCache = new Map<string, string>();
    const pageResultCache = new Map<string, TablePageResult>();
    const summaryCache = new Map<string, TablePageResult["summaryByColumnKey"]>();

    const bootstrap: TableBootstrapResult = {
        columns: options.columns.map((column) => ({
            key: column.key,
            title: column.title,
            toneClass: column.toneClass,
            widthHint: column.widthHint,
            sortable: column.sortable,
            filterable: column.filterable,
            summary: column.summary ?? null,
            detailsEligible: column.detailsEligible,
            exportLabel: column.exportLabel,
            alwaysVisible: column.alwaysVisible,
        })),
        defaultSort: options.defaultSort ?? null,
        defaultVisibleColumnKeys:
            options.defaultVisibleColumnKeys ??
            options.columns
                .filter((column) => !column.alwaysVisible || column.alwaysVisible)
                .map((column) => column.key),
        rowCount: rowMetas.length,
    };

    function buildFilterSortCacheKey(state: TableQueryState): string {
        const filters = Object.entries(state.filters)
            .sort(([left], [right]) => left.localeCompare(right))
            .map(([key, value]) => `${key}:${lowerCase(value)}`)
            .join("|");
        const sort = state.sort ? `${state.sort.key}:${state.sort.dir}` : "none";
        return `${sort}::${filters}`;
    }

    function serializeRowId(rowId: TableRowId): string {
        return `${typeof rowId === "number" ? "n" : "s"}:${String(rowId)}`;
    }

    function buildRowIdSequenceKey(rowIds: TableRowId[]): string {
        return `${rowIds.length}:${rowIds.map(serializeRowId).join("|")}`;
    }

    function getFilteredRowSequenceKey(
        state: TableQueryState,
        filteredRows: InMemoryRowMeta<Row>[],
    ): string {
        const filterSortCacheKey = buildFilterSortCacheKey(state);
        const cached = filteredRowSequenceKeyCache.get(filterSortCacheKey);
        if (cached) return cached;

        const rowIds = filteredRowIdsCache.get(filterSortCacheKey) ??
            filteredRows.map((row) => row.id);
        const rowSequenceKey = buildRowIdSequenceKey(rowIds);
        filteredRowSequenceKeyCache.set(filterSortCacheKey, rowSequenceKey);
        return rowSequenceKey;
    }

    function buildSummaryCacheKey(
        filteredRowSequenceKey: string,
        state: TableQueryState,
    ): string {
        const selected = [...state.selectedRowIds]
            .map(serializeRowId)
            .sort()
            .join("|");
        const visible = [...state.visibleColumnKeys].join("|");
        return `${filteredRowSequenceKey}::${visible}::${selected}`;
    }

    function buildPageResultCacheKey(options: {
        visibleRows: InMemoryRowMeta<Row>[];
        state: TableQueryState;
        filteredRowCount: number;
        allFilteredRowsSelected: boolean;
    }): string {
        const visibleColumns = options.state.visibleColumnKeys.join("|");
        const visibleRowSequenceKey = buildRowIdSequenceKey(
            options.visibleRows.map((row) => row.id),
        );
        return `${options.filteredRowCount}::${options.allFilteredRowsSelected ? 1 : 0}::${visibleColumns}::${visibleRowSequenceKey}`;
    }

    function getCell(row: InMemoryRowMeta<Row>, columnKey: string): TableCellModel {
        let rowCells = cellCache.get(row.id);
        if (!rowCells) {
            rowCells = new Map();
            cellCache.set(row.id, rowCells);
        }
        const cached = rowCells.get(columnKey);
        if (cached) return cached;

        const column = columnByKey.get(columnKey);
        if (!column) return createTableCellModel({ view: { kind: "empty" } });
        const cell = createTableCellModel(column.getCell(row.raw));
        rowCells.set(columnKey, cell);
        return cell;
    }

    function getSortValue(
        row: InMemoryRowMeta<Row>,
        columnKey: string,
    ): InMemorySortValue {
        let rowValues = sortCache.get(row.id);
        if (!rowValues) {
            rowValues = new Map();
            sortCache.set(row.id, rowValues);
        }
        if (rowValues.has(columnKey)) {
            return rowValues.get(columnKey) ?? null;
        }

        const column = columnByKey.get(columnKey);
        if (!column) return null;
        const cell = getCell(row, columnKey);
        const value = defaultSortValue(cell);
        rowValues.set(columnKey, value);
        return value;
    }

    function getFilterValue(row: InMemoryRowMeta<Row>, columnKey: string): string {
        let rowValues = filterCache.get(row.id);
        if (!rowValues) {
            rowValues = new Map();
            filterCache.set(row.id, rowValues);
        }
        if (rowValues.has(columnKey)) {
            return rowValues.get(columnKey) ?? "";
        }

        const column = columnByKey.get(columnKey);
        if (!column) return "";
        const cell = getCell(row, columnKey);
        const value = defaultFilterText(cell);
        rowValues.set(columnKey, value);
        return value;
    }

    function getSummaryValue(row: InMemoryRowMeta<Row>, columnKey: string): number | null {
        const column = columnByKey.get(columnKey);
        if (!column) return null;
        const cell = getCell(row, columnKey);
        return column.getSummaryValue
            ? column.getSummaryValue(row.raw, cell)
            : defaultSummaryValue(cell);
    }

    function getFilteredSortedRows(state: TableQueryState): InMemoryRowMeta<Row>[] {
        const normalized = normalizeTableControllerState(bootstrap, state);
        const cacheKey = buildFilterSortCacheKey(normalized);
        const cached = filteredRowsCache.get(cacheKey);
        if (cached) return cached;

        const filtered = rowMetas.filter((row) => {
            for (const [columnKey, rawTerm] of Object.entries(normalized.filters)) {
                const term = lowerCase(rawTerm);
                if (!term) continue;
                if (!getFilterValue(row, columnKey).includes(term)) return false;
            }
            return true;
        });

        if (!normalized.sort) {
            filteredRowsCache.set(cacheKey, filtered);
            filteredRowIdsCache.set(cacheKey, filtered.map((row) => row.id));
            return filtered;
        }

        const { key, dir } = normalized.sort;
        const sorted = [...filtered].sort((left, right) => {
            const result = compareSortValues(
                getSortValue(left, key),
                getSortValue(right, key),
                dir,
            );
            return result === 0 ? left.index - right.index : result;
        });
        filteredRowsCache.set(cacheKey, sorted);
        filteredRowIdsCache.set(cacheKey, sorted.map((row) => row.id));
        return sorted;
    }

    function buildPageRows(
        rows: InMemoryRowMeta<Row>[],
        state: TableQueryState,
    ): TablePageRow[] {
        const visibleColumns = getVisibleColumns(bootstrap, state);
        return rows.map((row) => {
            const cells: Record<string, TableCellModel> = {};
            for (const column of visibleColumns) {
                cells[column.key] = getCell(row, column.key);
            }
            return {
                id: row.id,
                rowClass: row.rowClass,
                cells,
            };
        });
    }

    function buildSummary(
        filteredRows: InMemoryRowMeta<Row>[],
        state: TableQueryState,
    ): TableSummaryByColumnKey {
        const cacheKey = buildSummaryCacheKey(
            getFilteredRowSequenceKey(state, filteredRows),
            state,
        );
        const cached = summaryCache.get(cacheKey);
        if (cached) return cached;

        const visibleColumns = getVisibleColumns(bootstrap, state);
        const selectedRowIds = new Set(state.selectedRowIds);
        const activeRows =
            selectedRowIds.size > 0
                ? filteredRows.filter((row) => selectedRowIds.has(row.id))
                : filteredRows;

        const summaryByColumnKey: TableSummaryByColumnKey = {};
        for (const column of visibleColumns) {
            if (column.summary !== "sum-avg") continue;
            let count = 0;
            let sum = 0;
            for (const row of activeRows) {
                const value = getSummaryValue(row, column.key);
                if (value == null || !Number.isFinite(value)) continue;
                sum += value;
                count += 1;
            }
            summaryByColumnKey[column.key] = {
                sum: count > 0 ? sum : null,
                avg: count > 0 ? sum / count : null,
            };
        }
        summaryCache.set(cacheKey, summaryByColumnKey);
        return summaryByColumnKey;
    }

    function areAllFilteredRowsSelected(
        filteredRows: InMemoryRowMeta<Row>[],
        selectedRowIds: TableRowId[],
    ): boolean {
        if (filteredRows.length === 0) return false;
        const selected = new Set(selectedRowIds);
        return filteredRows.every((row) => selected.has(row.id));
    }

    function sliceRows(
        rows: InMemoryRowMeta<Row>[],
        state: TableQueryState,
    ): InMemoryRowMeta<Row>[] {
        const window = resolveTableRowWindow({
            pageIndex: state.pageIndex,
            pageSize: state.pageSize,
            viewport: state.viewport,
            totalRows: rows.length,
        });
        return rows.slice(window.start, window.end);
    }

    return {
        async bootstrap() {
            return bootstrap;
        },

        async query(state) {
            const normalized = toTableQueryState(
                normalizeTableControllerState(bootstrap, state),
            );
            const filteredRows = getFilteredSortedRows(normalized);
            const visibleRows = sliceRows(filteredRows, normalized);
            const allFilteredRowsSelected = areAllFilteredRowsSelected(
                filteredRows,
                normalized.selectedRowIds,
            );
            const pageResultCacheKey = buildPageResultCacheKey({
                visibleRows,
                state: normalized,
                filteredRowCount: filteredRows.length,
                allFilteredRowsSelected,
            });
            const cached = pageResultCache.get(pageResultCacheKey);
            if (cached) return cached;

            const result: TablePageResult = {
                totalRowCount: rowMetas.length,
                filteredRowCount: filteredRows.length,
                allFilteredRowsSelected,
                filteredRowIds: filteredRows.map((row) => row.id),
                rows: buildPageRows(visibleRows, normalized),
                summaryByColumnKey: {},
            };
            pageResultCache.set(pageResultCacheKey, result);

            return result;
        },

        async querySummary(state) {
            const normalized = toTableQueryState(
                normalizeTableControllerState(bootstrap, state),
            );
            const filteredRows = getFilteredSortedRows(normalized);
            return buildSummary(filteredRows, normalized);
        },

        async getRowDetails(rowId, state) {
            const row = rowMetaById.get(rowId);
            if (!row) return null;
            const normalized = toTableQueryState(
                normalizeTableControllerState(bootstrap, state),
            );
            const visibleKeys = new Set(normalized.visibleColumnKeys);
            const detailColumns = getOrderedColumns(bootstrap, normalized).filter(
                (column) =>
                    !visibleKeys.has(column.key) && column.detailsEligible !== false,
            );
            if (detailColumns.length === 0) return null;

            const cells: Record<string, TableCellModel> = {};
            for (const column of detailColumns) {
                cells[column.key] = getCell(row, column.key);
            }

            return {
                id: row.id,
                rowClass: row.rowClass,
                cells,
            };
        },

        async getFilteredRowIds(state) {
            const normalized = toTableQueryState(
                normalizeTableControllerState(bootstrap, state),
            );
            const cacheKey = buildFilterSortCacheKey(normalized);
            const cached = filteredRowIdsCache.get(cacheKey);
            if (cached) return cached;
            const rows = getFilteredSortedRows(normalized);
            return rows.map((row) => row.id);
        },

        async exportRows(state): Promise<TableExportResult> {
            const normalized = toTableQueryState(
                normalizeTableControllerState(bootstrap, state),
            );
            const visibleColumns = getVisibleColumns(bootstrap, normalized);
            const filteredRows = getFilteredSortedRows(normalized);
            const exportColumns: string[] = [];

            for (const visibleColumn of visibleColumns) {
                const providerColumn = columnByKey.get(visibleColumn.key);
                if (!providerColumn) continue;
                exportColumns.push(
                    ...(providerColumn.exportColumns ?? [
                        visibleColumn.exportLabel ?? visibleColumn.title,
                    ]),
                );
            }

            const rows = filteredRows.map((row) => {
                const exportedRow: TableExportCell[] = [];
                for (const visibleColumn of visibleColumns) {
                    const providerColumn = columnByKey.get(visibleColumn.key);
                    if (!providerColumn) continue;
                    const cell = getCell(row, visibleColumn.key);
                    const cells = providerColumn.getExportCells
                        ? providerColumn.getExportCells(row.raw, cell)
                        : defaultExportCells(cell);
                    exportedRow.push(...cells);
                }
                return exportedRow;
            });

            return {
                columns: exportColumns,
                rows,
            };
        },
    };
}
