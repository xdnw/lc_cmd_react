import type { JSONValue } from "@/lib/internaltypes";

export type TableRowId = string | number;
export type TableColumnKey = string;
export type TableCellScalar = string | number | boolean | null;
export type TableSelectionFilterId = string | number | boolean | null;
export type TableExportCell = string | number | boolean | null;
export type TableCellActionArgs = Record<string, TableCellScalar>;

export type TableSelectionOption = {
    id: TableSelectionFilterId;
    label: string;
    description?: string;
    disabled?: boolean;
};

export type TableCellView =
    | { kind: "empty" }
    | { kind: "text"; text: string; tone?: "default" | "muted" | "danger"; monospace?: boolean }
    | { kind: "number"; text: string; value: number; tone?: "default" | "muted" | "danger" }
    | { kind: "money"; text: string; value: number; tone?: "default" | "muted" | "danger" }
    | { kind: "date"; text: string; value: number | null }
    | { kind: "boolean"; value: boolean; trueLabel?: string; falseLabel?: string }
    | { kind: "badge"; text: string; tone?: "default" | "success" | "warning" | "danger" }
    | { kind: "link"; text: string; href: string; external?: boolean }
    | { kind: "html"; html: string }
    | {
          kind: "action";
          text: string;
          actionId: string;
          args?: TableCellActionArgs;
          disabled?: boolean;
          title?: string;
      }
    | { kind: "stack"; items: TableCellView[] }
    | { kind: "custom"; rendererKey: string; props: Record<string, JSONValue> };

export type TableCellModel = {
    view: TableCellView;
    sortValue?: TableCellScalar;
    filterText?: string;
    exportText?: string;
    inspectText?: string;
    copyText?: string;
    align?: "start" | "center" | "end";
};

export type TableSortKind = false | "text" | "number" | "date";
export type TablePageSize = 10 | 25 | 50 | 100 | "all";

export type TableColumnTextFilterUi = {
    kind: "text";
    placeholder?: string;
};

export type TableColumnSelectionFilterUi = {
    kind: "selection";
    title?: string;
    description?: string;
    searchPlaceholder?: string;
    selectedCountLabel?: string;
    applyLabel?: string;
    items: TableSelectionOption[];
};

export type TableColumnFilterUi =
    | TableColumnTextFilterUi
    | TableColumnSelectionFilterUi;

export type TableColumnDefinition = {
    key: TableColumnKey;
    title: string;
    toneClass?: string;
    widthHint?: "fit" | "text" | "wide";
    sortable: TableSortKind;
    filterable: boolean;
    filterUi?: TableColumnFilterUi | null;
    summary?: null | "sum-avg";
    detailsEligible?: boolean;
    exportLabel?: string;
    alwaysVisible?: boolean;
};

export type TableSort = {
    key: TableColumnKey;
    dir: "asc" | "desc";
};

export type TableViewState = {
    sort: Array<{ columnKey: TableColumnKey; dir: "asc" | "desc" }>;
    order?: TableColumnKey[];
    hidden?: TableColumnKey[];
    widths?: Record<TableColumnKey, number>;
};

export type PlaceholderColumnSpec = {
    kind: "placeholder";
    columnKey: `ph:${string}`;
    expression: string;
    titleOverride?: string | null;
};

export type ClientColumnSpec = {
    kind: "client";
    columnKey: `client:${string}`;
    clientColumnId: string;
};

export type TableColumnSpec = PlaceholderColumnSpec | ClientColumnSpec;

export type TableColumnComposition = {
    columns: TableColumnSpec[];
};

export type TableViewport = {
    start: number;
    end: number;
};

export type TableQueryState = {
    sort: TableSort | null;
    filters: Record<string, string>;
    pageIndex: number;
    pageSize: TablePageSize;
    visibleColumnKeys: TableColumnKey[];
    columnOrderKeys: TableColumnKey[];
    expandedRowIds: TableRowId[];
    selectedRowIds: TableRowId[];
    viewport?: TableViewport;
};

export type TableControllerState = TableQueryState & {
    selectionAnchorRowId: TableRowId | null;
};

export type TableBootstrapResult = {
    columns: TableColumnDefinition[];
    defaultSort: TableSort | null;
    defaultVisibleColumnKeys: TableColumnKey[];
    rowCount: number;
};

export type TablePageRow = {
    id: TableRowId;
    rowClass?: string | null;
    cells: Record<TableColumnKey, TableCellModel>;
};

export type TableSummaryValue = {
    sum: number | null;
    avg: number | null;
};

export type TableSummaryByColumnKey = Record<TableColumnKey, TableSummaryValue>;

export type TablePageResult = {
    totalRowCount: number;
    filteredRowCount: number;
    allFilteredRowsSelected: boolean;
    rows: TablePageRow[];
    summaryByColumnKey: TableSummaryByColumnKey;
};

export type TableExportResult = {
    columns: string[];
    rows: TableExportCell[][];
};

export interface TableDataProvider {
    bootstrap(): Promise<TableBootstrapResult>;
    query(state: TableQueryState): Promise<TablePageResult>;
    querySummary(state: TableQueryState): Promise<TableSummaryByColumnKey>;
    getRowDetails(
        rowId: TableRowId,
        state: TableQueryState,
    ): Promise<TablePageRow | null>;
    getFilteredRowIds(state: TableQueryState): Promise<TableRowId[]>;
    exportRows(state: TableQueryState): Promise<TableExportResult>;
}

export type GridRowId = TableRowId;
export type GridCellActionArgs = TableCellActionArgs;
export type GridCellView = TableCellView;
export type GridCellModel = TableCellModel;
export type GridSortKind = TableSortKind;
export type GridPageSize = TablePageSize;
export type GridColumnTextFilterUi = TableColumnTextFilterUi;
export type GridColumnSelectionFilterUi = TableColumnSelectionFilterUi;
export type GridColumnFilterUi = TableColumnFilterUi;
export type GridColumnDefinition = TableColumnDefinition;
export type GridSort = TableSort;
export type GridViewport = TableViewport;
export type GridQueryState = TableQueryState;
export type GridControllerState = TableControllerState;
export type GridBootstrapResult = TableBootstrapResult;
export type GridPageRow = TablePageRow;
export type GridSummaryValue = TableSummaryValue;
export type GridSummaryByColumnKey = TableSummaryByColumnKey;
export type GridPageResult = TablePageResult;
export type GridExportResult = TableExportResult;
export type GridDataProvider = TableDataProvider;

function defaultTextForView(view: TableCellView): string {
    switch (view.kind) {
        case "text":
        case "number":
        case "money":
        case "date":
        case "badge":
        case "link":
        case "action":
            return view.text;
        case "boolean":
            return view.value
                ? (view.trueLabel ?? "True")
                : (view.falseLabel ?? "False");
        case "html":
            return view.html;
        case "stack":
            return view.items.map(defaultTextForView).join(" ");
        case "custom":
            return "";
        case "empty":
            return "";
    }
}

export function createTableCellModel(model: TableCellModel): TableCellModel {
    return {
        ...model,
        filterText: model.filterText ?? defaultTextForView(model.view),
        exportText: model.exportText ?? defaultTextForView(model.view),
        inspectText: model.inspectText ?? model.exportText ?? defaultTextForView(model.view),
        copyText: model.copyText ?? model.exportText ?? defaultTextForView(model.view),
    };
}
