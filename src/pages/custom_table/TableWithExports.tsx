import { ExportTypes } from "@/utils/StringUtil";
import { downloadCells } from "@/utils/StringUtil";
import { Button } from "@/components/ui/button";
import { useDialog } from "@/components/layout/DialogContext";
import LazyIcon from "@/components/ui/LazyIcon";
import type { DataTableStateSnapshot, TableRowSelection } from "./DataTable";
import type { TableSourceSelectionCopy } from "./TableToolbar";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useCallback, useMemo } from "react";

function normalizeSelectionCopyText(text: string): string {
    return text.replace(/,\s+/g, ",");
}

export function ExportTable({ exportState, sourceSelection, rowSelection }: {
    readonly exportState?: DataTableStateSnapshot,
    readonly sourceSelection?: TableSourceSelectionCopy,
    readonly rowSelection?: TableRowSelection,
}) {
    const { showDialog } = useDialog();

    const writeTextToClipboard = useCallback((text: string, label: string) => {
        navigator.clipboard.writeText(text).then(() => {
            showDialog("Copied to clipboard", `Copied ${label} to your clipboard.`, true);
        }).catch((error) => {
            showDialog("Copy failed", String(error), true);
        });
    }, [showDialog]);

    // Memoize click handlers to prevent recreation on each render
    const exportRows = useCallback(async (useClipboard: boolean, type: typeof ExportTypes.CSV) => {
        if (!exportState) {
            return;
        }

        try {
            const exported = await exportState.provider.exportRows(exportState.queryState);
            const combinedData = [exported.columns, ...exported.rows.map((row) => row.map((cell) => cell == null ? "" : String(cell)))];
            showDialog(...downloadCells(combinedData, useClipboard, type));
        } catch (error) {
            showDialog("Export failed", String(error), true);
        }
    }, [exportState, showDialog]);

    const handleDownloadCSV = useCallback(() => {
        void exportRows(false, ExportTypes.CSV);
    }, [exportRows]);

    const handleCopyCSV = useCallback(() => {
        void exportRows(true, ExportTypes.CSV);
    }, [exportRows]);

    const handleDownloadTSV = useCallback(() => {
        void exportRows(false, ExportTypes.TSV);
    }, [exportRows]);

    const handleCopyTSV = useCallback(() => {
        void exportRows(true, ExportTypes.TSV);
    }, [exportRows]);

    const handleCopySourceSelection = useCallback(() => {
        if (!sourceSelection?.value) {
            return;
        }

        writeTextToClipboard(normalizeSelectionCopyText(sourceSelection.value), (sourceSelection.label ?? "the source selection").toLowerCase());
    }, [sourceSelection, writeTextToClipboard]);

    const handleCopySelectedRows = useCallback(() => {
        if (!rowSelection?.copySelection) {
            return;
        }

        const serializedSelection = rowSelection.copySelection.serialize(rowSelection.selectedIds);
        if (!serializedSelection) {
            return;
        }

        writeTextToClipboard(normalizeSelectionCopyText(serializedSelection), (rowSelection.copySelection.label ?? "the selected rows").toLowerCase());
    }, [rowSelection, writeTextToClipboard]);

    const hasSelectedRows = (rowSelection?.selectedIds.size ?? 0) > 0;

    // Memoize menu item contents to prevent recreation on each render
    const csvDownloadItem = useMemo(() => (
        <kbd className="bg-accent rounded flex items-center space-x-1">
            <LazyIcon name="Download" className="h-4 w-4" /> <span>,</span>
        </kbd>
    ), []);

    const csvCopyItem = useMemo(() => (
        <kbd className="bg-accent rounded flex items-center space-x-1">
            <LazyIcon name="ClipboardIcon" className="h-4 w-4" /> <span>,</span>
        </kbd>
    ), []);

    const tsvDownloadItem = useMemo(() => (
        <kbd className="bg-accent rounded flex items-center space-x-1">
            <LazyIcon name="Download" className="h-4 w-3" />
            <LazyIcon name="ArrowRightToLine" className="h-4 w-3" />
        </kbd>
    ), []);

    const tsvCopyItem = useMemo(() => (
        <kbd className="bg-accent rounded flex items-center space-x-1">
            <LazyIcon name="ClipboardIcon" className="h-4 w-3" />
            <LazyIcon name="ArrowRightToLine" className="h-4 w-3" />
        </kbd>
    ), []);

    // Button label could also be memoized
    const buttonLabel = useMemo(() => "Copy", []);

    return <span className="ms-1"><DropdownMenu>
        <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm" className="me-1">{buttonLabel}</Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
            <DropdownMenuItem className="cursor-pointer" onClick={handleDownloadCSV}>
                {csvDownloadItem}&nbsp;Download CSV
            </DropdownMenuItem>
            <DropdownMenuItem className="cursor-pointer" onClick={handleCopyCSV}>
                {csvCopyItem}&nbsp;Copy CSV
            </DropdownMenuItem>
            <DropdownMenuItem className="cursor-pointer" onClick={handleDownloadTSV}>
                {tsvDownloadItem}&nbsp;Download TSV
            </DropdownMenuItem>
            <DropdownMenuItem className="cursor-pointer" onClick={handleCopyTSV}>
                {tsvCopyItem}&nbsp;Copy TSV
            </DropdownMenuItem>
            {sourceSelection?.value ? (
                <DropdownMenuItem className="cursor-pointer" onClick={handleCopySourceSelection}>
                    <kbd className="bg-accent rounded flex items-center space-x-1 px-1">
                        <LazyIcon name="ClipboardIcon" className="h-4 w-4" />
                    </kbd>
                    &nbsp;{sourceSelection.label ?? "Copy source selection"}
                </DropdownMenuItem>
            ) : null}
            {rowSelection?.copySelection ? (
                <DropdownMenuItem className="cursor-pointer" onClick={handleCopySelectedRows} disabled={!hasSelectedRows}>
                    <kbd className="bg-accent rounded flex items-center space-x-1 px-1">
                        <LazyIcon name="ClipboardCheck" className="h-4 w-4" />
                    </kbd>
                    &nbsp;{rowSelection.copySelection.label ?? "Copy selected rows"}
                </DropdownMenuItem>
            ) : null}
        </DropdownMenuContent>
    </DropdownMenu>
    </span>
}