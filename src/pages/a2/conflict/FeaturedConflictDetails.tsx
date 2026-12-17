import { useSession } from "@/components/api/SessionContext";
import CommandDialogForm from "@/components/cmd/CommandDialogForm";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatDatetimeLocal, parseTimestampMs } from "@/lib/temporal";
import { CONFLICTALLIANCES, CONFLICTPOSTS, TABLE } from "@/lib/endpoints";
import { bulkQueryOptions } from "@/lib/queries";
import { useScopeGeneration, isScopeTransitioning } from "@/lib/sessionScope";
import { buildWarsConflictUrl } from "@/lib/warsFrontend";
import type { JSONValue } from "@/lib/internaltypes";
import type { ConfigColumns } from "@/pages/custom_table/DataTable";
import { featuredConflictPermissionOptions } from "./featuredConflictPermission";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, MoreHorizontal, PencilLine, Plus, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
    getConflictActionById, withConflictDialogArgs, type ConflictRowAction,
} from "./conflictActions";
import { createConflictRow, featuredConflictTableArgs, featuredMembershipTableArgs, renderConflictCell, type ConflictRow } from "./conflictTableSchema";
import { parseConflictAllianceEntries, parseConflictPosts } from "./ConflictAssociationSections";
import { isOpenEndedTurn } from "./conflictsPageRules";
import ConflictDetectStartLauncher from "./ConflictDetectStartControls";

type ActionId = Parameters<typeof getConflictActionById>[0];
type Operation = {
    key: number;
    action: ConflictRowAction;
    title: string;
    initial: Record<string, string>;
    locked: Record<string, string>;
    hidden: string[];
    snapshot: string;
    runLabel: string;
};

const EMPTY_IDS = new Set<number>();
const TURN_MS = process.env.TEST ? 3600000 : 7200000;
const isDateAction = (id: string) => id === "edit-start" || id === "edit-end";
const formatParticipantTurn = (turn: number) => new Date(turn * TURN_MS).toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" });
const STRUCTURE_ACTIONS = new Set(["edit-start", "edit-end", "alliance-add", "alliance-remove", "alliance-add-for-nation", "edit-add-none-war"]);

function EditButton({ label, onClick }: { label: string; onClick: () => void }) {
    return <Button variant="ghost" size="sm" className="shrink-0 px-1.5 pointer-coarse:min-h-10 pointer-coarse:min-w-10" onClick={onClick} aria-label={label} title={label}><PencilLine className="size-3.5" /></Button>;
}

function Field({ label, value, edit }: { label: string; value: ReactNode; edit?: () => void }) {
    return <div className="min-w-0 flex items-start gap-1 border-b border-border/40 py-1">
        <div className="min-w-0 flex-1">
            <div className="text-xs text-muted-foreground">{label}</div>
            <div className="whitespace-pre-wrap break-words text-sm">{value || "—"}</div>
        </div>
        {edit && <EditButton label={`Edit ${label.toLowerCase()}`} onClick={edit} />}
    </div>;
}

// A selected permanent record shares the list's projection/cache. Only the
// selected conflict's associations are fetched, never one request per row.
export default function FeaturedConflictDetails({ conflictId, initialRow, getColumnsInfo }: {
    conflictId: number;
    initialRow: ConflictRow;
    getColumnsInfo?: () => ConfigColumns[] | undefined;
}) {
    const queryClient = useQueryClient();
    const { session, scopePending } = useSession();
    const generation = useScopeGeneration();
    const openedGeneration = useRef(generation);
    const currentScope = openedGeneration.current === generation && !scopePending && !isScopeTransitioning();
    const loggedIn = Boolean(session?.user_valid || session?.nation_valid || session?.registered);
    const permission = useQuery({ ...featuredConflictPermissionOptions(), enabled: currentScope && loggedIn });
    const canEdit = currentScope && loggedIn && !permission.error && permission.data?.data?.success === true;
    const canSync = canEdit;
    const args = { conflicts: String(conflictId) };
    const table = useQuery({ ...bulkQueryOptions(TABLE.endpoint, featuredConflictTableArgs, false, 10), enabled: currentScope, refetchOnMount: false });
    const alliances = useQuery({ ...bulkQueryOptions(CONFLICTALLIANCES.endpoint, args), enabled: currentScope });
    const posts = useQuery({ ...bulkQueryOptions(CONFLICTPOSTS.endpoint, args), enabled: currentScope });
    const raw = (table.data?.data?.cells?.slice(1) as JSONValue[][] | undefined)?.find(row => Number(row[0]) === conflictId);
    const row = raw ? createConflictRow(raw) : initialRow;
    const allianceData = alliances.data?.data;
    const lists = allianceData?.conflict_alliances?.[String(conflictId)];
    const entries = parseConflictAllianceEntries(lists);
    const names = allianceData?.alliance_names ?? {};
    const windows = allianceData?.participant_windows?.[String(conflictId)] ?? {};
    const windowsAvailable = allianceData?.participant_windows != null;
    const announcements = parseConflictPosts(posts.data?.data ?? undefined, conflictId);
    const associationReady = Boolean(lists && lists.length === 2 && !alliances.isFetching && !alliances.error);
    const windowsReady = associationReady && windowsAvailable;
    const [operation, setOperation] = useState<Operation | null>(null);
    const [expandedAlliance, setExpandedAlliance] = useState<number | null>(null);
    const [completed, setCompleted] = useState(false);
    const sequence = useRef(0);
    const editorRef = useRef<HTMLElement | null>(null);
    const snapshotFor = (id: string) => JSON.stringify([raw, STRUCTURE_ACTIONS.has(id) ? [lists, windows] : null, id.includes("forum-post") ? posts.data?.data?.posts?.[String(conflictId)] : null]);
    const refresh = useCallback(() => {
        void Promise.all([
            queryClient.invalidateQueries({ queryKey: [TABLE.endpoint.name, featuredConflictTableArgs], exact: true }),
            queryClient.invalidateQueries({ queryKey: [CONFLICTALLIANCES.endpoint.name, { conflicts: String(conflictId) }], exact: true }),
            ...(session?.alliance ? [queryClient.invalidateQueries({ queryKey: [TABLE.endpoint.name, featuredMembershipTableArgs(session.alliance)], exact: true })] : []),
            queryClient.invalidateQueries({ queryKey: [CONFLICTPOSTS.endpoint.name, { conflicts: String(conflictId) }], exact: true }),
        ]);
    }, [queryClient, conflictId, session?.alliance]);
    useEffect(() => { if (operation) editorRef.current?.scrollIntoView({ block: "nearest" }); }, [operation]);

    if (!currentScope) return <p role="alert">Account or server changed. Reopen the conflict.</p>;
    if (table.error) return <div role="alert" className="text-sm">Could not load conflict. <Button size="sm" variant="outline" onClick={() => void table.refetch()}>Retry</Button></div>;
    if (!raw && !operation) return <p role="status">{table.isFetching ? "Loading conflict…" : "Conflict was not found."}</p>;

    const columns = getColumnsInfo?.();
    const formatted = {
        category: renderConflictCell(row, "category", columns),
        start: renderConflictCell(row, "start", columns),
        end: isOpenEndedTurn(row.end) ? "Ongoing" : renderConflictCell(row, "end", columns),
        c1Name: row.c1Name,
        c2Name: row.c2Name,
    };
    // Active includes the backend's 60-turn grace window. The server still
    // determines whether the requested alliance meets the side constraint.
    const active = isOpenEndedTurn(row.end) || Math.floor(Date.now() / TURN_MS) <= row.end + 60;
    const canAdd = currentScope && loggedIn && (canEdit || active);
    const canRun = (id: string) => id === "sync-single" ? canSync : id === "alliance-add" ? canAdd : canEdit;
    const ready = Boolean(raw) && !table.isFetching;
    const open = (id: ActionId, title: string, locked: Record<string, string> = {}, preset: Record<string, string> = {}, runLabel = "Apply") => {
        if (!ready || !canRun(id) || (isDateAction(id) && locked.alliance && !windowsReady)) return;
        const action = getConflictActionById(id) as ConflictRowAction;
        const resolved = withConflictDialogArgs(action, { row, selectedIds: EMPTY_IDS, formatted, columnsInfo: columns });
        const initial = Object.fromEntries(Object.entries(resolved.buildArgs({ row, selectedIds: EMPTY_IDS })).filter(([, value]) => typeof value === "string")) as Record<string, string>;
        if (isDateAction(id) && locked.alliance) {
            const window = windows[locked.alliance];
            const bound = id === "edit-start" ? window?.startTurn : window?.endTurn;
            initial.time = bound == null ? "-1" : `timestamp:${(Number(bound) - (id === "edit-end" ? 1 : 0)) * TURN_MS}`;
        } else if (id === "edit-end") initial.time = isOpenEndedTurn(row.end) ? "-1" : `timestamp:${(row.end - 1) * TURN_MS}`;
        const target: Record<string, string> = id === "sync-single" ? { conflicts: String(conflictId) } : { conflict: String(conflictId) };
        // Bind side/participant identity, not just the command's conflict.
        // A contextual date is either the common interval OR one participant.
        const fixed = { ...target, ...locked };
        const hidden = [...Object.keys(fixed), ...(id === "delete-conflict" ? ["force"] : [])];
        setCompleted(false);
        setExpandedAlliance(null);
        setOperation({ key: ++sequence.current, action, title, initial: { ...initial, ...preset, ...fixed }, locked: fixed, hidden, snapshot: snapshotFor(id), runLabel });
    };
    const editField = (id: ActionId, label: string, locked?: Record<string, string>, preset?: Record<string, string>) =>
        canEdit && ready ? () => open(id, label, locked, preset) : undefined;

    const sides = [row.c1Name || "Side 1", row.c2Name || "Side 2"];
    const associationError = alliances.error ? String(alliances.error) : !alliances.isFetching && !associationReady ? "Participant lists unavailable." : null;
    const showOperation = operation && (
        <section ref={editorRef} className="my-2 rounded-md border border-primary/40 bg-muted/10 p-2 min-w-0" aria-label={operation.title}>
            <div className="mb-2 flex items-center justify-between gap-2">
                <h3 className="font-semibold text-sm">{operation.title}</h3>
                <Button size="sm" variant="ghost" aria-label="Close action" onClick={() => setOperation(null)}><X className="size-4" /></Button>
            </div>
            {operation.action.id === "sync-single" && <p className="mb-2 text-xs text-muted-foreground">Publish current statistics, or rebuild wars and graphs before publishing. Upload graphs to include the updated graphs on the site.</p>}
            {operation.action.id === "delete-conflict" && <p className="mb-2 text-xs">Remove this conflict from the database and index. The old public page may remain accessible.</p>}
            {STRUCTURE_ACTIONS.has(operation.action.id) && <p className="mb-2 text-xs text-muted-foreground">Statistics need a rebuild after changing participation or dates.</p>}
            <CommandDialogForm
                key={operation.key}
                commandPath={operation.action.command}
                initialValues={operation.initial}
                filterArguments={arg => !operation.hidden.includes(arg.name)}
                showCommandTitle={false}
                visibleOptionalArguments={operation.action.id === "sync-single" ? ["upload_graph", "reinitialize_wars", "reinitialize_graphs"] : undefined}
                runLabel={operation.runLabel}
                showResultDialog={false}
                children={isDateAction(operation.action.id) ? ({ output, setOutput }) => {
                    const value = String(output.time ?? "");
                    const timestamp = value === "-1" ? null : parseTimestampMs(value);
                    const canInherit = Boolean(operation.locked.alliance) || operation.action.id === "edit-end";
                    return <div className="space-y-2">
                        <label className="block text-xs text-muted-foreground">{operation.action.id === "edit-end" ? "Last included war turn (local time)" : "Start (local time)"}
                            <Input type="datetime-local" aria-label={operation.action.id === "edit-end" ? "Last included war turn" : "Start date"} step={60}
                                value={timestamp == null || timestamp <= 0 ? "" : formatDatetimeLocal(new Date(timestamp)).slice(0, 16)}
                                disabled={value === "-1"}
                                onChange={event => {
                                    const time = new Date(event.target.value).getTime();
                                    setOutput("time", Number.isFinite(time) ? `timestamp:${time}` : "");
                                }} />
                        </label>
                        {canInherit && <label className="flex items-center gap-2 text-sm">
                            <input type="checkbox" checked={value === "-1"} onChange={event => setOutput("time", event.target.checked ? "-1" : "")} />
                            {operation.locked.alliance ? "Use conflict date" : "Ongoing (no end date)"}
                        </label>}
                    </div>;
                } : undefined}
                runDisabled={completed || !ready || !canRun(operation.action.id) || Boolean(isDateAction(operation.action.id) && operation.locked.alliance && !windowsReady)}
                draftError={values => {
                    if (!completed && operation.snapshot !== snapshotFor(operation.action.id)) return "Conflict changed. Close this action and review the updated conflict.";
                    if (isDateAction(operation.action.id)) {
                        const time = String(values.time ?? "");
                        if (time !== "-1") {
                            const timestamp = parseTimestampMs(time);
                            if (timestamp == null || timestamp <= 0) return "Choose a date.";
                            const turn = Math.floor(timestamp / TURN_MS);
                            if (!operation.locked.alliance && operation.action.id === "edit-start" && !isOpenEndedTurn(row.end) && turn >= row.end) return "Start must precede the end.";
                            if (!operation.locked.alliance && operation.action.id === "edit-end" && turn < row.start) return "End must not precede the start.";
                        } else if (!operation.locked.alliance && operation.action.id === "edit-start") return "Choose a start date.";
                        const participant = operation.locked.alliance;
                        if (participant) {
                            const window = windows[participant];
                            const from = window?.startTurn == null ? row.start : Number(window.startTurn);
                            const to = window?.endTurn == null ? (isOpenEndedTurn(row.end) ? Infinity : row.end) : Number(window.endTurn);
                            const next = time === "-1" ? null : Math.floor(parseTimestampMs(time)! / TURN_MS);
                            const start = operation.action.id === "edit-start" ? next ?? row.start : from;
                            const end = operation.action.id === "edit-end" ? (next == null ? (isOpenEndedTurn(row.end) ? Infinity : row.end) : next + 1) : to;
                            if (start >= end) return "Participation start must precede the end.";
                        }
                    }
                    for (const [name, value] of Object.entries(operation.locked)) {
                        // Empty optional values are deliberately hidden/omitted.
                        if (!value && values[name]) return "The selected participant changed.";
                        if (value === "true" || value === "false") {
                            const actual = String(values[name] ?? "false").toLowerCase();
                            if (actual !== value) return "The selected side changed.";
                        } else if (value && values[name] !== value) return "The selected conflict or participant changed.";
                    }
                }}
                onReadback={() => {
                    setCompleted(true);
                    refresh();
                }}
            />
        </section>
    );

    if (!raw) return <div><p role="status">Conflict is no longer listed.</p>{showOperation}</div>;
    return <div className="min-w-0 space-y-3 text-sm" aria-label="Featured conflict management">
        <header className="border-b border-border pb-2">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <h2 className="min-w-0 break-words text-lg font-semibold">{row.name}</h2>
                {canEdit && ready && <EditButton label="Rename conflict" onClick={() => open("edit-rename", "Rename conflict", { isCoalition1: "false", isCoalition2: "false" })} />}
                <span className="text-xs text-muted-foreground">#{conflictId}</span>
                <Button asChild size="sm" variant="outline" className="ml-auto">
                    <a href={buildWarsConflictUrl(conflictId)} target="_blank" rel="noreferrer">View analysis <ExternalLink className="size-3.5" /></a>
                </Button>
            </div>
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 items-center">
                <div className="flex items-center gap-1"><span className="text-muted-foreground">Start</span><span className="tabular-nums">{formatted.start}</span>{canEdit && ready && <EditButton label="Edit start date" onClick={() => open("edit-start", "Conflict start", { alliance: "" })} />}</div>
                <div className="flex items-center gap-1"><span className="text-muted-foreground">End</span><span className="tabular-nums">{formatted.end}</span>{canEdit && ready && <EditButton label="Edit end date" onClick={() => open("edit-end", "Conflict end", { alliance: "" })} />}</div>
                {canEdit && <ConflictDetectStartLauncher row={row} disabled={!ready || !associationReady} onApplied={refresh} />}
            </div>
        </header>

        {showOperation}
        <section aria-label="Participants">
            {associationError && <div role="alert" className="mb-2 text-destructive">{associationError} <Button size="sm" variant="outline" onClick={() => void alliances.refetch()}>Retry</Button></div>}
            {alliances.isFetching && !lists && <p role="status" className="text-muted-foreground">Loading alliances…</p>}
            <div className="grid gap-2 sm:grid-cols-2">
                {([0, 1] as const).map(side => {
                    const sideEntries = entries.filter(entry => entry.coalition === side).sort((a, b) => (names[a.allianceId] || String(a.allianceId)).localeCompare(names[b.allianceId] || String(b.allianceId)));
                    const sideFlags = { isCoalition1: String(side === 0), isCoalition2: String(side === 1) };
                    return <section key={side} className="min-w-0 rounded border border-border/60">
                        <div className={`flex flex-wrap items-center gap-1 border-b border-border/60 p-2 ${side === 0 ? "border-l-4 border-l-sky-500 bg-sky-500/5" : "border-l-4 border-l-rose-500 bg-rose-500/5"}`}>
                            <h3 className="min-w-0 flex-1 break-words font-semibold">{sides[side]}</h3>
                            {lists && <span className="text-xs text-muted-foreground tabular-nums">{sideEntries.length}</span>}
                            {canEdit && ready && <EditButton label={`Rename ${sides[side]}`} onClick={() => open(side === 0 ? "edit-c1-name" : "edit-c2-name", `Rename ${sides[side]}`, sideFlags)} />}
                            {canAdd && <Button size="sm" variant="ghost" aria-label={`Add alliance to ${sides[side]}`} title={`Add alliance to ${sides[side]}`} disabled={!ready || !associationReady} onClick={() => open("alliance-add", `Add alliances to ${sides[side]}`, sideFlags, {}, "Add alliances")}><Plus className="size-4" /></Button>}
                        </div>
                        <ul className="divide-y divide-border/40">
                            {sideEntries.map(entry => {
                                const name = names[entry.allianceId] || `Alliance #${entry.allianceId}`;
                                const participant = { alliance: String(entry.allianceId) };
                                const window = windows[participant.alliance];
                                const dateExceptions = [
                                    window?.startTurn == null ? "" : `From ${formatParticipantTurn(Number(window.startTurn))}`,
                                    window?.endTurn == null ? "" : `Through ${formatParticipantTurn(Number(window.endTurn) - 1)}`,
                                ].filter(Boolean).join(" · ");
                                return <li key={entry.allianceId} className="min-w-0 px-2 py-0.5"><div className="flex min-w-0 items-center gap-1">
                                    <a className="min-w-0 flex-1 break-words text-primary hover:underline" href={`https://politicsandwar.com/alliance/id=${entry.allianceId}`} target="_blank" rel="noreferrer">{name}</a>
                                    {canEdit && ready && associationReady && <Button size="iconSm" variant="ghost" className="pointer-coarse:size-10" aria-label={`Manage ${name}`} aria-expanded={expandedAlliance === entry.allianceId} onClick={() => setExpandedAlliance(current => current === entry.allianceId ? null : entry.allianceId)}><MoreHorizontal className="size-4" /></Button>}
                                    </div>
                                    {dateExceptions && <div className="pb-1 text-xs text-muted-foreground tabular-nums">{dateExceptions}</div>}
                                    {canEdit && ready && associationReady && expandedAlliance === entry.allianceId && <div className="flex flex-wrap items-center gap-1 pb-1">
                                        <Button size="sm" variant="outline" disabled={!windowsReady} onClick={() => open("edit-start", `Participation start · ${name}`, participant)}>Set participation start</Button>
                                        <Button size="sm" variant="outline" disabled={!windowsReady} onClick={() => open("edit-end", `Participation end · ${name}`, participant)}>Set participation end</Button>
                                        <Button size="sm" variant="ghost" className="text-destructive" onClick={() => open("alliance-remove", `Remove ${name} from ${sides[side]}`, { alliances: String(entry.allianceId) }, {}, "Remove alliance")}>Remove alliance</Button>
                                    </div>}
                                </li>;
                            })}
                            {associationReady && !sideEntries.length && <li className="px-2 py-2 text-xs text-muted-foreground">No alliances</li>}
                        </ul>
                    </section>;
                })}
            </div>
            <div className="mt-1.5 flex flex-wrap gap-1">
                {canAdd && <Button size="sm" variant="outline" disabled={!ready || !associationReady} onClick={() => open("alliance-add", "Add alliances by detected side", { isCoalition1: "false", isCoalition2: "false" }, {}, "Add alliances")}>Detect alliance side</Button>}
                {canEdit && <><Button size="sm" variant="ghost" disabled={!ready || !associationReady} onClick={() => open("alliance-add-for-nation", "Add a nation's wartime alliances", {}, {}, "Add alliances")}>Add from nation</Button>
                    <Button size="sm" variant="ghost" disabled={!ready || !associationReady} onClick={() => open("edit-add-none-war", "Include a nation's unaffiliated wars", {}, {}, "Add wars")}>Include unaffiliated wars</Button></>}
            </div>
        </section>
        <section className="border-t border-border pt-2">
            <div className="flex flex-wrap items-center gap-1">
                <h3 className="font-semibold mr-auto">Published analysis</h3>
                {canSync && <><Button size="sm" variant="outline" disabled={!ready} onClick={() => open("sync-single", "Publish conflict", {}, {}, "Publish")}>Publish</Button>
                    <Button size="sm" disabled={!ready} onClick={() => open("sync-single", "Rebuild & publish conflict", {}, { reinitialize_wars: "true", reinitialize_graphs: "true", upload_graph: "true" }, "Rebuild & publish")}>Rebuild & publish</Button></>}
            </div>
        </section>
        <section className="grid gap-x-3 sm:grid-cols-2 border-t border-border pt-2">
            <Field label="Category" value={formatted.category} edit={editField("edit-category", "Change category")} />
            <Field label="Wiki" value={row.wiki} edit={editField("edit-wiki", "Edit wiki")} />
            <Field label="Status" value={row.status} edit={editField("edit-status", "Edit status")} />
            <Field label="Casus belli" value={row.casusBelli} edit={editField("edit-casus-belli", "Edit casus belli")} />
        </section>
        <section aria-label="Forum announcements" className="border-t border-border pt-2">
            <div className="flex items-center justify-between gap-2">
                <h3 className="font-semibold">Forum announcements</h3>
                {canEdit && <Button size="sm" variant="ghost" disabled={!ready || posts.isFetching || !!posts.error} onClick={() => open("edit-add-forum-post", "Add forum announcement", {}, {}, "Add announcement")}><Plus className="size-3.5" /> Add</Button>}
            </div>
            {posts.error ? <p role="alert" className="text-destructive">{String(posts.error)} <Button size="sm" variant="outline" onClick={() => void posts.refetch()}>Retry</Button></p> :
                posts.isFetching && !posts.data ? <p role="status">Loading announcements…</p> :
                announcements.length ? <ul className="divide-y divide-border/40">{announcements.map(post => <li key={post.id + post.key} className="flex items-center gap-1 py-1">
                    <a href={post.href} target="_blank" rel="noreferrer" className="min-w-0 flex-1 break-words text-primary hover:underline">{post.key}</a>
                    {canEdit && <Button size="sm" variant="ghost" disabled={!ready || posts.isFetching} aria-label={`Remove announcement ${post.key}`} onClick={() => open("edit-remove-forum-post", `Remove announcement · ${post.key}`, { url: post.href }, {}, "Remove announcement")}><X className="size-3.5" /></Button>}
                </li>)}</ul> : <p className="text-xs text-muted-foreground">No announcements</p>}
        </section>
        {canEdit && <div className="flex justify-end border-t border-border pt-2">
            <Button size="sm" variant="ghost" className="text-destructive" disabled={!ready} onClick={() => open("delete-conflict", `Delete ${row.name}`, {}, {}, "Review deletion")}>Delete conflict</Button>
        </div>}
    </div>;
}
