import { useSession } from "@/components/api/SessionContext";
import { Button } from "@/components/ui/button";
import { PERMISSION, TABLE } from "@/lib/endpoints";
import { bulkQueryOptions } from "@/lib/queries";
import type { JSONValue } from "@/lib/internaltypes";
import type { ClientColumnOverlay, ConfigColumns, TableRowSelection, TableRowSelectionId } from "@/pages/custom_table/DataTable";
import { createTableCellModel } from "@/pages/custom_table/grid/types";
import BulkActionsToolbar from "@/pages/custom_table/actions/BulkActionsToolbar";
import { StaticTable } from "@/pages/custom_table/StaticTable";
import { usePermission } from "@/utils/PermUtil";
import { serializeIdSet, useIdSelection } from "@/utils/useIdSelection";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ConflictPageNav from "./ConflictPageNav";
import ConflictActionsDialogButton from "./ConflictActionsDialogButton";
import {
    CONFLICT_EDIT_PERMISSION_PATH,
    CONFLICT_SYNC_PERMISSION_PATH,
    createConflictBulkActions,
    createConflictRowActions,
    type ConflictBulkAction,
    type ConflictRowAction,
} from "./conflictActions";
import {
    conflictColumnRenderers,
    conflictPlaceholderColumns,
    createConflictRow,
    getConflictRawValue,
    isConflictRow,
    toConflictId,
    type ConflictRow,
} from "./conflictTableSchema";
import { compareConflictsByEndDateDesc, isConflictActionFrontendUngated } from "./conflictsPageRules";
import { useConflictAutoOpen } from "./useConflictAutoOpen";

const syncPermissionKey = CONFLICT_SYNC_PERMISSION_PATH.join(" ");
const editPermissionKey = CONFLICT_EDIT_PERMISSION_PATH.join(" ");
const syncPermQuery = { command: syncPermissionKey };
const editPermQuery = { command: editPermissionKey };
const conflictTableQueryArgs = {
    type: "Conflict",
    selection_str: "*",
    columns: conflictPlaceholderColumns.array(),
} as const;
const CONFLICT_ACTIONS_RENDERER_KEY = "conflict-actions";

export default function Conflicts() {
    const queryClient = useQueryClient();

    // Prefetch permissions during render so they enter the bulk queue in the
    // same synchronous context as LoadTable's useSuspenseQuery fetch.
    // Without this, useQuery (permissions) defers queryFn to a post-render
    // effect, which can miss the 200ms batch window when renders are heavy.
    const { session } = useSession();
    const isLoggedIn = Boolean(session?.user_valid || session?.nation_valid || session?.registered);
    if (isLoggedIn) {
        void queryClient.prefetchQuery(bulkQueryOptions(PERMISSION.endpoint, syncPermQuery));
        void queryClient.prefetchQuery(bulkQueryOptions(PERMISSION.endpoint, editPermQuery));
    }

    const { permission: syncPermission, isFetching: syncPermissionFetching, error: syncPermissionError } = usePermission(CONFLICT_SYNC_PERMISSION_PATH, { showDialogOnError: false, enabled: isLoggedIn });
    const { permission: editPermission, isFetching: editPermissionFetching, error: editPermissionError } = usePermission(CONFLICT_EDIT_PERMISSION_PATH, { showDialogOnError: false, enabled: isLoggedIn });

    const selected = useIdSelection<number>();
    const [reloadToken, setReloadToken] = useState(0);
    const [renderedRowIds, setRenderedRowIds] = useState<number[]>([]);
    const conflictOpenersRef = useRef(new Map<number, () => void>());
    const selectedIdsRef = useRef(selected.selectedIds);
    const columnsInfoRef = useRef<ConfigColumns[] | undefined>(undefined);
    const { targetConflictId, autoOpenIfAvailable } = useConflictAutoOpen();

    useEffect(() => {
        selectedIdsRef.current = selected.selectedIds;
    }, [selected.selectedIds]);

    const canSync = isLoggedIn && (syncPermissionFetching || Boolean(syncPermission?.success));
    const canEdit = isLoggedIn && (editPermissionFetching || Boolean(editPermission?.success));

    const refreshTable = useCallback(async () => {
        await queryClient.invalidateQueries({ queryKey: [TABLE.endpoint.name, conflictTableQueryArgs], exact: true });
        setReloadToken((value) => value + 1);
    }, [queryClient]);

    const onActionSuccess = useCallback(async () => {
        await refreshTable();
    }, [refreshTable]);

    const getColumnsInfo = useCallback(() => {
        return columnsInfoRef.current;
    }, []);

    const getSelectedIds = useCallback(() => {
        return selectedIdsRef.current;
    }, []);

    const selectAllVisible = useCallback(() => {
        selected.addMany(renderedRowIds);
    }, [renderedRowIds, selected]);

    const resolveActionPermission = useCallback((action: ConflictRowAction | ConflictBulkAction) => {
        if (isConflictActionFrontendUngated(action.id)) {
            return true;
        }

        if (!action.permission) return true;

        const key = action.permission.join(" ");
        if (key === syncPermissionKey) return canSync;
        if (key === editPermissionKey) return canEdit;
        return false;
    }, [canEdit, canSync]);

    const canRunTableAction = useCallback((action: ConflictRowAction | ConflictBulkAction) => {
        return resolveActionPermission(action);
    }, [resolveActionPermission]);

    const bulkActions = useMemo(() => {
        return createConflictBulkActions();
    }, []);

    const rowActions = useMemo(() => {
        return createConflictRowActions();
    }, []);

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

    const clientColumns = useMemo<ClientColumnOverlay[]>(() => {
        const actionsColumn: ClientColumnOverlay = {
            id: "actions",
            title: "Conflict",
            position: "start",
            hideOnMobile: false,
            sortable: false,
            exportable: false,
            editable: false,
            draggable: false,
            value: (row) => createConflictRow(row),
            cell: (value) => createTableCellModel({
                view: isConflictRow(value) && value.id >= 0
                    ? {
                        kind: "custom",
                        rendererKey: CONFLICT_ACTIONS_RENDERER_KEY,
                        props: { row: value },
                    }
                    : { kind: "empty" },
                exportText: isConflictRow(value) ? value.name : "",
                inspectText: isConflictRow(value) ? value.name : "",
                copyText: isConflictRow(value) ? value.name : "",
            }),
            customCellRenderers: {
                [CONFLICT_ACTIONS_RENDERER_KEY]: ({ row }) => {
                    if (!isConflictRow(row) || row.id < 0) {
                        return "-";
                    }

                    return (
                        <div className="flex items-center gap-1 justify-end sm:justify-start">
                            <ConflictActionsDialogButton
                                row={row}
                                rowLabel={row.name}
                                getSelectedIds={getSelectedIds}
                                actions={rowActions}
                                canRunAction={canRunTableAction}
                                canEdit={canEdit}
                                onActionSuccess={onActionSuccess}
                                getColumnsInfo={getColumnsInfo}
                                onOpenReady={registerConflictOpener}
                            />
                        </div>
                    );
                },
            },
        };

        return [actionsColumn];
    }, [canEdit, canRunTableAction, getColumnsInfo, getSelectedIds, onActionSuccess, registerConflictOpener, rowActions]);

    const transformRows = useCallback((rows: JSONValue[][]) => {
        return [...rows].sort(compareConflictsByEndDateDesc);
    }, []);

    const onColumnsLoaded = useCallback((columns: ConfigColumns[]) => {
        columnsInfoRef.current = columns;
    }, []);

    const getConflictRowId = useCallback((row: JSONValue[]) => {
        return toConflictId(getConflictRawValue(row, "id"));
    }, []);

    useEffect(() => {
        if (!targetConflictId) return;
        autoOpenIfAvailable((targetId) => {
            const id = toConflictId(targetId);
            if (id === null) return undefined;
            return conflictOpenersRef.current.get(id);
        });
    }, [autoOpenIfAvailable, targetConflictId]);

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
        if (syncPermissionError) errors.push(`Sync permission unavailable: ${syncPermissionError}`);
        if (editPermissionError) errors.push(`Edit permission unavailable: ${editPermissionError}`);
        return errors;
    }, [editPermissionError, isLoggedIn, syncPermissionError]);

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

            <BulkActionsToolbar<ConflictRow, number, ConflictBulkAction>
                title="Conflicts"
                selectedIds={selected.selectedIds}
                actions={bulkActions}
                canRunAction={canRunTableAction}
                onActionSuccess={onActionSuccess}
                actionLayout="stacked"
            />

            <div className="mb-2 flex flex-wrap items-center gap-2">
                <Button variant="outline" size="sm" onClick={selectAllVisible} disabled={renderedRowIds.length === 0}>
                    Select visible
                </Button>
                <Button variant="outline" size="sm" onClick={selected.clear} disabled={selected.count === 0}>
                    Clear selected
                </Button>
            </div>

            <StaticTable
                key={`conflicts-${reloadToken}`}
                type="Conflict"
                selection={{ "": "*" }}
                columns={conflictPlaceholderColumns.aliasedArray()}
                columnRenderers={conflictColumnRenderers}
                clientColumns={clientColumns}
                transformRows={transformRows}
                indexColumnWidth={64}
                onColumnsLoaded={onColumnsLoaded}
                getRowId={getConflictRowId}
                rowSelection={rowSelection}
            />
        </>
    );
}
