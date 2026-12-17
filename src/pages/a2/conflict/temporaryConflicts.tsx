import { useSession } from "@/components/api/SessionContext";
import { activityEntryPath } from "@/components/layout/contextPreservingNavigation";
import { useDialog } from "@/components/layout/DialogContext";
import { Button } from "@/components/ui/button";
import type { WebVirtualConflict } from "@/lib/apitypes.d.ts";
import { getScopeGeneration, isScopeTransitioning, useScopeGeneration } from "@/lib/sessionScope";
import { VIRTUALCONFLICTS, VIRTUALCONFLICTINFO } from "@/lib/endpoints";
import type { JSONValue } from "@/lib/internaltypes";
import { bulkQueryOptions } from "@/lib/queries";
import { InMemoryDataTable } from "@/pages/custom_table/InMemoryDataTable";
import type { ConfigColumns, TableRowSelection, TableRowSelectionId } from "@/pages/custom_table/DataTable";
import { createTableCellModel } from "@/pages/custom_table/grid/types";
import { RENDERERS } from "@/components/ui/renderers";
import { serializeIdSet, useIdSelection } from "@/utils/useIdSelection";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Plus } from "lucide-react";
import ConflictPageNav from "./ConflictPageNav";
import TemporaryConflictActionsDialogButton, { TemporaryConflictDetails } from "./TemporaryConflictActionsDialogButton";
import TemporaryConflictEditor, { useTemporaryCreationPermission } from "./TemporaryConflictEditor";
import { mapTemporaryConflictRows, type TemporaryConflictRow } from "./temporaryConflictTableSchema";
import { useConflictAutoOpen } from "./useConflictAutoOpen";
import { formatConflictInterval, isTemporaryConflictId, temporaryConflictLabel } from "./temporaryConflictActions";

const ACTIONS_RENDERER = "temporary-conflict-actions";
type Mode = "mine" | "all";
const mineArgs = {};
const allArgs = { all: "true" };

function buildColumns(rowsByKey: ReadonlyMap<string, TemporaryConflictRow>, onReadback: () => void,
    onInspect: (info: WebVirtualConflict, row: TemporaryConflictRow) => void, ownNation?: number, ownName?: string): ConfigColumns[] {
    return [
        {
            title: "Comparison", index: 3, width: 320, sortable: false, editable: false, draggable: false,
            cell: value => {
                const rowKey = String(value ?? "");
                const row = rowsByKey.get(rowKey);
                return createTableCellModel({
                    view: row ? { kind: "custom", rendererKey: ACTIONS_RENDERER, props: { rowKey } } : { kind: "empty" },
                    exportText: row ? (row.start ? row.name : rowKey) : rowKey, inspectText: rowKey, copyText: rowKey,
                });
            },
            customCellRenderers: {
                [ACTIONS_RENDERER]: ({ rowKey }) => {
                    const row = typeof rowKey === "string" ? rowsByKey.get(rowKey) : undefined;
                    if (!row) return "—";
                    return <TemporaryConflictActionsDialogButton row={row} onReadback={onReadback} onInspect={onInspect} />;
                },
            },
        },
        {
            title: "War dates", index: 4, width: 218, sortable: false, editable: false, draggable: true,
            cell: value => {
                const row = rowsByKey.get(String(value ?? ""));
                const text = row ? formatConflictInterval(row.start, row.end) : "—";
                return createTableCellModel({
                    view: { kind: "text", text }, exportText: text, inspectText: text, copyText: text,
                });
            },
        },
        {
            title: "Modified", index: 2, width: 152, sortable: true, editable: false, draggable: true,
            cell: value => {
                const timestamp = Number(value ?? 0);
                const text = timestamp > 0 ? String(RENDERERS.time_ms?.display?.(timestamp) ?? new Date(timestamp).toLocaleString()) : "—";
                return createTableCellModel({
                    view: { kind: "date", text, value: timestamp > 0 ? timestamp : null },
                    sortValue: timestamp > 0 ? timestamp : null,
                    exportText: text, inspectText: text, copyText: text,
                });
            },
        },
        {
            title: "Owner", index: 1, width: 124, sortable: true, editable: false, draggable: true,
            cell: value => {
                const id = Number(value);
                const label = id === ownNation ? ownName || "You" : `Nation #${id}`;
                return createTableCellModel({
                    view: { kind: "text", text: label }, sortValue: id,
                    exportText: label, inspectText: `Nation #${id}`, copyText: String(id),
                });
            },
        },
    ];
}

export default function TemporaryConflicts() {
    const queryClient = useQueryClient();
    const { showDialog } = useDialog();
    const { selectedIds, count, addMany, setSelectedIds, clear } = useIdSelection<string>();
    const { session, scopeVersion, scopePending } = useSession();
    const { canCreate, permissionPending, permissionError } = useTemporaryCreationPermission();
    const [mode, setMode] = useState<Mode>("mine");
    const generation = useScopeGeneration();
    // The listing contains only IDs, revisions and modification dates. Remember sides and dates
    // from deliberately inspected records, not one cloud read per table row.
    const [seenDetails, setSeenDetails] = useState<ReadonlyMap<string, { label: string; start: number; end: number; modified?: number; revision?: string; generation: number }>>(() => new Map());
    const rememberDetails = useCallback((info: WebVirtualConflict, row?: TemporaryConflictRow) => {
        if (getScopeGeneration() !== generation || isScopeTransitioning() || (row && info.id !== row.commandConflictRef)) return;
        const label = temporaryConflictLabel(info);
        const start = Number(info.date), end = Number(info.end);
        setSeenDetails(previous => {
            const existing = previous.get(info.id);
            if (existing?.label === label && existing.start === start && existing.end === end && existing.modified === row?.dateModified && existing.revision === info.revision && existing.generation === generation) return previous;
            const next = new Map(previous);
            next.set(info.id, { label, start, end, modified: row?.dateModified, revision: info.revision, generation });
            return next;
        });
    }, [generation]);
    const [renderedRowKeys, setRenderedRowKeys] = useState<string[]>([]);
    const { targetConflictId, autoOpenIfAvailable } = useConflictAutoOpen();
    const queryArgs = mode === "all" ? allArgs : mineArgs;
    const { data, isFetching, isError, error } = useQuery(
        { ...bulkQueryOptions(VIRTUALCONFLICTS.endpoint, queryArgs, false, 0), refetchOnWindowFocus: false, refetchOnReconnect: false },
    );
    const parsedRows = useMemo(() => mapTemporaryConflictRows(data?.data), [data?.data]);
    const rows = useMemo(() => parsedRows.rows.map(row => {
        const seen = seenDetails.get(row.key);
        if (seen && (row.meta.revision ? seen.revision === row.meta.revision : seen.modified === row.dateModified) && seen.generation === generation) {
            return { ...row, name: seen.label, start: seen.start, end: seen.end };
        }
        // Returning to this page can reuse a deliberate detail read already in
        // the scope-cleared query cache, but only for the exact listed revision.
        if (row.meta.revision && !scopePending && !isScopeTransitioning()) {
            const cached = queryClient.getQueryData<{ data?: WebVirtualConflict }>([VIRTUALCONFLICTINFO.endpoint.name, { conflict: row.key }])?.data;
            if (cached?.id === row.key && cached.revision === row.meta.revision && cached.alliances?.conflict_alliances?.["-1"]?.length === 2) {
                return { ...row, name: temporaryConflictLabel(cached), start: Number(cached.date), end: Number(cached.end) };
            }
        }
        return row;
    }), [parsedRows.rows, seenDetails, generation, queryClient, scopePending]);
    const rowsByKey = useMemo(() => new Map(rows.map(row => [row.key, row])), [rows]);
    const tableRows = useMemo<JSONValue[][]>(() => rows.map(row => [
        row.key, row.meta.nationId, row.dateModified, row.key, row.key,
    ]), [rows]);

    const onReadback = useCallback(() => {
        void queryClient.invalidateQueries({ queryKey: [VIRTUALCONFLICTS.endpoint.name] });
    }, [queryClient]);

    const openCreate = useCallback(() => {
        showDialog("New temporary conflict", <TemporaryConflictEditor onReadback={onReadback} />,
            { openInNewTab: true, focusNewTab: true, replaceActive: false });
    }, [onReadback, showDialog]);

    // A complete reference can be opened directly; virtualConflictInfo checks
    // ownership on the server. A UUID alone must identify one listed row.
    useEffect(() => {
        if (!targetConflictId || scopePending) return;
        autoOpenIfAvailable(id => {
            const matches = isTemporaryConflictId(id) ? [] : rows.filter(row => row.meta.uuid === id);
            const conflictRef = isTemporaryConflictId(id) ? id : matches.length === 1 ? matches[0].commandConflictRef : null;
            if (!conflictRef) return undefined;
            const row = rowsByKey.get(conflictRef);
            return () => showDialog("Temporary conflict", <TemporaryConflictDetails conflictRef={conflictRef} onReadback={onReadback}
                onInspect={info => rememberDetails(info, row)} />,
                { openInNewTab: true, focusNewTab: true, replaceActive: false });
        });
    }, [autoOpenIfAvailable, onReadback, rememberDetails, rows, rowsByKey, scopePending, showDialog, targetConflictId]);

    useEffect(() => {
        clear();
        setSeenDetails(new Map());
        setMode("mine");
    }, [scopeVersion, clear]);
    const switchMode = useCallback((next: Mode) => {
        clear();
        setMode(next);
    }, [clear]);
    const getRowId = useCallback((row: JSONValue[]) => String(row[0] ?? "") || null, []);
    const rowSelection = useMemo<TableRowSelection>(() => ({
        selectedIds,
        onSelectedIdsChange: (next: Set<TableRowSelectionId>) => setSelectedIds(new Set(Array.from(next).filter((id): id is string => typeof id === "string"))),
        onVisibleIdsChange: (next: TableRowSelectionId[]) => setRenderedRowKeys(next.filter((id): id is string => typeof id === "string")),
        getLabel: id => {
            const row = rowsByKey.get(String(id));
            const label = row?.start ? row.name : `comparison ${row?.meta.uuid.slice(0, 8) ?? ""}`;
            return `${selectedIds.has(String(id)) ? "Deselect" : "Select"} ${label}`;
        },
        copySelection: {
            label: "Copy selected temporary conflicts",
            serialize: next => serializeIdSet(new Set(Array.from(next).filter((id): id is string => typeof id === "string"))),
        },
        showRowNumber: false,
        debugTagPrefix: "temporary-conflict-select",
    }), [selectedIds, setSelectedIds, rowsByKey]);
    const columnsInfo = useMemo(() => buildColumns(rowsByKey, onReadback, rememberDetails, session?.nation, session?.nation_name), [rowsByKey, onReadback, rememberDetails, session?.nation, session?.nation_name]);

    return <>
        <ConflictPageNav />
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <h1 className="text-xl font-semibold">Temporary conflicts</h1>
            <Button size="sm" disabled={!canCreate} onClick={openCreate}><Plus className="size-4" /> New comparison</Button>
        </div>
        {!session?.nation_valid ? <p className="mb-2 text-sm text-muted-foreground"><Link to={activityEntryPath(session ? "/register" : "/login", "/temporary-conflicts")} className="text-primary underline">{session ? "Link your nation" : "Sign in with a linked nation"}</Link> to manage temporary conflicts.</p> :
            !canCreate && !permissionPending ? <p className="mb-2 text-xs text-muted-foreground">{permissionError || "Creating a temporary conflict requires administrator permission."}</p> : null}
        <div className="mb-2 flex flex-wrap items-center gap-2">
            <div className="flex gap-1">
                <Button variant={mode === "mine" ? "default" : "outline"} size="sm" onClick={() => switchMode("mine")}>Mine</Button>
                <Button variant={mode === "all" ? "default" : "outline"} size="sm" onClick={() => switchMode("all")} disabled={!session?.nation_valid}>All</Button>
            </div>
            <div className="ml-auto flex flex-wrap items-center gap-1">
                <Button variant="ghost" size="sm" disabled={!renderedRowKeys.length} onClick={() => addMany(renderedRowKeys)}>Select visible</Button>
                {count > 0 && <Button variant="ghost" size="sm" onClick={clear}>Clear {count} selected</Button>}
            </div>
        </div>
        {isError && <p role="alert" className="mb-2 text-sm text-destructive">{String(error)}</p>}
        {parsedRows.droppedRows > 0 && <p role="alert" className="mb-2 text-xs text-muted-foreground">{parsedRows.droppedRows} entries have invalid conflict identities.</p>}
        {isFetching && <div className="mb-2 text-xs text-muted-foreground">Loading temporary conflicts…</div>}
        {!isFetching && !isError && !rows.length && <p className="text-sm text-muted-foreground py-3">No temporary conflicts yet.</p>}
        <InMemoryDataTable columnsInfo={columnsInfo} data={tableRows} sort={{ idx: 2, dir: "desc" }}
            indexColumnWidth={34} getRowId={getRowId} rowSelection={rowSelection} />
    </>;
}
