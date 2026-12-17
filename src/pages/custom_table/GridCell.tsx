import { useCallback, type MouseEvent, type ReactNode } from "react";
import { ExternalLink } from "lucide-react";
import { Link, useInRouterContext } from "react-router-dom";
import { InspectableValue as Value } from "@/components/ui/InspectableValue";
export { alignmentClass } from "@/components/ui/InspectableValue";
import SanitizedHtml from "@/components/ui/SanitizedHtml";
import Timestamp from "@/components/ui/timestamp";
import { formatResourceQuantity } from "@/components/ui/resourceQuantity";
import { cn } from "@/lib/utils";
import type { ConfigColumns, TableRenderModel } from "./DataTable";
import type { TableCellModel, TableRowId } from "./grid/types";

export function cellAlignment(cell?: TableCellModel, column?: ConfigColumns): "start" | "center" | "end" {
    if (cell?.align) return cell.align;
    if (column?.align) return column.align;
    switch (cell?.view.kind) {
        case "number": case "money": case "date": return "end";
        case "boolean": return "center";
        case "badge": case "text": case "link": case "action": case "custom": return "start";
        default: return column?.type === "number" ? "end" : "start";
    }
}

export function gridColumnWidth(column: ConfigColumns, align: "start" | "center" | "end"): number {
    if (column.width != null && Number.isFinite(column.width) && column.width > 0) return column.width;
    return Math.max(align === "end" ? 96 : 132, Math.min(240, column.title.length * 7 + 28));
}

const toneClasses = {
    default: "", muted: "text-muted-foreground", danger: "text-red-700 dark:text-red-300",
    success: "text-emerald-700 dark:text-emerald-300", warning: "text-amber-700 dark:text-amber-300",
};

export function safeCellHref(href: string): string | null {
    // Only explicit navigational URLs; no script/data/protocol-relative URLs.
    if (href.charCodeAt(0) <= 32 || href.includes("\\") || Array.from(href).some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)) return null;
    if (/^\/(?!\/)|^#\//.test(href)) return href;
    try {
        const url = new URL(href);
        return (url.protocol === "https:" || url.protocol === "http:") && !url.username && !url.password ? href : null;
    } catch { return null; }
}

function stopPropagation(event: MouseEvent) { event.stopPropagation(); }

function CellLink({ text, href, external }: {text: string; href: string; external?: boolean}) {
    const inRouter = useInRouterContext();
    const props = {
        title: text,
        onClick: stopPropagation,
        className: "inline-flex max-w-full min-w-0 items-center gap-1 rounded-sm text-primary hover:underline focus-visible:outline-2 focus-visible:outline-ring [@media(pointer:coarse)]:min-h-8",
        children: <><span className="truncate">{text}</span>{external && <ExternalLink className="size-3 shrink-0" aria-hidden="true" />}</>,
    };
    return inRouter && href.startsWith("/") && !external ? <Link to={href} {...props} /> :
        <a href={href} target={external ? "_blank" : undefined} rel={external ? "noopener noreferrer" : undefined} {...props} />;
}

export function GridCell({ cell, column, model, rowId, subjectKey, rowExpanded, displayWidth }: {
    cell: TableCellModel; column: ConfigColumns; model: TableRenderModel; rowId: TableRowId; subjectKey: string; rowExpanded?: boolean; displayWidth?: number;
}): ReactNode {
    const view = cell.view;
    const onCellAction = column.onCellAction;
    const invokeAction = useCallback((event: MouseEvent) => {
        event.stopPropagation();
        if (view.kind === "action") onCellAction?.(view, rowId);
    }, [onCellAction, rowId, view]);
    const align = cellAlignment(cell, column);
    const narrowText = displayWidth != null && column.narrowWidth != null && displayWidth <= column.narrowWidth && "narrowText" in view ? view.narrowText : undefined;
    const valueProps = { subjectKey, label: column.title, align, inspectText: cell.inspectText, copyText: cell.copyText ?? cell.exportText,
        forceInspection: "text" in view && view.text.length * 7 + 16 > (displayWidth ?? gridColumnWidth(column, align)) };
    switch (view.kind) {
        case "empty": return <span className="text-muted-foreground">—</span>;
        case "text": return <Value {...valueProps} text={narrowText ?? view.text} className={cn(toneClasses[view.tone ?? "default"], view.monospace && "font-mono")} />;
        case "number": case "money": {
            const raw = String(view.value);
            const supplied = cell.inspectText;
            const plainRaw = supplied === raw && view.text !== raw;
            const lowerBound = supplied === ">=" + raw;
            const exact = plainRaw || lowerBound
                ? (lowerBound ? "≥ " : "") + formatResourceQuantity(view.kind === "money" ? "MONEY" : "quantity", view.value)
                : supplied;
            return <Value {...valueProps} inspectText={exact} text={narrowText ?? view.text} className={cn("tabular-nums", toneClasses[view.tone ?? "default"])} />;
        }
        case "date":
            return view.value != null && Number.isFinite(view.value) && Number.isFinite(new Date(view.value).getTime())
                ? <Timestamp millis={view.value} displayText={narrowText ?? view.text} copyText={cell.copyText ?? cell.exportText} compact />
                : <Value {...valueProps} text={view.text} className="text-muted-foreground" />;
        case "boolean":
            return <Value {...valueProps} text={view.value ? view.trueLabel ?? "True" : view.falseLabel ?? "False"}
                className={view.value ? "text-emerald-700 dark:text-emerald-300" : "text-muted-foreground"} />;
        case "badge":
            return <Value {...valueProps} text={view.text} className={cn("font-medium", toneClasses[view.tone ?? "default"])} />;
        case "link": {
            const href = safeCellHref(view.href);
            return href ? <CellLink text={view.text} href={href} external={view.external} /> : <Value {...valueProps} text={view.text} />;
        }
        case "action":
            return <button type="button" disabled={view.disabled || !column.onCellAction} title={view.title}
                aria-expanded={view.controlsRowDetails ? !!rowExpanded : undefined}
                onClick={invokeAction}
                className="max-w-full truncate rounded-sm font-medium text-primary hover:underline aria-expanded:text-foreground aria-expanded:font-semibold focus-visible:outline-2 focus-visible:outline-ring disabled:text-muted-foreground disabled:cursor-not-allowed [@media(pointer:coarse)]:min-h-8">
                {view.text}
            </button>;
        case "html": return <SanitizedHtml value={view.html} />;
        case "stack":
            return <div className="flex flex-wrap items-center gap-1">{view.items.map((item, index) =>
                <GridCell key={index} cell={{view: item}} column={column} model={model} rowId={rowId} subjectKey={subjectKey + ":" + index} rowExpanded={rowExpanded} displayWidth={displayWidth} />)}</div>;
        case "custom": return model.renderCustomCell(view.rendererKey, view.props) ??
            <Value {...valueProps} text={cell.inspectText ?? cell.exportText ?? ""} />;
    }
}
