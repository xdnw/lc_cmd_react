import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { ChevronDown, Download, Clipboard } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { downloadCells, ExportTypes, type ExportType } from "@/utils/StringUtil";
import type { DataTableStateSnapshot, TableRowSelection } from "./DataTable";
import type { TableSourceSelectionCopy } from "./TableToolbar";
import { TableSelectionUnavailableError } from "./grid/types";

const itemClass = "cursor-pointer";
const labelClass = "px-2 pt-1 pb-0.5 text-xs text-muted-foreground";

type Feedback = { kind: "pending" | "success" | "error"; text: string };

export function ExportTable({ exportState, sourceSelection, rowSelection }: {
    readonly exportState?: DataTableStateSnapshot,
    readonly sourceSelection?: TableSourceSelectionCopy,
    readonly rowSelection?: TableRowSelection,
}) {
    const [feedback, setFeedback] = useState<Feedback>();
    const inProgress = useRef(false);
    const busy = feedback?.kind === "pending";
    const hasSource = Boolean(sourceSelection?.value);
    const selectionCopy = rowSelection?.copySelection;
    const hasSelection = Boolean(rowSelection?.selectedIds.size);

    useEffect(() => {
        if (feedback?.kind !== "success") return;
        const timer = setTimeout(() => setFeedback(undefined), 2500);
        return () => clearTimeout(timer);
    }, [feedback]);

    const perform = useCallback(async (action: () => Promise<unknown>, success: string, failure: string) => {
        if (inProgress.current) return;
        inProgress.current = true;
        setFeedback({ kind: "pending", text: "Preparing…" });
        try {
            await action();
            setFeedback({ kind: "success", text: success });
        } catch (error) {
            setFeedback({ kind: "error", text: error instanceof TableSelectionUnavailableError ? error.message : failure });
        } finally {
            inProgress.current = false;
        }
    }, []);

    const exportRows = useCallback((copy: boolean, format: ExportType, checked = false) => {
        if (!exportState) return;
        // The snapshot owns the applied provider/query, not the draft or DOM.
        const { provider, queryState } = exportState;
        const exactIds = checked ? [...(rowSelection?.selectedIds ?? [])] : undefined;
        if (checked && !exactIds?.length) return;
        void perform(async () => {
            const { columns, rows } = exactIds
                ? await provider.exportRows(queryState, exactIds)
                : await provider.exportRows(queryState);
            await downloadCells([columns, ...rows], copy, format);
        }, copy ? `Copied ${format.ext.toUpperCase()}` : "Download started",
        copy ? "Could not copy table. Try Download." : "Could not download table.");
    }, [exportState, perform, rowSelection]);

    const copySelectionText = useCallback((getText: () => string) => {
        void perform(async () => {
            const value = getText();
            if (!value) throw new Error("No selection");
            await navigator.clipboard.writeText(value);
        }, "Copied selection", "Could not copy selection.");
    }, [perform]);

    const copyCsv = useCallback(() => exportRows(true, ExportTypes.CSV), [exportRows]);
    const copyTsv = useCallback(() => exportRows(true, ExportTypes.TSV), [exportRows]);
    const downloadCsv = useCallback(() => exportRows(false, ExportTypes.CSV), [exportRows]);
    const downloadTsv = useCallback(() => exportRows(false, ExportTypes.TSV), [exportRows]);
    const copySelectedCsv = useCallback(() => exportRows(true, ExportTypes.CSV, true), [exportRows]);
    const copySelectedTsv = useCallback(() => exportRows(true, ExportTypes.TSV, true), [exportRows]);
    const downloadSelectedCsv = useCallback(() => exportRows(false, ExportTypes.CSV, true), [exportRows]);
    const downloadSelectedTsv = useCallback(() => exportRows(false, ExportTypes.TSV, true), [exportRows]);
    const copyChecked = useCallback(() => {
        if (selectionCopy && rowSelection) copySelectionText(() => selectionCopy.serialize(rowSelection.selectedIds));
    }, [copySelectionText, selectionCopy, rowSelection]);
    const copySource = useCallback(() => {
        if (sourceSelection?.value) copySelectionText(() => sourceSelection.value);
    }, [copySelectionText, sourceSelection]);

    if (!exportState && !hasSource && !selectionCopy) return null;

    return <span className="inline-flex flex-wrap items-center gap-1.5">
        {exportState && <>
            <Button type="button" variant="outline" size="iconSm" aria-label="Copy table as TSV" title="Copy table as TSV" disabled={busy} onClick={copyTsv} className="pointer-coarse:size-9"><Clipboard size={15} aria-hidden /></Button>
            <Button type="button" variant="outline" size="iconSm" aria-label="Download table as CSV" title="Download table as CSV" disabled={busy} onClick={downloadCsv} className="pointer-coarse:size-9"><Download size={15} aria-hidden /></Button>
        </>}
        {hasSelection && selectionCopy && <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={copyChecked} title={selectionCopy.label ?? "Copy selected IDs"} aria-label={selectionCopy.label ?? "Copy selected IDs"}><Clipboard size={14} aria-hidden /> Selected IDs</Button>}
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <Button type="button" variant="outline" size="sm" className="shrink-0 [@media(pointer:coarse)]:h-9 @max-[480px]/toolbar:px-2" aria-label="Export" title="Export" aria-busy={busy}>
                    <span className="@max-[480px]/toolbar:sr-only">Export</span><ChevronDown size={13} aria-hidden />
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-44">
                {exportState && <>
                    <DropdownMenuLabel className={labelClass}>Table data</DropdownMenuLabel>
                    <DropdownMenuItem className={itemClass} disabled={busy} onSelect={copyCsv}>Copy CSV</DropdownMenuItem>
                    <DropdownMenuItem className={itemClass} disabled={busy} onSelect={copyTsv}>Copy TSV</DropdownMenuItem>
                    <DropdownMenuItem className={itemClass} disabled={busy} onSelect={downloadCsv}>Download CSV</DropdownMenuItem>
                    <DropdownMenuItem className={itemClass} disabled={busy} onSelect={downloadTsv}>Download TSV</DropdownMenuItem>
                </>}
                {exportState && hasSelection && <>
                    <DropdownMenuSeparator className="my-1 h-px bg-border" />
                    <DropdownMenuLabel className={labelClass}>Selected data ({rowSelection?.selectedIds.size})</DropdownMenuLabel>
                    <DropdownMenuItem className={itemClass} disabled={busy} onSelect={copySelectedCsv}>Copy selected CSV</DropdownMenuItem>
                    <DropdownMenuItem className={itemClass} disabled={busy} onSelect={copySelectedTsv}>Copy selected TSV</DropdownMenuItem>
                    <DropdownMenuItem className={itemClass} disabled={busy} onSelect={downloadSelectedCsv}>Download selected CSV</DropdownMenuItem>
                    <DropdownMenuItem className={itemClass} disabled={busy} onSelect={downloadSelectedTsv}>Download selected TSV</DropdownMenuItem>
                </>}
                {(hasSource || selectionCopy) && <>
                    {exportState && <DropdownMenuSeparator className="my-1 h-px bg-border" />}
                    <DropdownMenuLabel className={labelClass}>Selection</DropdownMenuLabel>
                    {selectionCopy && rowSelection && <DropdownMenuItem className={itemClass} disabled={busy || !hasSelection}
                        onSelect={copyChecked}>
                        {selectionCopy.label ?? "Copy selected IDs"}
                    </DropdownMenuItem>}
                    {sourceSelection?.value && <DropdownMenuItem className={itemClass} disabled={busy}
                        onSelect={copySource}>
                        {sourceSelection.label ?? "Copy source selection"}
                    </DropdownMenuItem>}
                </>}
            </DropdownMenuContent>
        </DropdownMenu>
        <span role="status" className={feedback ? `text-xs ${feedback.kind === "error" ? "text-destructive" : "text-muted-foreground"}` : "sr-only"}>{feedback?.text}</span>
    </span>;
}
