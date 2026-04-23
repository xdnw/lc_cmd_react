import type { TableDataProvider, TableQueryState, TableExportCell } from "./types";

export type TableExportBundle = {
    baseFileName: string;
    datasetKey: string;
    datasetLabel: string;
    columns: string[];
    rows: TableExportCell[][];
};

function coerceExportCell(value: unknown): TableExportCell {
    if (value === null) {
        return value;
    }
    if (
        typeof value === "string" ||
        typeof value === "number" ||
        typeof value === "boolean"
    ) {
        return value;
    }
    return String(value);
}

export async function buildTableExportBundle(options: {
    provider: TableDataProvider;
    state: TableQueryState;
    baseFileName: string;
    datasetKey?: string;
    datasetLabel?: string;
}): Promise<TableExportBundle> {
    const exported = await options.provider.exportRows(options.state);
    const rows = exported.rows.map((row) => row.map((cell) => coerceExportCell(cell)));

    return {
        baseFileName: options.baseFileName,
        datasetKey: options.datasetKey ?? "table",
        datasetLabel: options.datasetLabel ?? "Current table",
        columns: exported.columns,
        rows,
    };
}
