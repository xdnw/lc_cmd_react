import CommandActionButton from "@/components/cmd/CommandActionButton";
import { useDialog } from "@/components/layout/DialogContext";
import { Button } from "@/components/ui/button";
import { BlockCopyButton } from "@/components/ui/block-copy-button";
import type { WebVirtualConflict } from "@/lib/apitypes.d.ts";
import { VIRTUALCONFLICTINFO } from "@/lib/endpoints";
import { bulkQueryOptions } from "@/lib/queries";
import { getScopeGeneration, isScopeTransitioning, useScopeGeneration } from "@/lib/sessionScope";
import { buildWarsConflictUrl } from "@/lib/warsFrontend";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, PencilLine } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import TemporaryConflictEditor from "./TemporaryConflictEditor";
import { DELETE_TEMPORARY, formatConflictDate, formatConflictInterval, temporaryConflictLabel, TEMPORARY_TURN_MS } from "./temporaryConflictActions";
import type { TemporaryConflictRow } from "./temporaryConflictTableSchema";

function Coalition({ side, ids, names, windows }: { side: number; ids: number[]; names: Record<string, string>; windows: WebVirtualConflict["participantWindows"] }) {
    return <section className="min-w-0 rounded-md border border-border/70 bg-muted/10 p-3">
        <h3 className="flex flex-wrap items-baseline justify-between gap-1 font-medium">Coalition {side}<span className="text-xs text-muted-foreground">{ids.length} {ids.length === 1 ? "alliance" : "alliances"}</span></h3>
        <ul className="mt-2 space-y-1">
            {ids.map(id => {
                const window = windows?.[id];
                return <li key={id}><a className="text-primary hover:underline break-words" href={`https://politicsandwar.com/alliance/id=${id}`} target="_blank" rel="noreferrer">{names[String(id)] || `Alliance ${id}`}</a>
                    {window && (window.startTurn != null || window.endTurn != null) && <div className="text-xs text-muted-foreground tabular-nums">{window.startTurn == null ? "Conflict start" : formatConflictDate(Number(window.startTurn) * TEMPORARY_TURN_MS, true)} – {window.endTurn == null ? "Conflict end" : formatConflictDate(Number(window.endTurn) * TEMPORARY_TURN_MS, true)}</div>}
                </li>;
            })}
        </ul>
    </section>;
}

export function TemporaryConflictDetails({ conflictRef, onReadback, onInspect, initialEdit = false }: {
    conflictRef: string;
    onReadback: () => void;
    onInspect?: (info: WebVirtualConflict) => void;
    initialEdit?: boolean;
}) {
    const generation = useScopeGeneration();
    const openedGeneration = useRef(generation);
    const currentScope = openedGeneration.current === generation && !isScopeTransitioning();
    const [revise, setRevise] = useState(false);
    const requestedEdit = useRef(initialEdit);
    const { data, isFetching, error } = useQuery({
        ...bulkQueryOptions(VIRTUALCONFLICTINFO.endpoint, { conflict: conflictRef }, false, 0),
        enabled: currentScope,
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
    });
    const info = data?.data as WebVirtualConflict | undefined;
    const exactInfo = info?.id === conflictRef ? info : undefined;
    const sides = exactInfo?.alliances?.conflict_alliances?.["-1"];
    useEffect(() => {
        if (currentScope && !isFetching && !error && exactInfo && sides?.length === 2) {
            onInspect?.(exactInfo);
            if (requestedEdit.current) {
                requestedEdit.current = false;
                if (exactInfo.revision) setRevise(true);
            }
        }
    }, [currentScope, isFetching, error, exactInfo, sides, onInspect]);
    const queryClient = useQueryClient();
    const refresh = useCallback(() => {
        onReadback();
        void queryClient.invalidateQueries({ queryKey: [VIRTUALCONFLICTINFO.endpoint.name, { conflict: conflictRef }], exact: true });
    }, [onReadback, queryClient, conflictRef]);
    if (!currentScope) return <p role="alert">The account or server changed. Reopen this comparison.</p>;
    if (error && !revise) return <p role="alert" className="text-sm text-destructive">{String(error)}</p>;
    if (isFetching && !revise) return <p className="text-sm" role="status">Loading comparison…</p>;
    if (!exactInfo || sides?.length !== 2) return <p className="text-sm" role="status">Conflict details could not be verified.</p>;

    const analysisUrl = buildWarsConflictUrl(exactInfo.id);
    return <div className="space-y-3 text-sm">
        {!revise && <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
                <h2 className="text-base font-semibold break-words">{temporaryConflictLabel(exactInfo)}</h2>
                {exactInfo.name && exactInfo.name !== "Generated conflict" && <p className="text-xs text-muted-foreground">{exactInfo.name}</p>}
                <div className="flex items-center gap-1 text-xs text-muted-foreground">
                    <span>{formatConflictDate(exactInfo.date, true)} – {formatConflictDate(exactInfo.end, true)}</span>
                    <BlockCopyButton getText={() => conflictRef} variant="ghost" size="iconSm" aria-label="Copy conflict ID" />
                </div>
            </div>
            <Button asChild size="sm"><a href={analysisUrl} target="_blank" rel="noreferrer">Open analysis <ExternalLink className="size-3.5" /></a></Button>
        </div>}
        {revise ? <TemporaryConflictEditor source={exactInfo} canDetect onReadback={refresh} onCancel={() => setRevise(false)} /> : <>
            <div className="grid gap-2 sm:grid-cols-2">
                <Coalition side={1} ids={sides[0] ?? []} names={exactInfo.alliances.alliance_names} windows={exactInfo.participantWindows} />
                <Coalition side={2} ids={sides[1] ?? []} names={exactInfo.alliances.alliance_names} windows={exactInfo.participantWindows} />
            </div>
            <div className="flex items-center gap-2">
                {exactInfo.revision ? <Button variant="outline" size="sm" onClick={() => setRevise(true)}><PencilLine className="size-4" /> Edit comparison</Button> : <span className="text-xs text-muted-foreground">The server hasn't supplied an editable revision.</span>}
            </div>
        </>}
        {!revise && (exactInfo.status || exactInfo.cb || exactInfo.wiki) && <details className="border-t border-border/70 pt-2">
            <summary className="cursor-pointer font-medium">Conflict information</summary>
            {exactInfo.status && <p className="mt-2 whitespace-pre-wrap break-words">{exactInfo.status}</p>}
            {exactInfo.cb && <p className="mt-2 whitespace-pre-wrap break-words">{exactInfo.cb}</p>}
            {exactInfo.wiki && <p className="mt-2 break-words">{exactInfo.wiki}</p>}
        </details>}
        {!revise && <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-2">
            <Link to="/commands" className="text-xs text-primary hover:underline">Expert commands</Link>
            <CommandActionButton command={DELETE_TEMPORARY} args={{ conflict: conflictRef }}
                label="Delete comparison" classes="!text-destructive !shadow-none before:!bg-transparent before:!border before:!border-destructive/40" showResultDialog onReadback={refresh}
                canSubmit={() => getScopeGeneration() === openedGeneration.current && !isScopeTransitioning()} />
        </div>}
    </div>;
}

export default function TemporaryConflictActionsDialogButton({ row, onReadback, onInspect }: {
    row: TemporaryConflictRow;
    onReadback: () => void;
    onInspect?: (info: WebVirtualConflict, row: TemporaryConflictRow) => void;
}) {
    const { showDialog } = useDialog();
    const openDetails = useCallback((initialEdit = false) => {
        showDialog(initialEdit ? "Edit comparison" : "Temporary conflict", <TemporaryConflictDetails conflictRef={row.commandConflictRef} onReadback={onReadback}
            initialEdit={initialEdit} onInspect={info => onInspect?.(info, row)} />,
            { openInNewTab: true, focusNewTab: true, replaceActive: false });
    }, [row, onReadback, onInspect, showDialog]);
    const known = Boolean(row.start) || row.name !== `${row.meta.nationId}/${row.meta.uuid}`;
    const label = known ? row.name : "Comparison";
    return <div className="flex items-center justify-between gap-1 min-w-0 w-full">
        <button type="button" className="min-w-0 flex flex-col items-start justify-center text-left text-primary hover:underline focus-visible:outline-2 focus-visible:outline-primary"
            title={known ? label : "View comparison details"} onClick={() => openDetails()}>
            <span className="flex max-w-full items-center gap-1 leading-tight">
                <span className="truncate font-medium">{label}</span>
                {!known && <span className="text-xs text-muted-foreground font-mono shrink-0">{row.meta.uuid.slice(0, 8)}</span>}
            </span>
            <span aria-hidden="true" className="sm:hidden max-w-full truncate text-[10px] leading-tight text-muted-foreground tabular-nums">
                {row.start ? formatConflictInterval(row.start, row.end) : row.dateModified ? `Modified ${formatConflictDate(row.dateModified)}` : ""}
            </span>
        </button>
        <div className="flex shrink-0 items-center gap-0.5">
            <Button asChild size="sm" variant="ghost" className="text-primary px-1.5">
                <a href={buildWarsConflictUrl(row.commandConflictRef)} target="_blank" rel="noreferrer"
                    title="Open analysis" aria-label={`Open analysis for ${label}`}><ExternalLink className="size-3.5" /> Analysis</a>
            </Button>
            <Button variant="ghost" size="sm" className="px-1.5" onClick={() => openDetails(true)}
                aria-label={`Edit comparison ${known ? label : row.meta.uuid.slice(0, 8)}`} title="Edit comparison"><PencilLine className="size-3.5" /> Edit</Button>
            <span className="hidden sm:inline-flex"><BlockCopyButton getText={() => row.commandConflictRef} variant="ghost" size="iconSm" aria-label="Copy conflict ID" /></span>
        </div>
    </div>;
}
