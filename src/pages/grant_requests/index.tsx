import { useCallback, useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router-dom";
import { ChevronDown, ChevronRight, ExternalLink, Plus, RefreshCw } from "lucide-react";
import { useSession } from "@/components/api/SessionContext";
import { useDialog } from "@/components/layout/DialogContext";
import CommandActionButton, { type CommandActionResult } from "@/components/cmd/CommandActionButton";
import CommandDialogForm from "@/components/cmd/CommandDialogForm";
import { Button } from "@/components/ui/button";
import Loading from "@/components/ui/loading";
import { ResourceBreakdownPanel } from "@/components/ui/ResourceBreakdownPanel";
import { InMemoryDataTable } from "@/pages/custom_table/InMemoryDataTable";
import type { DataTableRowDetailsRenderContext } from "@/pages/custom_table/DataTable";
import type { TableRowId } from "@/pages/custom_table/grid/types";
import { BALANCE, GRANT_REQUESTS, RECORDS } from "@/lib/endpoints";
import { bulkQueryOptions } from "@/lib/queries";
import { getScopeGeneration, useScopeGeneration } from "@/lib/sessionScope";
import type { WebGrantRequest, WebSession } from "@/lib/apitypes";
import { usePermission } from "@/utils/PermUtil";
import { requestDate, positiveRequestId, readGrantRequests, requestResourceEntries, requestStatus, requestAmountLabel } from "./requestModel";
import { RequestParty, requestGridColumns, requestGridId } from "./requestGrid";
import { renderRequestReview } from "./requestReview";

const CREATE_REQUEST: ["grant", "request", "create"] = ["grant", "request", "create"];
const REJECT_REQUEST: ["grant", "request", "cancel"] = ["grant", "request", "cancel"];
const isPending = (status: string) => status === "PENDING";
function useNarrowQueue() {
    const [narrow, setNarrow] = useState(() => window.matchMedia("(max-width: 639px)").matches);
    useEffect(() => {
        const media = window.matchMedia("(max-width: 639px)");
        const update = () => setNarrow(media.matches);
        media.addEventListener("change", update);
        update();
        return () => media.removeEventListener("change", update);
    }, []);
    return narrow;
}
const discordMessage = (url?: string | null) => url && /^https:\/\/discord\.com\/channels\/\d+\/\d+\/\d+$/.test(url) ? url : undefined;

function RequestDetails({ row, ownNation, canViewOthers, onReadback, onFundingReadback, disabled }: {
    row: WebGrantRequest; ownNation: number; canViewOthers: boolean; onReadback: (result: CommandActionResult) => void; onFundingReadback: (result: CommandActionResult) => void; disabled: boolean;
}) {
    const [busy, setBusy] = useState(false);
    const [rejecting, setRejecting] = useState(false);
    const [rejectionReason, setRejectionReason] = useState("");
    const estimate = requestResourceEntries(row);
    const receiverIsSelf = row.receiverType === 1 && row.receiverId === ownNation;
    const recordsUrl = row.receiverType === 1 && (receiverIsSelf || canViewOthers || row.canApprove || row.canReject)
        ? receiverIsSelf ? "/records" : "/records?nation=" + row.receiverId + "&direction=incoming" : undefined;
    const message = discordMessage(row.discordUrl);
    const requestedForAnother = row.requesterId !== row.receiverId || row.receiverType !== 1;
    const args = { request: String(row.id) };
    const locked = busy || disabled || !isPending(row.status);
    const resolved = row.status === "APPROVED" || row.status === "REJECTED";
    const rejectArgs = { ...args, ...(rejectionReason.trim() ? { reason: rejectionReason.trim() } : {}) };

    return <section aria-label={`Grant request #${row.id}`} className="space-y-2 p-2 max-sm:max-w-[calc(100vw-3rem)] sm:px-3">
        <div className="flex flex-wrap items-start gap-y-1 gap-x-4">
            <div className="flex items-center gap-1.5"><span className="text-xs text-muted-foreground">To</span>
                <RequestParty type={row.receiverType} id={row.receiverId} name={row.receiverName} wrap />
            </div>
            {requestedForAnother && <div className="flex items-center gap-1.5"><span className="text-xs text-muted-foreground">Requested by</span>
                <RequestParty type={1} id={row.requesterId} name={row.requesterName} wrap />
            </div>}
            <span className="text-xs text-muted-foreground" title={`Request #${row.id}`}>{requestDate(row.createdAt)}</span>
            <span className={`text-xs ${row.status === "UNCERTAIN" ? "font-medium text-destructive" : "text-muted-foreground"}`}>{requestStatus(row.status)}</span>
        </div>
        <div className="space-y-1">
            <div className="whitespace-pre-wrap break-words text-sm font-semibold">{row.goal || "Grant request"}</div>
            {row.reason && <div className="flex items-baseline gap-2 text-sm"><span className="shrink-0 text-xs text-muted-foreground">Reason</span><span className="min-w-0 whitespace-pre-wrap break-words">{row.reason}</span></div>}
        </div>
        {estimate === undefined ? <p className="text-sm text-muted-foreground">No amount available.</p> : (
            <div className="space-y-0.5">
                <div className="text-xs text-muted-foreground">{requestAmountLabel(row)}</div>
                <ResourceBreakdownPanel compact layout="strip" resourceIcons className="max-w-sm" title={requestAmountLabel(row)} showEntryCount={false} emptyLabel="0" entries={estimate} />
            </div>
        )}
        {row.resolution && <p className="text-sm whitespace-pre-wrap break-words">{row.resolution}</p>}
        {resolved && row.resolvedAt > 0 && <p className="text-xs text-muted-foreground">Resolved {requestDate(row.resolvedAt)}</p>}
        {row.status === "UNCERTAIN" && !row.resolution && <p role="alert" className="text-sm text-destructive">Transfer not confirmed. Check transactions before taking further action.</p>}
        <div className="flex flex-wrap items-center gap-1.5">
            {row.canApprove && !rejecting && <CommandActionButton command={["grant", "request", "approve"]} args={args}
                label="Review and send" disabled={locked} readbackAllResults onPendingChange={setBusy} onReadback={onFundingReadback}
                renderDecisionBody={renderRequestReview} />}
            {(row.canReject || row.canRejectSelf) && !rejecting && <Button variant="outline" size="sm" disabled={locked}
                className={row.canReject ? "text-destructive" : undefined} onClick={() => setRejecting(true)}>{row.canReject ? "Reject" : "Cancel request"}</Button>}
            {rejecting && !resolved && (row.canReject || row.canRejectSelf) && <>
                <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    Reason (optional)<input value={rejectionReason} disabled={locked} onChange={event => setRejectionReason(event.target.value)}
                        className="h-7 min-w-28 rounded-md border border-input bg-background px-2 text-xs text-foreground [@media(pointer:coarse)]:h-9" />
                </label>
                {row.canReject ? <CommandActionButton command={REJECT_REQUEST} args={rejectArgs} label="Confirm rejection"
                    classes="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                    disabled={locked} readbackAllResults onPendingChange={setBusy} onReadback={onReadback} />
                    : <CommandActionButton command={["grant", "request", "reject_self"]} args={rejectArgs} label="Confirm cancellation"
                        disabled={locked} readbackAllResults onPendingChange={setBusy} onReadback={onReadback} />}
                <Button variant="ghost" size="sm" disabled={locked} onClick={() => setRejecting(false)}>Back</Button>
            </>}
            {recordsUrl && <Button variant="ghost" size="sm" asChild><Link to={recordsUrl}
                state={{ recordsSubjectId: String(row.receiverId), recordsSubjectName: row.receiverName }}>Transactions <ChevronRight size={13} aria-hidden /></Link></Button>}
            {message && <Button variant="ghost" size="sm" asChild><a href={message} target="_blank" rel="noreferrer">Discord <ExternalLink size={12} aria-hidden /></a></Button>}
        </div>
    </section>;
}

export default function GrantRequests() {
    const { session, scopeVersion, scopePending, scopeUnavailable, isLoading } = useSession();
    if (isLoading || scopePending) return <Loading variant="ripple" />;
    if (scopeUnavailable || !session?.guild || !session.nation) return <p role="alert" className="p-3">Select a server and link your nation to view grant requests.</p>;
    return <ScopedGrantRequests key={`${scopeVersion}:${session.guild}:${session.nation}`} session={session} />;
}

function ScopedGrantRequests({ session }: { session: WebSession }) {
    const [params, setParams] = useSearchParams();
    const resolved = params.get("resolved") === "true";
    const before = positiveRequestId(params.get("before"));
    const selected = positiveRequestId(params.get("request"));
    const queryArgs = useMemo(() => ({ resolved: String(resolved), ...(before ? { before: String(before) } : {}) }), [resolved, before]);
    const query = useQuery({
        ...bulkQueryOptions(GRANT_REQUESTS.endpoint, queryArgs), staleTime: 0, refetchOnMount: "always",
    });
    const queryClient = useQueryClient();
    const generation = useScopeGeneration();
    const { showDialog } = useDialog();
    const { permission: officerPermission } = usePermission(REJECT_REQUEST);
    const parsed = useMemo(() => {
        if (!query.data?.data) return undefined;
        try { return { page: readGrantRequests(query.data.data) }; }
        catch (error) { return { error: error instanceof Error ? error.message : String(error) }; }
    }, [query.data?.data]);
    const rows = useMemo(() => query.isError ? [] : parsed?.page?.requests ?? [], [parsed, query.isError]);
    const byId = useMemo(() => new Map(rows.map(row => [row.id, row])), [rows]);
    const data = useMemo(() => rows.map(row => [row.id]), [rows]);
    const narrow = useNarrowQueue();
    const showStatus = resolved || rows.some(row => !isPending(row.status));
    const columns = useMemo(() => requestGridColumns(byId, showStatus, Date.now(), narrow), [byId, showStatus, narrow]);
    const ageIdx = columns.find(col => col.columnId === "age")?.index;

    const refreshQueue = useCallback(() => {
        if (generation === getScopeGeneration()) void queryClient.invalidateQueries({ queryKey: [GRANT_REQUESTS.endpoint.name] });
    }, [generation, queryClient]);
    const refreshFunding = useCallback((result: CommandActionResult) => {
        if (generation !== getScopeGeneration()) return;
        refreshQueue();
        if (result.status !== "action") {
            void queryClient.invalidateQueries({ queryKey: [RECORDS.endpoint.name] });
            void queryClient.invalidateQueries({ queryKey: [BALANCE.endpoint.name] });
        }
    }, [generation, queryClient, refreshQueue]);

    const openCreate = () => {
        showDialog("New grant request", <CommandDialogForm commandPath={CREATE_REQUEST}
            initialValues={{ receiver: `nation:${session.nation}` }} showCommandTitle={false}
            filterArguments={arg => arg.name !== "command"} runLabel="Submit request" readbackAllResults
            draftError={values => values.command ? "Open the relevant grant or transfer command to request a specific operation." : undefined}
            onReadback={refreshQueue} />, { openInNewTab: true });
    };

    const changePage = (showResolved: boolean, cursor?: number) => {
        setParams(current => {
            const next = new URLSearchParams(current);
            if (showResolved) next.set("resolved", "true"); else next.delete("resolved");
            if (cursor) next.set("before", String(cursor)); else next.delete("before");
            next.delete("request");
            return next;
        }, { preventScrollReset: false });
    };

    const changeExpanded = useCallback((ids: TableRowId[]) => setParams(current => {
        const next = new URLSearchParams(current);
        const id = ids[ids.length - 1];
        if (id != null) next.set("request", String(id)); else next.delete("request");
        return next;
    }, { replace: true, preventScrollReset: true }), [setParams]);

    const renderDetails = useCallback(({ row }: DataTableRowDetailsRenderContext) => {
        const request = byId.get(Number(row.id));
        return request ? <RequestDetails key={request.id} row={request} ownNation={Number(session.nation)}
            canViewOthers={officerPermission?.success === true} disabled={query.isError || query.isFetching} onReadback={refreshQueue} onFundingReadback={refreshFunding} /> : null;
    }, [byId, session.nation, officerPermission?.success, query.isError, query.isFetching, refreshQueue, refreshFunding]);

    const controls = <>
        <div className="inline-flex shrink-0 items-center gap-0.5" role="group" aria-label="Request status">
            <Button size="sm" variant="filter" aria-pressed={!resolved} onClick={() => changePage(false)}>Pending</Button>
            <Button size="sm" variant="filter" aria-pressed={resolved} onClick={() => changePage(true)}>Resolved</Button>
        </div>
        {parsed?.page && !query.isError && <Button size="sm" onClick={openCreate}><Plus size={14} aria-hidden />New request</Button>}
        <Button size="sm" variant="ghost" aria-label="Refresh grant requests" title="Refresh grant requests" disabled={query.isFetching}
            onClick={() => void query.refetch()}><RefreshCw aria-hidden size={15} className={query.isFetching ? "animate-spin" : ""} /></Button>
        {parsed?.page && <span role="status" className="text-xs tabular-nums text-muted-foreground">{rows.length}{parsed.page.nextBefore ? "+" : ""} {rows.length === 1 && !parsed.page.nextBefore ? "request" : "requests"}</span>}
        {before && <Button size="sm" variant="ghost" onClick={() => changePage(resolved)}>Newest</Button>}
        {parsed?.page?.nextBefore && <Button size="sm" variant="outline" onClick={() => changePage(resolved, parsed.page!.nextBefore ?? undefined)}>Older <ChevronDown size={13} aria-hidden /></Button>}
    </>;

    return <section aria-labelledby="grant-requests-heading" className="min-w-0 space-y-2 p-2 sm:p-3">
        <h1 id="grant-requests-heading" className="text-xl font-semibold">Grant requests</h1>
        {(query.isError || parsed?.error) && <p role="alert" className="rounded border border-destructive/50 p-2 text-sm break-words">Could not load requests. {query.error?.message || parsed?.error}</p>}
        {query.isPending ? <><div className="flex flex-wrap items-center gap-2">{controls}</div><Loading variant="ripple" /></> : rows.length ? (
            <InMemoryDataTable columnsInfo={columns} data={data} sort={ageIdx == null ? undefined : { idx: ageIdx, dir: "desc" }}
                getRowId={requestGridId} density="compact" showIndexColumn={false} showExports={false} showCustomize={false}
                showFilters searchLabel="Search requests on this page" toolbarLeadingActions={controls}
                renderRowDetails={renderDetails} rowDetailsMode="client" expandedRowIds={selected && byId.has(selected) ? [selected] : []}
                onExpandedRowIdsChange={changeExpanded} />
        ) : <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">{controls}</div>
            {parsed?.page && !query.isError && <p className="py-3 text-sm text-muted-foreground">{before ? "No older requests." : resolved ? "No resolved requests." : "No pending requests."}</p>}
        </div>}
    </section>;
}
