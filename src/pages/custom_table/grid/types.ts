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
    | { kind: "text"; text: string; narrowText?: string; tone?: "default" | "muted" | "danger"; monospace?: boolean }
    | { kind: "number"; text: string; narrowText?: string; value: number; tone?: "default" | "muted" | "danger" }
    | { kind: "money"; text: string; narrowText?: string; value: number; tone?: "default" | "muted" | "danger" }
    | { kind: "date"; text: string; narrowText?: string; value: number | null }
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
          /** This action explicitly toggles the owning row’s detail region. */
          controlsRowDetails?: boolean;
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

/** Ordered precedence; a single key retains the existing public representation. */
export type TableSortOrder = TableSort | TableSort[] | null;

export function getSortItems(sort: TableSortOrder | undefined): TableSort[] {
    return sort == null ? [] : Array.isArray(sort) ? sort : [sort];
}

export function toSortOrder(items: TableSort[]): TableSortOrder {
    return items.length === 0 ? null : items.length === 1 ? items[0] : items;
}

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
    sort: TableSortOrder;
    filters: Record<string, string>;
    /** Optional view restriction within the committed provider population; empty means no matches. */
    matchingRowIds?: readonly TableRowId[];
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
    defaultSort: TableSortOrder;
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
    filteredRowIds?: TableRowId[];
    /** Actual returned position after clamping/fallback, not the requested viewport. */
    windowStart?: number;
    rows: TablePageRow[];
    summaryByColumnKey: TableSummaryByColumnKey;
};

export type TableExportResult = {
    columns: string[];
    rows: TableExportCell[][];
};

export class TableSelectionUnavailableError extends Error {
    constructor() { super("Some selected records are unavailable. Review selection."); }
}

export interface TableDataProvider {
    bootstrap(): Promise<TableBootstrapResult>;
    query(state: TableQueryState): Promise<TablePageResult>;
    querySummary(state: TableQueryState): Promise<TableSummaryByColumnKey>;
    getRowDetails(
        rowId: TableRowId,
        state: TableQueryState,
    ): Promise<TablePageRow | null>;
    getFilteredRowIds(state: TableQueryState): Promise<TableRowId[]>;
    exportRows(state: TableQueryState, exactRowIds?: readonly TableRowId[]): Promise<TableExportResult>;
}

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
