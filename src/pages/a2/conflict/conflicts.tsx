import { useSession } from "@/components/api/SessionContext";
import { useDialog } from "@/components/layout/DialogContext";
import CommandDialogForm from "@/components/cmd/CommandDialogForm";
import type { WebTable } from "@/lib/apitypes";
import type { QueryResult } from "@/lib/BulkQuery";
import { Button } from "@/components/ui/button";
import { RENDERERS } from "@/components/ui/renderers";
import { PERMISSION, TABLE } from "@/lib/endpoints";
import { bulkQueryOptions } from "@/lib/queries";
import type { JSONValue } from "@/lib/internaltypes";
import type { ConfigColumns, TableRowSelection, TableRowSelectionId } from "@/pages/custom_table/DataTable";
import type { ColumnRendererInput } from "@/pages/custom_table/legacyRendererNormalization";
import { StaticTable } from "@/pages/custom_table/StaticTable";
import { usePermission } from "@/utils/PermUtil";
import { serializeIdSet, useIdSelection } from "@/utils/useIdSelection";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ConflictPageNav from "./ConflictPageNav";
import ConflictActionsDialogButton from "./ConflictActionsDialogButton";
import { CONFLICT_COMMANDS } from "./conflictActions";
import { featuredConflictPermissionOptions } from "./featuredConflictPermission";
import {
    conflictColumnRenderers,
    conflictPlaceholderColumns,
    featuredConflictTableArgs,
    featuredMembershipTableArgs,
    createConflictRow,
    getConflictRawValue,
    toConflictId,
} from "./conflictTableSchema";
import { compareConflictsByEndDateDesc, isOpenEndedTurn } from "./conflictsPageRules";
import { useConflictAutoOpen } from "./useConflictAutoOpen";

const createPermQuery = { command: CONFLICT_COMMANDS.createConflict.join(" ") };
const conflictTableQueryArgs = featuredConflictTableArgs;

function PublishSelectionForm({ ids, onReadback }: { ids: string; onReadback: () => void }) {
    const [completed, setCompleted] = useState(false);
    return <CommandDialogForm commandPath={CONFLICT_COMMANDS.syncWebsite} initialValues={{ conflicts: ids }}
        filterArguments={arg => arg.name !== "conflicts"}
        visibleOptionalArguments={["upload_graph", "reinitialize_wars", "reinitialize_graphs"]}
        draftError={values => String(values.conflicts).split(",").sort().join(",") !== ids.split(",").sort().join(",") ? "Selected conflicts changed." : undefined}
        showCommandTitle={false} runLabel="Publish selected" runDisabled={completed} onReadback={() => { setCompleted(true); onReadback(); }} />;
}

export default function Conflicts() {
    const queryClient = useQueryClient();
    const { showDialog } = useDialog();

    // Prefetch permissions during render so they enter the bulk queue in the
    // same synchronous context as LoadTable's useSuspenseQuery fetch.
    // Without this, useQuery (permissions) defers queryFn to a post-render
    // effect, which can miss the 200ms batch window when renders are heavy.
    const { session } = useSession();
    const isLoggedIn = Boolean(session?.user_valid || session?.nation_valid || session?.registered);
    if (isLoggedIn) {
        void queryClient.prefetchQuery(featuredConflictPermissionOptions());
        void queryClient.prefetchQuery(bulkQueryOptions(PERMISSION.endpoint, createPermQuery));
    }

    const managementPermission = useQuery({ ...featuredConflictPermissionOptions(), enabled: isLoggedIn });
    const { permission: createPermission, error: editPermissionError } = usePermission(CONFLICT_COMMANDS.createConflict, { showDialogOnError: false, enabled: isLoggedIn });

    const selected = useIdSelection<number>();
    const [renderedRowIds, setRenderedRowIds] = useState<number[]>([]);
    const [mine, setMine] = useState(false);
    const myAlliance = session?.alliance ?? 0;
    const membershipArgs = featuredMembershipTableArgs(myAlliance);
    const membership = useQuery({ ...bulkQueryOptions(TABLE.endpoint, membershipArgs), enabled: mine && myAlliance > 0 });
    const mineIds = useMemo(() => new Set((membership.data?.data?.cells?.slice(1) ?? [])
        .filter(row => row[1] === true || row[1] === 1 || String(row[1]).toLowerCase() === "true")
        .map(row => Number(row[0]))), [membership.data]);
    const setFilter = (next: boolean) => { selected.clear(); setMine(next); };
    const conflictOpenersRef = useRef(new Map<number, () => void>());
    const columnsInfoRef = useRef<ConfigColumns[] | undefined>(undefined);
    const { targetConflictId, autoOpenIfAvailable } = useConflictAutoOpen();

    const canSync = isLoggedIn && !managementPermission.error && managementPermission.data?.data?.success === true;
    const canCreate = isLoggedIn && Boolean(createPermission?.success);

    const refreshTable = useCallback(async () => {
        await Promise.all([queryClient.invalidateQueries({ queryKey: [TABLE.endpoint.name, conflictTableQueryArgs], exact: true }),
            ...(myAlliance ? [queryClient.invalidateQueries({ queryKey: [TABLE.endpoint.name, featuredMembershipTableArgs(myAlliance)], exact: true })] : [])]);
    }, [queryClient, myAlliance]);

    const getColumnsInfo = useCallback(() => {
        return columnsInfoRef.current;
    }, []);

    const selectAllVisible = useCallback(() => {
        selected.addMany(renderedRowIds);
    }, [renderedRowIds, selected]);

    const openCreate = () => showDialog("Create featured conflict", <CommandDialogForm commandPath={CONFLICT_COMMANDS.createConflict}
        initialValues={{}} runLabel="Create conflict" showCommandTitle={false} onReadback={() => void refreshTable()} />);
    const openBulkPublish = () => {
        const table = queryClient.getQueryData<QueryResult<WebTable>>([TABLE.endpoint.name, conflictTableQueryArgs])?.data;
        const chosen = (table?.cells.slice(1) as JSONValue[][] | undefined)?.map(createConflictRow).filter(row => selected.selectedIds.has(row.id)) ?? [];
        if (!chosen.length || chosen.length !== selected.count) return;
        const ids = serializeIdSet(new Set(chosen.map(row => row.id)));
        showDialog("Publish selected conflicts", <>
            <ul className="mb-2 space-y-1 text-sm">{chosen.map(row => <li key={row.id}>{row.name} <span className="text-muted-foreground">#{row.id}</span></li>)}</ul>
            <PublishSelectionForm ids={ids} onReadback={() => void refreshTable()} />
        </>);
    };

    const registerConflictOpener = useCallback((id: number, open: (() => void) | null) => {
        const openers = conflictOpenersRef.current;
        const existing = openers.get(id);

        if (!open) {
            if (existing) {
                openers.delete(id);
            }
            return;
        }

        if (existing !== open) {
            openers.set(id, open);
            if (targetConflictId) {
                autoOpenIfAvailable((targetId) => {
                    const parsedId = toConflictId(targetId);
                    if (parsedId === null) return undefined;
                    return conflictOpenersRef.current.get(parsedId);
                });
            }
        }
    }, [autoOpenIfAvailable, targetConflictId]);

    const columnRenderers = useMemo<Record<string, ColumnRendererInput>>(() => ({
        ...conflictColumnRenderers,
        getname: {
            display: (value, context) => {
                if (!context?.row) return String(value ?? "");
                const row = createConflictRow(context.row);
                return row.id < 0 ? String(value ?? "") : <ConflictActionsDialogButton row={row}
                    getColumnsInfo={getColumnsInfo} onOpenReady={registerConflictOpener} />;
            },
        },
        getendturn: {
            display: (value) => isOpenEndedTurn(Number(value)) ? "Ongoing" : RENDERERS.turn_to_date.display(Number(value) - 1),
        },
    }), [getColumnsInfo, registerConflictOpener]);

    const transformRows = useCallback((rows: JSONValue[][]) => {
        return rows.filter(row => !mine || !myAlliance || mineIds.has(Number(getConflictRawValue(row, "id")))).sort(compareConflictsByEndDateDesc);
    }, [mine, myAlliance, mineIds]);

    const onColumnsLoaded = useCallback((columns: ConfigColumns[]) => {
        columnsInfoRef.current = columns;
    }, []);

    const getConflictRowId = useCallback((row: JSONValue[]) => {
        return toConflictId(getConflictRawValue(row, "id"));
    }, []);

    useEffect(() => {
        if (!targetConflictId) return;
        if (mine) { setMine(false); selected.clear(); return; }
        autoOpenIfAvailable((targetId) => {
            const id = toConflictId(targetId);
            if (id === null) return undefined;
            return conflictOpenersRef.current.get(id);
        });
    }, [autoOpenIfAvailable, targetConflictId, mine, selected.clear]);

    const rowSelection = useMemo<TableRowSelection>(() => ({
        selectedIds: selected.selectedIds,
        onSelectedIdsChange: (nextSelectedIds: Set<TableRowSelectionId>) => {
            selected.setSelectedIds(new Set(Array.from(nextSelectedIds).filter((id): id is number => typeof id === "number")));
        },
        onVisibleIdsChange: (nextVisibleIds: TableRowSelectionId[]) => {
            setRenderedRowIds(nextVisibleIds.filter((id): id is number => typeof id === "number"));
        },
        getLabel: (id) => typeof id === "number" && selected.selectedIds.has(id) ? `Deselect conflict ${id}` : `Select conflict ${id}`,
        copySelection: {
            label: "Copy selected conflicts",
            serialize: (nextSelectedIds) => serializeIdSet(new Set(Array.from(nextSelectedIds).filter((id): id is number => typeof id === "number"))),
        },
        debugTagPrefix: "conflict-select",
    }), [selected]);

    const permissionErrors = useMemo(() => {
        if (!isLoggedIn) {
            return [] as string[];
        }

        const errors: string[] = [];
        if (managementPermission.error) errors.push(`Conflict management unavailable: ${managementPermission.error.message}`);
        if (editPermissionError && !createPermission) errors.push(`Create permission unavailable: ${editPermissionError}`);
        return errors;
    }, [createPermission, editPermissionError, isLoggedIn, managementPermission.error]);

    return (
        <>
            <ConflictPageNav />

            {permissionErrors.length > 0 && (
                <div className="mb-2 rounded border border-amber-400/50 bg-amber-500/10 px-3 py-2 text-sm">
                    {permissionErrors.map((message) => (
                        <div key={message} className="text-amber-900 dark:text-amber-200">{message}</div>
                    ))}
                </div>
            )}

            <div className="mb-2 flex flex-wrap items-center gap-1.5">
                <h1 className="text-xl font-semibold mr-2">Featured conflicts</h1>
                {myAlliance > 0 && <div className="flex gap-0.5">
                    <Button variant="filter" size="sm" aria-pressed={!mine} onClick={() => setFilter(false)}>All</Button>
                    <Button variant="filter" size="sm" aria-pressed={mine} onClick={() => setFilter(true)}>My alliance</Button>
                </div>}
                <div className="ml-auto flex flex-wrap items-center gap-1">
                    {canCreate && <Button variant="outline" size="sm" onClick={openCreate}>Create conflict</Button>}
                    {canSync && <Button variant="outline" size="sm" disabled={selected.count === 0 || (mine && (membership.isFetching || !!membership.error))} onClick={openBulkPublish}>Publish selected{selected.count ? ` (${selected.count})` : ""}</Button>}
                    <Button variant="ghost" size="sm" onClick={selectAllVisible} disabled={renderedRowIds.length === 0 || (mine && membership.isFetching)}>Select visible</Button>
                    {selected.count > 0 && <Button variant="ghost" size="sm" onClick={selected.clear}>Clear selection</Button>}
                </div>
            </div>
            {mine && membership.isFetching && <p role="status" className="text-sm text-muted-foreground">Loading alliance participation…</p>}
            {mine && membership.error && <p role="alert" className="text-sm text-destructive">Could not load alliance participation. <Button variant="outline" size="sm" onClick={() => void membership.refetch()}>Retry</Button></p>}

            <StaticTable
                type="Conflict"
                selection={{ "": "*" }}
                columns={conflictPlaceholderColumns.aliasedArray()}
                columnRenderers={columnRenderers}
                transformRows={transformRows}
                indexColumnWidth={64}
                onColumnsLoaded={onColumnsLoaded}
                getRowId={getConflictRowId}
                rowSelection={rowSelection}
            />
        </>
    );
}
