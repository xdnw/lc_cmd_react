import { useDialog } from "@/components/layout/DialogContext";
import { Button } from "@/components/ui/button";
import { buildWarsConflictUrl } from "@/lib/warsFrontend";
import type { ConfigColumns } from "@/pages/custom_table/DataTable";
import { ExternalLink } from "lucide-react";
import { useCallback, useEffect, useRef } from "react";
import type { ConflictRow } from "./conflictTableSchema";
import FeaturedConflictDetails from "./FeaturedConflictDetails";

export default function ConflictActionsDialogButton({ row, getColumnsInfo, onOpenReady }: {
    row: ConflictRow;
    getColumnsInfo?: () => ConfigColumns[] | undefined;
    onOpenReady?: (rowId: number, open: (() => void) | null) => void;
}) {
    const { showDialog } = useDialog();
    const open = useCallback(() => {
        showDialog("Conflict management", <FeaturedConflictDetails conflictId={row.id} initialRow={row} getColumnsInfo={getColumnsInfo} />,
            { openInNewTab: true, focusNewTab: true, replaceActive: false });
    }, [row, getColumnsInfo, showDialog]);
    const openRef = useRef(open);
    useEffect(() => { openRef.current = open; }, [open]);
    const registeredOpen = useCallback(() => openRef.current(), []);
    useEffect(() => {
        onOpenReady?.(row.id, registeredOpen);
        return () => onOpenReady?.(row.id, null);
    }, [onOpenReady, row.id, registeredOpen]);

    return <div className="flex items-center gap-1 min-w-0">
        <Button size="sm" variant="ghost" className="max-w-55 truncate justify-start text-primary" onClick={open} title={row.name}>{row.name}</Button>
        <Button asChild size="sm" variant="ghost" className="px-1.5 shrink-0">
            <a href={buildWarsConflictUrl(row.id)} aria-label={`View ${row.name} analysis`} title="View analysis" target="_blank" rel="noreferrer"><ExternalLink className="size-3.5" /></a>
        </Button>
    </div>;
}
