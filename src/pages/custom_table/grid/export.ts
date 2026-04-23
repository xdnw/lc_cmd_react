import type { GridDataProvider, GridQueryState, TableExportCell } from "./types";

export type GridExportBundle = {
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

export async function buildGridExportBundle(options: {
    provider: GridDataProvider;
    state: GridQueryState;
    baseFileName: string;
    datasetKey?: string;
    datasetLabel?: string;
}): Promise<GridExportBundle> {
    const exported = await options.provider.exportRows(options.state);
    const rows = exported.rows.map((row) => row.map((cell) => coerceExportCell(cell)));

    return {
        baseFileName: options.baseFileName,
        datasetKey: options.datasetKey ?? "grid",
        datasetLabel: options.datasetLabel ?? "Current table",
        columns: exported.columns,
        rows,
    };
}
