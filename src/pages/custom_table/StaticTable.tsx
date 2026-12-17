import { ReactNode, useCallback, useMemo } from "react";
import { ClientColumnOverlay, ConfigColumns, OrderIdx, TableRowSelection } from './DataTable';
import { AbstractTableWithButtons, TableProps } from "./AbstractTable";
import { JSONValue } from "@/lib/internaltypes";
import type { ColumnRendererInput } from "./legacyRendererNormalization";

export function StaticTable({ type, selection, columns, sort, clientColumns, columnRenderers, transformRows, rowClassName, indexCellRenderer, indexColumnWidth, onRowsRendered, onColumnsLoaded, getRowId, rowSelection, onGenerated }: { type: string, selection: { [key: string]: string }, columns: (string | [string, string])[], sort?: OrderIdx | OrderIdx[] | undefined, clientColumns?: ClientColumnOverlay[], columnRenderers?: Record<string, ColumnRendererInput>, transformRows?: TableProps["transformRows"], rowClassName?: (row: JSONValue[], rowIdx: number) => string | undefined, indexCellRenderer?: (context: { row: JSONValue[]; rowIdx: number; rowNumber: number }) => ReactNode, indexColumnWidth?: number, onRowsRendered?: (rows: JSONValue[][]) => void, onColumnsLoaded?: (columns: ConfigColumns[]) => void, getRowId?: TableProps["getRowId"], rowSelection?: TableRowSelection, onGenerated?: (definition: import("./PlaceholderTabs").PlaceholderTabsState) => void }) {
    const getTableProps = useCallback((): TableProps => {
        return {
            type: type,
            selection: selection,
            columns: new Map(columns.map(col => {
                return Array.isArray(col)
                    ? [col[0], col[1]]
                    : [col, null];
            })),
            sort: sort,
            clientColumns: clientColumns,
            columnRenderers,
            transformRows,
            rowClassName,
            indexCellRenderer,
            indexColumnWidth,
            onRowsRendered,
            onColumnsLoaded,
            getRowId,
            rowSelection,
        };
    }, [type, selection, columns, sort, clientColumns, columnRenderers, transformRows, rowClassName, indexCellRenderer, indexColumnWidth, onRowsRendered, onColumnsLoaded, getRowId, rowSelection]);

    return useMemo(() => (
        <AbstractTableWithButtons getTableProps={getTableProps} load={true} onGenerated={onGenerated} />
    ), [getTableProps, onGenerated]);
}