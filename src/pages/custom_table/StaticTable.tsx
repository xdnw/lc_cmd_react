import { ReactNode, useCallback, useMemo } from "react";
import { ClientColumnOverlay, ConfigColumns, ObjectColumnRender, OrderIdx, TableRowSelection } from './DataTable';
import { AbstractTableWithButtons, TableProps } from "./AbstractTable";
import { JSONValue } from "@/lib/internaltypes";

export function StaticTable({ type, selection, columns, sort, clientColumns, columnRenderers, transformRows, rowClassName, indexCellRenderer, indexColumnWidth, onRowsRendered, onColumnsLoaded, getRowId, rowSelection }: { type: string, selection: { [key: string]: string }, columns: (string | [string, string])[], sort?: OrderIdx | OrderIdx[] | undefined, clientColumns?: ClientColumnOverlay[], columnRenderers?: Record<string, string | ObjectColumnRender>, transformRows?: TableProps["transformRows"], rowClassName?: (row: JSONValue[], rowIdx: number) => string | undefined, indexCellRenderer?: (context: { row: JSONValue[]; rowIdx: number; rowNumber: number }) => ReactNode, indexColumnWidth?: number, onRowsRendered?: (rows: JSONValue[][]) => void, onColumnsLoaded?: (columns: ConfigColumns[]) => void, getRowId?: TableProps["getRowId"], rowSelection?: TableRowSelection }) {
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
        <AbstractTableWithButtons getTableProps={getTableProps} load={true} />
    ), [getTableProps]);
}